import { z } from 'zod';
import { authClient } from './auth-client';
import {
  closeLocalDatabase,
  deleteLocalDatabase,
  deleteOtherLocalDatabases,
  getLocalDatabase,
  openLocalDatabase,
} from './local-database';

const accountSchema = z.object({ id: z.string(), name: z.string(), email: z.string() });
// Un Wi-Fi public peut répondre 200 avec une page HTML : chaque réponse est vérifiée.
const sessionSchema = z.object({ user: accountSchema }).nullable();
const successSchema = z.object({ success: z.literal(true) });
const redirectSchema = z.object({ url: z.url(), redirect: z.literal(true) });

export type Account = z.infer<typeof accountSchema>;
type Session = z.infer<typeof sessionSchema>;

/** `session` : `null` sans session, `undefined` sans réponse lisible. */
interface SessionAnswer {
  session: Session | undefined;
  /** Le compte est parti ou a changé depuis la demande, ici ou dans un autre onglet. */
  isOutdated: () => boolean;
  /** Le serveur a déjà répondu à une demande plus récente. */
  isOvertaken: () => boolean;
}

export type AccountState =
  | { status: 'checking' } // aucun compte sur l'appareil, réponse du serveur attendue
  | { status: 'signed-out' }
  | { status: 'signed-in'; account: Account; session: 'unknown' | 'active' | 'expired' }
  // La session est celle de `next`, mais des modifications de `account` attendent encore.
  // `pendingCount` vaut `null` quand la file est illisible : elle n'est peut-être pas vide.
  | { status: 'switching'; account: Account; next: Account; pendingCount: number | null };

export type DeletionResult =
  | 'deleted'
  | 'recent-sign-in-required' // pas de session, ou connexion de plus d'un jour
  | 'account-changed' // un autre compte est connecté
  | 'unreachable' // le compte n'est pas supprimé
  | 'unconfirmed'; // demande envoyée, résultat inconnu

const STORAGE_KEY = 'frigolo.account';
// Un nouvel UUID à chaque départ ou changement de compte, lisible par tous les onglets.
const DEPARTURES_KEY = 'frigolo.departures';
// Un autre onglet, ou le navigateur, peut bloquer la base.
const DATABASE_TIMEOUT = 2_000;

let state: AccountState = initialState();
// Les départs connus de cet onglet, même quand le stockage est bloqué.
let departures = 0;
// La déconnexion en cours, jusqu'à la fin de l'effacement de la base.
let departure: Promise<void> = Promise.resolve();
// Numéros de la dernière demande de session et de la dernière à avoir reçu une réponse lisible.
let lastCheck = 0;
let lastAnswer = 0;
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

/** `email` : le compte à proposer. Sans lui, Google peut reprendre celui qui est déjà ouvert. */
export async function signInWithGoogle(
  returnTo: string,
  email?: string,
): Promise<'redirecting' | 'unreachable'> {
  try {
    // Le client Better Auth ouvre lui-même l'adresse que rend le serveur.
    const { data } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: returnTo,
      errorCallbackURL: '/login',
      loginHint: email,
    });
    return redirectSchema.safeParse(data).success ? 'redirecting' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export async function signOut(): Promise<'signed-out' | 'unreachable'> {
  const account = knownAccount();
  // Seul le serveur peut effacer le cookie : sans lui, le compte reste.
  try {
    const { data } = await authClient.signOut();
    if (!successSchema.safeParse(data).success) return 'unreachable';
  } catch {
    return 'unreachable';
  }
  // Si un autre compte est arrivé pendant la demande, il reste.
  if (knownAccount()?.id === account?.id) await forgetAccount();
  return 'signed-out';
}

/** Abandonne les modifications de l'ancien compte et passe au nouveau. */
export async function confirmAccountSwitch(): Promise<void> {
  if (state.status === 'switching') await switchAccount(state.account, state.next);
}

/**
 * Supprime le compte `accountId`, et aucun autre. Les onglets partagent la même session : une autre
 * personne a pu se connecter ailleurs, donc la session est relue juste avant.
 */
export async function deleteAccount(accountId: string): Promise<DeletionResult> {
  const session = await checkSession();
  if (session === 'outdated' || state.status !== 'signed-in' || state.account.id !== accountId) {
    return 'account-changed';
  }
  if (session === undefined) return 'unreachable';
  if (session === null) return 'recent-sign-in-required';

  const result = (await requestDeletion()) ?? (await checkDeletion(accountId));
  // Si un autre compte s'est connecté pendant la suppression, il reste.
  if (result === 'deleted' && knownAccount()?.id === accountId) await forgetAccount();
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
  const answer = await askSession();
  if (answer.session === undefined) return 'unconfirmed';
  if (answer.session === null) return 'deleted';
  if (answer.session.user.id === accountId) return 'unreachable';
  if (!answer.isOutdated()) await showSession(answer);
  return 'account-changed';
}

/** Lit la session et met l'état à jour. `'outdated'` : le compte a changé entre-temps, rien n'est fait. */
async function checkSession(): Promise<Session | undefined | 'outdated'> {
  const answer = await askSession();
  if (answer.isOutdated()) return 'outdated';
  await showSession(answer);
  return answer.session;
}

async function askSession(): Promise<SessionAnswer> {
  lastCheck += 1;
  const check = lastCheck;
  const departuresBefore = readDepartures();
  const session = await fetchSession();
  // Demandée pendant une déconnexion, la réponse vaut pour la suite : elle attend son tour.
  await departure;
  if (session !== undefined) lastAnswer = Math.max(lastAnswer, check);
  return {
    session,
    isOutdated: () => readDepartures() !== departuresBefore,
    isOvertaken: () => check < lastAnswer,
  };
}

