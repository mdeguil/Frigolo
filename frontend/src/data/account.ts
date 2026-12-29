import { EXPECTED_ACCOUNT_HEADER } from '@frigolo/shared';
import { z } from 'zod';
import { authClient } from './auth-client';
import {
  closeLocalDatabase,
  deleteOtherLocalDatabases,
  eraseLocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
  reopenLocalDatabase,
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

type SessionStatus = 'unknown' | 'active' | 'expired';

export type AccountState =
  | { status: 'checking' } // aucun compte sur l'appareil, réponse du serveur attendue
  | { status: 'signed-out' }
  | {
      status: 'signed-in';
      account: Account;
      session: SessionStatus;
      /** Change quand la base du même compte est rouverte : les écrans se remontent pour la relire. */
      databaseKey: number;
    }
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

let databaseKey = 0;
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
// Gelée par le navigateur, une page restaurée par « Retour » a manqué ces événements.
window.addEventListener('pageshow', ({ persisted }) => {
  if (persisted) followStoredAccount();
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

/**
 * Déconnecte le compte `accountId`, s'il est encore affiché, et efface sa base. `acceptedLoss` : les
 * modifications en attente que la personne accepte de perdre, `null` pour un nombre inconnu. Si la file
 * contient plus, le compte reste sur l'appareil, session fermée, et le nouveau nombre est rendu.
 */
export async function signOut(
  accountId: string,
  acceptedLoss: number | null,
): Promise<'signed-out' | 'unreachable' | { pendingCount: number | null }> {
  if (!isShown(accountId)) return 'signed-out';
  // Seul le serveur peut effacer le cookie : sans lui, le compte reste.
  try {
    const { data } = await authClient.signOut();
    if (!successSchema.safeParse(data).success) return 'unreachable';
  } catch {
    return 'unreachable';
  }
  // Si un autre compte est arrivé pendant la demande, il reste.
  return isShown(accountId) ? forgetAccount(accountId, acceptedLoss) : 'signed-out';
}

/**
 * Abandonne les modifications affichées de l'ancien compte et passe au nouveau. Si la file a grandi, ou si
 * la session n'est plus celle du nouveau compte, l'état le montre et rien n'est effacé. `'blocked'` : la
 * base ne répond pas, rien n'est effacé non plus.
 */
export async function confirmAccountSwitch(): Promise<'done' | 'unreachable' | 'blocked'> {
  if (state.status !== 'switching') return 'done';
  const { next, pendingCount } = state;
  const answer = await askSession();
  if (answer.session === undefined) return 'unreachable';
  const isStillNext = answer.session?.user.id === next.id;
  await showSession(answer, isStillNext ? pendingCount : 0);
  return state.status === 'switching' && state.pendingCount === null ? 'blocked' : 'done';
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
  if (session.user.id !== accountId) return 'account-changed';

  const answer = await requestDeletion(accountId);
  // Le compte connecté n'est plus celui qui est affiché.
  if (answer === 'account-changed') await refreshAccount();
  const result = answer ?? (await checkDeletion(accountId));
  // Si un autre compte s'est connecté pendant la suppression, il reste.
  if (result === 'deleted' && knownAccount()?.id === accountId) {
    await forgetAccount(accountId, NO_LIMIT);
  }
  return result;
}

/** `undefined` : pas de réponse lisible, le compte est peut-être supprimé. */
async function requestDeletion(
  accountId: string,
): Promise<'deleted' | 'recent-sign-in-required' | 'account-changed' | undefined> {
  try {
    // Le cookie a pu changer depuis la relecture : le serveur vérifie que c'est bien ce compte.
    const { data, error } = await authClient.deleteUser({
      fetchOptions: { headers: { [EXPECTED_ACCOUNT_HEADER]: accountId } },
    });
    if (error?.status === 409) return 'account-changed';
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
  await showSession(answer);
  return 'account-changed';
}

/** Lit la session et met l'état à jour. `'outdated'` : le compte a changé entre-temps, rien n'est fait. */
async function checkSession(): Promise<Session | undefined | 'outdated'> {
  const answer = await askSession();
  return (await showSession(answer)) ? answer.session : 'outdated';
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

/**
 * `false` : la réponse ne vaut plus, rien n'est fait. `acceptedLoss` : les modifications en attente que la
 * personne accepte de perdre si le compte change, `null` pour un nombre inconnu.
 */
async function showSession(
  answer: SessionAnswer,
  acceptedLoss: number | null = 0,
): Promise<boolean> {
  if (answer.isOutdated() || answer.isOvertaken()) return false;
  void reopenDatabase();
  const { session } = answer;
  const known = knownAccount();
  if (!session) {
    if (!known) setState({ status: 'signed-out' });
    // Sans réponse lisible, rien ne change : personne n'est déconnecté par une panne.
    if (known && session === null) setState(signedIn(known, 'expired'));
    return true;
  }
  if (known && known.id !== session.user.id) {
    return switchAccount(known, session.user, acceptedLoss, answer);
  }
  if (!known) openLocalDatabase(session.user.id);
  // Un compte connu mais absent du stockage vient d'en être retiré par un autre onglet.
  if (!known || isStored(known)) writeAccount(session.user);
  setState(signedIn(session.user, 'active'));
  return true;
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
    setState(signedIn(account, 'unknown'));
    void refreshAccount();
  } else {
    void reopenDatabase();
  }
}

/**
 * Rouvre la base du compte affiché si un autre onglet l'a fermée, ou si elle n'a pas pu s'ouvrir. Un départ
 * retire le compte du stockage avant d'effacer la base : elle ne peut pas renaître ici.
 */
async function reopenDatabase(): Promise<void> {
  const known = knownAccount();
  if (!known || !isStored(known)) return;
  // Si elle échoue encore, les écrans restent : les remonter effacerait une saisie en cours pour rien.
  if (!(await reopenLocalDatabase(known.id))) return;
  databaseKey += 1;
  if (state.status === 'signed-in') setState(signedIn(state.account, state.session));
}

/** Le compte dont la base est sur l'appareil. */
function knownAccount(): Account | undefined {
  return state.status === 'signed-in' || state.status === 'switching' ? state.account : undefined;
}

/** Le compte est affiché, sans qu'un changement de compte soit à trancher. */
function isShown(accountId: string): boolean {
  return state.status === 'signed-in' && state.account.id === accountId;
}

function signedIn(account: Account, session: SessionStatus): AccountState {
  return { status: 'signed-in', account, session, databaseKey };
}

type Departure = 'signed-out' | { pendingCount: number | null };

function forgetAccount(accountId: string, acceptedLoss: number | null): Promise<Departure> {
  const leaving = leaveAccount(accountId, acceptedLoss);
  departure = leaving.then(() => {});
  return leaving;
}

/** Retire le compte et sa base, sauf si la file contient plus que `acceptedLoss`. */
async function leaveAccount(accountId: string, acceptedLoss: number | null): Promise<Departure> {
  const departuresBefore = readDepartures();
  const isOutdated = () => readDepartures() !== departuresBefore;
  const erasure = await eraseLocalDatabase(accountId, acceptedLoss, () => {
    // Un autre onglet est parti ou a changé de compte pendant l'attente : son choix reste.
    if (isOutdated()) return false;
    // Le compte part avant sa base : les autres onglets la ferment, et recharger la page ne le ramène pas.
    writeDeparture();
    removeItem(STORAGE_KEY);
    return true;
  });
  if (erasure.erased) {
    // Si un compte est arrivé d'un autre onglet pendant l'effacement, il reste.
    if (readAccount()) return 'signed-out';
    // Un effacement abandonné laisse la base ouverte.
    closeLocalDatabase();
    setState({ status: 'signed-out' });
    return 'signed-out';
  }
  if (isOutdated()) {
    // Son événement `storage` n'est peut-être pas encore arrivé.
    followStoredAccount();
    return 'signed-out';
  }
  const known = knownAccount();
  if (known) setState(signedIn(known, 'expired'));
  return { pendingCount: erasure.pendingCount };
}

/** Passe au compte `next`, ou demande quoi faire si la file contient plus que `acceptedLoss`. */
async function switchAccount(
  previous: Account,
  next: Account,
  acceptedLoss: number | null,
  { isOutdated, isOvertaken }: SessionAnswer,
): Promise<boolean> {
  const erasure = await eraseLocalDatabase(previous.id, acceptedLoss, () => {
    if (isOutdated() || isOvertaken()) return false;
    writeDeparture();
    writeAccount(next);
    openLocalDatabase(next.id);
    setState(signedIn(next, 'active'));
    return true;
  });
  if (erasure.erased) return true;
  if (isOutdated() || isOvertaken()) return false;
  const { pendingCount } = erasure;
  setState({ status: 'switching', account: previous, next, pendingCount });
  return true;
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
    cleanUp();
    return signedIn(account, 'unknown');
  }
  if (stored !== null) {
    // Une valeur illisible n'est pas un départ : la base reste, et son compte la retrouve s'il se
    // reconnecte. Si c'est un autre compte, elle part au démarrage suivant.
    removeItem(STORAGE_KEY);
    removeItem(DEPARTURES_KEY);
  } else if (readItem(DEPARTURES_KEY) !== null) {
    cleanUp();
  }
  return { status: 'checking' };
}

/** Efface les bases restées d'un départ précédent, dont l'effacement n'a pas fini à temps. */
function cleanUp(): void {
  deleteOtherLocalDatabases(() => readAccount()?.id).catch(() => {});
}

function readAccount(): Account | undefined {
  return parseAccount(readItem(STORAGE_KEY));
}

function isStored(account: Account): boolean {
  return readAccount()?.id === account.id;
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
