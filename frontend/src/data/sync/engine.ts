/** Suit le compte affiché et tient sa base à jour avec le serveur, sans qu'aucun écran ne le demande. */
import { announcementSchema } from '@frigolo/shared';
import { liveQuery } from 'dexie';
import { getAccountState, refreshAccount, subscribeToAccount } from '../account';
import { countPendingChanges, findLocalDatabase, type LocalDatabase } from '../local-database';
import { startTimeout } from '../start-timeout';
import { runCycle, sendPendingChanges, showSignedOut } from './cycle';

const MAX_DELAY = 60_000;
const LAST_SEND_TIMEOUT = 10_000;

export function retryDelay(failures: number): number {
  return Math.min(1_000 * 2 ** (failures - 1), MAX_DELAY);
}

/** Suit le compte affiché. Rend la fonction d'arrêt. */
export function startSync(): () => void {
  let followed = '';
  let stopAccount = () => {};
  let isUpdateRequired = false;

  function follow() {
    // Le serveur ne comprend plus cette version de l'app : seul un rechargement y change quelque chose.
    if (isUpdateRequired) return;
    const state = getAccountState();
    if (state.status !== 'signed-in') {
      stopAccount();
      followed = '';
      return;
    }
    const { account, databaseKey, session } = state;
    const isExpired = session === 'expired';
    const next = `${account.id} ${databaseKey} ${isExpired}`;
    if (next === followed) return;
    stopAccount();
    // Sans base, le moteur attend le prochain changement du compte.
    const db = findLocalDatabase(account.id);
    followed = db ? next : '';
    if (!db) return;
    if (isExpired) showSignedOut(db).catch(() => {});
    else stopAccount = syncAccount(db, account.id, stopForUpdate);
  }

  function stopForUpdate() {
    isUpdateRequired = true;
    // Une fois la nouvelle version prête, le bandeau de mise à jour propose de recharger.
    navigator.serviceWorker
      ?.getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  }

  // Le navigateur efface d'abord les bases qu'on ne lui a pas demandé de garder.
  navigator.storage?.persist().catch(() => {});
  const unsubscribe = subscribeToAccount(follow);
  follow();
  return () => {
    unsubscribe();
    stopAccount();
  };
}

/**
 * Tente un dernier envoi, 10 s au plus. Rend le nombre de modifications restantes, ou `null` si la file est
 * illisible.
 */
export async function settlePendingChanges(): Promise<number | null> {
  const state = getAccountState();
  if (state.status !== 'signed-in') return 0;
  const { id } = state.account;
  const pendingCount = await countPendingChanges(id);
  const db = findLocalDatabase(id);
  if (!pendingCount || !db) return pendingCount;

  const { signal, withinTimeout, stop } = startTimeout(LAST_SEND_TIMEOUT);
  // Peu importe la raison d'un échec : seul compte ce qui reste.
  await withinTimeout(sendPendingChanges(db, id, { signal })).catch(() => {});
  stop();
  return countPendingChanges(id);
}

/** Lance les cycles d'une base, un à la fois, tant que l'onglet est visible. Rend la fonction d'arrêt. */
function syncAccount(
  db: LocalDatabase,
  accountId: string,
  onUpdateRequired: () => void,
): () => void {
  const stopping = new AbortController();
  let isRequested = false;
  let running: Promise<void> | undefined;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let stream: EventSource | undefined;

  const isActive = () => !stopping.signal.aborted && document.visibilityState === 'visible';

  function request() {
    if (!isActive()) return;
    isRequested = true;
    running ??= run();
  }

  async function run() {
    // Ce qui est demandé pendant un cycle en lance un seul de plus, après.
    while (isRequested && isActive()) {
      isRequested = false;
      await cycle();
    }
    running = undefined;
  }

  async function cycle() {
    clearTimeout(retry);
    // Un rejet : plus rien à synchroniser. `startSync` repartira avec la base suivante.
    const result = await runCycle(db, accountId, { signal: stopping.signal }).catch(stop);
    if (stopping.signal.aborted) return;
    if (result === 'done') {
      failures = 0;
      openStream();
    } else if (result === 'unreachable' || result === 'failed') {
      failures += 1;
      retryIn(retryDelay(failures));
    } else {
      isRequested = false;
      if (result === 'update-required') {
        stop();
        onUpdateRequired();
      } else {
        // Une seule lecture : si la session a expiré ou changé, `startSync` arrête ce moteur.
        void refreshAccount();
      }
    }
  }

  function retryIn(delay: number) {
    clearTimeout(retry);
    retry = setTimeout(request, delay);
  }

  /** Le serveur y annonce les listes changées. Le navigateur se reconnecte seul, sauf après un refus. */
  function openStream() {
    if (!isActive() || (stream && stream.readyState !== EventSource.CLOSED)) return;
    const opened = new EventSource('/api/sync/events');
    stream = opened;
    // Ce qui a changé avant l'ouverture n'a pas été annoncé.
    opened.addEventListener('open', request);
    opened.addEventListener('list', ({ data }) => void handleAnnouncement(data));
    opened.addEventListener('error', () => {
      // Après un échec, un essai est déjà prévu : il rouvrira le flux.
      if (opened.readyState === EventSource.CLOSED && failures === 0) retryIn(MAX_DELAY);
    });
  }

  async function handleAnnouncement(data: string) {
    // Le cycle en cours reçoit peut-être déjà cette version, comme après son propre envoi.
    await running;
    if (!(await isKnown(data).catch(() => false))) request();
  }

  async function isKnown(data: string): Promise<boolean> {
    const { id, version } = announcementSchema.parse(JSON.parse(data));
    return (await db.lists.get(id))?.version === version;
  }

  function restart() {
    failures = 0;
    request();
  }

  function handleVisibility() {
    if (document.visibilityState === 'visible') restart();
    // Un navigateur limite les connexions ouvertes par site, tous onglets compris.
    else stream?.close();
  }

  function stop() {
    // Un cycle qui attend encore son tour ne partira pas. Celui qui est en cours finit.
    stopping.abort();
    clearTimeout(retry);
    subscription.unsubscribe();
    stream?.close();
    window.removeEventListener('online', restart);
    document.removeEventListener('visibilitychange', handleVisibility);
  }

  let isStarted = false;
  // Voit les écritures de tous les onglets. La première lecture, base ouverte, sert de démarrage.
  const subscription = liveQuery(() => db.outbox.count()).subscribe({
    next(count) {
      if (!isStarted || count > 0) request();
      isStarted = true;
    },
    // Base impossible à ouvrir : `databaseKey` change si elle se rouvre.
    error() {},
  });
  window.addEventListener('online', restart);
  document.addEventListener('visibilitychange', handleVisibility);
  return stop;
}
