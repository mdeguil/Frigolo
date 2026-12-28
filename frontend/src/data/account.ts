import { z } from 'zod';
import { authClient } from './auth-client';

const accountSchema = z.object({ id: z.string(), name: z.string(), email: z.string() });
// Un Wi-Fi public peut répondre 200 avec une page HTML : chaque réponse est vérifiée.
const sessionSchema = z.object({ user: accountSchema }).nullable();
const successSchema = z.object({ success: z.literal(true) });
const redirectSchema = z.object({ url: z.url(), redirect: z.literal(true) });

export type Account = z.infer<typeof accountSchema>;

export type AccountState =
  | { status: 'checking' } // aucun compte sur l'appareil, réponse du serveur attendue
  | { status: 'signed-out' }
  | { status: 'signed-in'; account: Account; session: 'unknown' | 'active' | 'expired' };

const STORAGE_KEY = 'frigolo.account';

let state: AccountState = initialState();
// Avance à chaque départ, pour ignorer une session demandée avant.
let departures = 0;
const listeners = new Set<() => void>();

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
  const departuresBefore = departures;
  const session = await fetchSession();
  if (departures !== departuresBefore) return;

  if (session?.user) {
    writeAccount(session.user);
    setState({ status: 'signed-in', account: session.user, session: 'active' });
  } else if (state.status === 'signed-in') {
    // Sans réponse lisible, rien ne change : personne n'est déconnecté par une panne.
    if (session === null) setState({ ...state, session: 'expired' });
  } else {
    setState({ status: 'signed-out' });
  }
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

export async function deleteAccount(): Promise<
  'deleted' | 'recent-sign-in-required' | 'unreachable'
> {
  try {
    const { data, error } = await authClient.deleteUser();
    // Connexion de plus d'un jour, ou session expirée : il faut se reconnecter.
    if (error?.code === 'SESSION_EXPIRED' || error?.status === 401) {
      return 'recent-sign-in-required';
    }
    if (!successSchema.safeParse(data).success) return 'unreachable';
  } catch {
    return 'unreachable';
  }
  forgetAccount();
  return 'deleted';
}

/** `null` : pas de session. `undefined` : pas de réponse lisible. */
async function fetchSession(): Promise<z.infer<typeof sessionSchema> | undefined> {
  try {
    const { data, error } = await authClient.getSession();
    return error ? undefined : sessionSchema.safeParse(data).data;
  } catch {
    return undefined;
  }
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
  return account ? { status: 'signed-in', account, session: 'unknown' } : { status: 'checking' };
}

// Un stockage bloqué ne doit pas empêcher d'utiliser l'app : le compte reste alors en mémoire.
function readAccount(): Account | undefined {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) return undefined;
    const account = accountSchema.safeParse(parseJson(stored)).data;
    if (!account) removeAccount();
    return account;
  } catch {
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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
