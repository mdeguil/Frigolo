/** Suit le compte affiché et tient sa base à jour avec le serveur, sans qu'aucun écran ne le demande. */
import { announcementSchema } from '@frigolo/shared';
import { liveQuery } from 'dexie';
import { getAccountState, refreshAccount, subscribeToAccount } from '../account';
import {
  countPendingChanges,
  findLocalDatabase,
  type LocalDatabase,
  readLastRefusal,
} from '../local-database';
import { startTimeout } from '../start-timeout';
import { runCycle, sendPendingChanges, showSignedOut } from './cycle';

const MAX_DELAY = 60_000;
/** Le flux d'annonces peut mourir sans erreur : l'app ne l'attend pas plus longtemps. */
const QUIET_DELAY = 5 * 60_000;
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
    findUpdate();
  }

  /** Une fois la nouvelle version prête, le bandeau de mise à jour propose de recharger. */
  function findUpdate() {
    if (!isUpdateRequired || document.visibilityState !== 'visible') return;
    navigator.serviceWorker
      ?.getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {});
  }

  // Le navigateur efface d'abord les bases qu'on ne lui a pas demandé de garder.
  navigator.storage?.persist().catch(() => {});
  const unsubscribe = subscribeToAccount(follow);
  // Une recherche peut échouer, et une app installée ne se recharge presque jamais.
  window.addEventListener('online', findUpdate);
  document.addEventListener('visibilitychange', findUpdate);
  follow();
  return () => {
    window.removeEventListener('online', findUpdate);
    document.removeEventListener('visibilitychange', findUpdate);
    unsubscribe();
    stopAccount();
  };
}

/**
 * Tente un dernier envoi, 10 s au plus, annoncé par `onSending` s'il y a quelque chose à envoyer. Rend le
 * nombre de modifications restantes, ou `null` si la base est illisible. `'refused'` : plus rien n'attend, mais
 * un refus vient d'arriver, et effacer la base effacerait son message.
 */
export async function settlePendingChanges(
  onSending: () => void,
): Promise<number | null | 'refused'> {
  const state = getAccountState();
  if (state.status !== 'signed-in') return 0;
  const { id } = state.account;
  // Le refus d'abord : un cycle déjà commencé peut vider la file, avec un refus, juste avant le comptage.
  const [lastRefusal, pendingCount] = await Promise.all([
    readLastRefusal(id),
    countPendingChanges(id),
  ]);
  const db = findLocalDatabase(id);
  if (pendingCount === null || !db) return pendingCount;

  if (pendingCount > 0) {
    onSending();
    const { signal, withinTimeout, stop } = startTimeout(LAST_SEND_TIMEOUT);
    // Peu importe la raison d'un échec : seul compte ce qui reste.
    await withinTimeout(sendPendingChanges(db, id, { signal })).catch(() => {});
    stop();
  }
  const remaining = await countPendingChanges(id);
  if (remaining !== 0) return remaining;
  const newRefusal = await readLastRefusal(id);
  if (lastRefusal === null || newRefusal === null) return null;
  return newRefusal > lastRefusal ? 'refused' : 0;
}

/** Lance les cycles d'une base, un à la fois, tant que l'onglet est visible. Rend la fonction d'arrêt. */
function syncAccount(
  db: LocalDatabase,
  accountId: string,
  onUpdateRequired: () => void,
): () => void {
  let isStopped = false;
  let isRequested = false;
  let running: Promise<void> | undefined;
  /** Abandonne le cycle s'il attend encore son tour. Déjà commencé, il finit. */
  let turn: AbortController | undefined;
  let failures = 0;
  let next: ReturnType<typeof setTimeout> | undefined;
  let stream: EventSource | undefined;

  const isActive = () => !isStopped && document.visibilityState === 'visible';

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

  /** Chaque cycle prévoit le suivant : l'app ne reste jamais sans rien recevoir. */
  async function cycle() {
    clearTimeout(next);
    turn = new AbortController();
    const { signal } = turn;
    const result = await runCycle(db, accountId, { signal }).catch(() => undefined);
    // Sans résultat : tour abandonné, ou plus de base. `startSync` repartira avec la suivante.
    if (!result || isStopped) return;
    if (result === 'done') {
      failures = 0;
      cycleIn(QUIET_DELAY);
      openStream();
    } else if (result === 'unreachable' || result === 'failed') {
      failures += 1;
      cycleIn(retryDelay(failures));
    } else if (result === 'update-required') {
      stop();
      onUpdateRequired();
    } else {
      isRequested = false;
      cycleIn(MAX_DELAY);
      // Si la session a vraiment expiré ou changé, `startSync` arrête ce moteur.
      void refreshAccount();
    }
  }

  function cycleIn(delay: number) {
    clearTimeout(next);
    if (isActive()) next = setTimeout(request, delay);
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
      if (opened.readyState === EventSource.CLOSED && failures === 0) cycleIn(MAX_DELAY);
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
    else pause();
  }

  function pause() {
    // Le navigateur peut geler un onglet caché : s'il obtenait son tour, il bloquerait les autres.
    turn?.abort();
    clearTimeout(next);
    // Un navigateur limite les connexions ouvertes par site, tous onglets compris.
    stream?.close();
  }

  function stop() {
    isStopped = true;
    pause();
    subscription.unsubscribe();
    window.removeEventListener('online', restart);
    window.removeEventListener('offline', restart);
    document.removeEventListener('visibilitychange', handleVisibility);
  }

  // Voit les écritures de tous les onglets. Seul un numéro plus grand en est une : compter prendrait un
  // envoi réussi pour une écriture. La première lecture, base ouverte, sert de démarrage.
  let lastSeq = -1;
  const subscription = liveQuery(() => db.outbox.orderBy('seq').last()).subscribe({
    next(entry) {
      const seq = entry?.seq ?? 0;
      if (seq > lastSeq) restart();
      // Pas le plus grand jamais vu : si la base renaît vide, les numéros repartent de 1.
      lastSeq = seq;
    },
    // Base impossible à ouvrir : `databaseKey` change si elle se rouvre.
    error() {},
  });
  window.addEventListener('online', restart);
  // Rien à envoyer, mais l'échec du cycle dit tout de suite qu'on est hors ligne.
  window.addEventListener('offline', restart);
  document.addEventListener('visibilitychange', handleVisibility);
  return stop;
}
