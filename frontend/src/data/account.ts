import { z } from 'zod';
import { authClient } from './auth-client';

const accountSchema = z.object({ id: z.string(), name: z.string(), email: z.string() });
// Un Wi-Fi public peut répondre 200 avec une page HTML : chaque réponse est vérifiée.
const sessionSchema = z.object({ user: accountSchema }).nullable();
const successSchema = z.object({ success: z.literal(true) });
const redirectSchema = z.object({ url: z.url(), redirect: z.literal(true) });

export type Account = z.infer<typeof accountSchema>;
type Session = z.infer<typeof sessionSchema>;

export type AccountState =
  | { status: 'checking' } // aucun compte sur l'appareil, réponse du serveur attendue
  | { status: 'signed-out' }
  | { status: 'signed-in'; account: Account; session: 'unknown' | 'active' | 'expired' };

export type DeletionResult =
  | 'deleted'
  | 'recent-sign-in-required' // pas de session, ou connexion de plus d'un jour
  | 'account-changed' // un autre compte est connecté
  | 'unreachable' // le compte n'est pas supprimé
  | 'unconfirmed'; // demande envoyée, résultat inconnu

const STORAGE_KEY = 'frigolo.account';

let state: AccountState = initialState();
// Avance à chaque départ ou changement de compte, pour ignorer une session demandée avant.
let departures = 0;
const listeners = new Set<() => void>();

// Prévient des changements faits par les autres onglets, jamais par celui-ci.
// Sans clé, le stockage a été vidé.
window.addEventListener('storage', ({ key }) => {
  if (key === STORAGE_KEY || key === null) followStoredAccount();
});

export function getAccountState(): AccountState {
  return state;
}

export function subscribeToAccount(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshAccount(): Promise<void> {
  await checkSession();
}

export async function signInWithGoogle(returnTo: string): Promise<'redirecting' | 'unreachable'> {
  try {
    // Le client Better Auth ouvre lui-même l'adresse que rend le serveur.
    const { data } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: returnTo,
      errorCallbackURL: '/login',
    });
    return redirectSchema.safeParse(data).success ? 'redirecting' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export async function signOut(): Promise<'signed-out' | 'unreachable'> {
  // Seul le serveur peut effacer le cookie : sans lui, le compte reste.
  try {
    const { data } = await authClient.signOut();
    if (!successSchema.safeParse(data).success) return 'unreachable';
  } catch {
    return 'unreachable';
  }
  forgetAccount();
  return 'signed-out';
}

/**
 * Supprime le compte `accountId`, et aucun autre. Les onglets partagent la même session : une autre
 * personne a pu se connecter ailleurs, donc la session est relue juste avant.
 */
export async function deleteAccount(accountId: string): Promise<DeletionResult> {
  const session = await checkSession();
  if (session === 'outdated' || !isShown(accountId)) return 'account-changed';
  if (session === undefined) return 'unreachable';
  if (session === null) return 'recent-sign-in-required';

  const result = (await requestDeletion()) ?? (await checkDeletion(accountId));
  // Si un autre compte s'est connecté pendant la suppression, il reste.
  if (result === 'deleted' && isShown(accountId)) forgetAccount();
  return result;
}

/** `undefined` : pas de réponse lisible, le compte est peut-être supprimé. */
async function requestDeletion(): Promise<'deleted' | 'recent-sign-in-required' | undefined> {
  try {
    const { data, error } = await authClient.deleteUser();
    // Connexion de plus d'un jour, ou session expirée : il faut se reconnecter.
    if (error?.code === 'SESSION_EXPIRED' || error?.status === 401) {
      return 'recent-sign-in-required';
    }
    return successSchema.safeParse(data).success ? 'deleted' : undefined;
  } catch {
    return undefined;
  }
}

/** Après une réponse perdue : la session disparaît avec le compte, la relire dit s'il existe encore. */
async function checkDeletion(accountId: string): Promise<DeletionResult> {
  const departuresBefore = departures;
  const session = await fetchSession();
  if (session === undefined) return 'unconfirmed';
  if (session === null) return 'deleted';
  if (session.user.id === accountId) return 'unreachable';
  if (departures === departuresBefore) showSession(session);
  return 'account-changed';
}

/** Lit la session et met l'état à jour. `'outdated'` : le compte a changé entre-temps, rien n'est fait. */
async function checkSession(): Promise<Session | undefined | 'outdated'> {
  const departuresBefore = departures;
  const session = await fetchSession();
  if (departures !== departuresBefore) return 'outdated';
  showSession(session);
  return session;
}

/** `null` : pas de session. `undefined` : pas de réponse lisible. */
async function fetchSession(): Promise<Session | undefined> {
  try {
    const { data, error } = await authClient.getSession();
    return error ? undefined : sessionSchema.safeParse(data).data;
  } catch {
    return undefined;
  }
}

function showSession(session: Session | undefined): void {
  if (session) {
    if (state.status === 'signed-in' && !isShown(session.user.id)) departures += 1;
    writeAccount(session.user);
    setState({ status: 'signed-in', account: session.user, session: 'active' });
  } else if (state.status === 'signed-in') {
    // Sans réponse lisible, rien ne change : personne n'est déconnecté par une panne.
    if (session === null) setState({ ...state, session: 'expired' });
  } else {
    setState({ status: 'signed-out' });
  }
}

/** Suit le compte écrit par un autre onglet, sans rien écrire : les onglets se répondraient en boucle. */
function followStoredAccount(): void {
  const account = readAccount();
  if (!account) {
    departures += 1;
    setState({ status: 'signed-out' });
  } else if (!isShown(account.id)) {
    departures += 1;
    setState({ status: 'signed-in', account, session: 'unknown' });
    void refreshAccount();
  }
}

function isShown(accountId: string): boolean {
  return state.status === 'signed-in' && state.account.id === accountId;
}

function forgetAccount(): void {
  departures += 1;
  removeAccount();
  setState({ status: 'signed-out' });
}

function setState(next: AccountState): void {
  // Le même objet tant que rien ne change : useSyncExternalStore le compare.
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  for (const listener of listeners) listener();
}

function initialState(): AccountState {
  const account = readAccount();
  if (account) return { status: 'signed-in', account, session: 'unknown' };
  // Efface une valeur illisible, s'il y en a une.
  removeAccount();
  return { status: 'checking' };
}

// Un stockage bloqué ne doit pas empêcher d'utiliser l'app : le compte reste alors en mémoire.
function readAccount(): Account | undefined {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? undefined : accountSchema.safeParse(JSON.parse(stored)).data;
  } catch {
    // Stockage bloqué, ou valeur illisible.
    return undefined;
  }
}

function writeAccount(account: Account): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(account));
  } catch {
    // Stockage bloqué ou plein.
  }
}

function removeAccount(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Stockage bloqué.
  }
}