async function fetchSession(): Promise<Session | undefined> {
  try {
    const { data, error } = await authClient.getSession();
    return error ? undefined : sessionSchema.safeParse(data).data;
  } catch {
    return undefined;
  }
}

async function showSession({ session, isOutdated, isOvertaken }: SessionAnswer): Promise<void> {
  if (isOvertaken()) return;
  const known = knownAccount();
  if (!session) {
    if (!known) setState({ status: 'signed-out' });
    // Sans réponse lisible, rien ne change : personne n'est déconnecté par une panne.
    if (known && session === null) {
      setState({ status: 'signed-in', account: known, session: 'expired' });
    }
    return;
  }
  if (known && known.id !== session.user.id) {
    const pendingCount = await countPendingChanges();
    if (isOutdated() || isOvertaken()) return;
    if (pendingCount === 0) await switchAccount(known, session.user);
    else setState({ status: 'switching', account: known, next: session.user, pendingCount });
    return;
  }
  // Un compte déjà connu a sa base : la rouvrir ici la ferait renaître si un autre onglet l'efface.
  if (!known) openLocalDatabase(session.user.id);
  writeAccount(session.user);
  setState({ status: 'signed-in', account: session.user, session: 'active' });
}

/** Suit le compte écrit par un autre onglet, sans rien écrire : les onglets se répondraient en boucle. */
function followStoredAccount(): void {
  const account = readAccount();
  if (!account) {
    departures += 1;
    closeLocalDatabase();
    setState({ status: 'signed-out' });
  } else if (account.id !== knownAccount()?.id) {
    departures += 1;
    openLocalDatabase(account.id);
    setState({ status: 'signed-in', account, session: 'unknown' });
    void refreshAccount();
  }
}

/** Le compte dont la base est sur l'appareil. */
function knownAccount(): Account | undefined {
  return state.status === 'signed-in' || state.status === 'switching' ? state.account : undefined;
}

function forgetAccount(): Promise<void> {
  departure = leaveAccount();
  return departure;
}

async function leaveAccount(): Promise<void> {
  const account = knownAccount();
  // Le compte part avant sa base : les autres onglets la ferment, et recharger la page ne le ramène pas.
  writeDeparture();
  removeItem(STORAGE_KEY);
  const departuresBefore = readDepartures();
  if (account) await waitForDatabase(() => deleteLocalDatabase(account.id));
  // Si un autre compte est arrivé d'un autre onglet pendant l'effacement, il reste.
  if (readDepartures() === departuresBefore) setState({ status: 'signed-out' });
}

async function switchAccount(previous: Account, next: Account): Promise<void> {
  writeDeparture();
  writeAccount(next);
  openLocalDatabase(next.id);
  setState({ status: 'signed-in', account: next, session: 'active' });
  await waitForDatabase(() => deleteLocalDatabase(previous.id));
}

/** `null` : file illisible. */
async function countPendingChanges(): Promise<number | null> {
  return (await waitForDatabase(() => getLocalDatabase().outbox.count())) ?? null;
}

/** `undefined` : échec, ou pas de réponse à temps. Une base qui reste part au prochain démarrage. */
async function waitForDatabase<T>(work: () => Promise<T>): Promise<T | undefined> {
  const timeout = new Promise<undefined>((resolve) => {
    setTimeout(resolve, DATABASE_TIMEOUT);
  });
  try {
    return await Promise.race([work(), timeout]);
  } catch {
    return undefined;
  }
}

function setState(next: AccountState): void {
  // Le même objet tant que rien ne change : useSyncExternalStore le compare.
  if (JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  for (const listener of listeners) listener();
}

function initialState(): AccountState {
  const stored = readItem(STORAGE_KEY);
  const account = parseAccount(stored);
  if (account) {
    openLocalDatabase(account.id);
    void waitForDatabase(() => deleteOtherLocalDatabases(account.id));
    return { status: 'signed-in', account, session: 'unknown' };
  }
  if (stored !== null) {
    // Une valeur illisible n'est pas un départ : la base du compte reste, avec sa file.
    removeItem(STORAGE_KEY);
    removeItem(DEPARTURES_KEY);
  } else if (readItem(DEPARTURES_KEY) !== null) {
    // L'effacement a pu ne pas finir avant la fermeture de la page.
    void waitForDatabase(() => deleteOtherLocalDatabases(null));
  }
  return { status: 'checking' };
}

function readAccount(): Account | undefined {
  return parseAccount(readItem(STORAGE_KEY));
}

function parseAccount(stored: string | null): Account | undefined {
  try {
    return stored === null ? undefined : accountSchema.safeParse(JSON.parse(stored)).data;
  } catch {
    return undefined;
  }
}

function writeAccount(account: Account): void {
  writeItem(STORAGE_KEY, JSON.stringify(account));
}

/** Change à chaque départ, dans cet onglet ou dans un autre, même avant l'événement `storage`. */
function readDepartures(): string {
  return `${departures} ${readItem(DEPARTURES_KEY)}`;
}

function writeDeparture(): void {
  departures += 1;
  writeItem(DEPARTURES_KEY, crypto.randomUUID());
}

// Un stockage bloqué ou plein ne doit pas empêcher d'utiliser l'app : le compte reste alors en mémoire.
function readItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function removeItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}
