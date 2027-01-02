/** Un échange complet avec le serveur : vider la file, puis recevoir. */
import {
  MAX_PUSH_ENTRIES,
  type PullRequest,
  type PushRequest,
  SYNC_PROTOCOL,
} from '@frigolo/shared';
import type { LocalDatabase, SyncLink } from '../local-database';
import { pull, push, type SyncFailure } from './api';
import { applyPullResponse, applyPushResponse } from './apply';

interface TurnOptions {
  /** Abandonne l'attente du cycle en cours, dans cet onglet ou un autre. */
  signal?: AbortSignal;
}

/**
 * Rejette si la base vient d'être effacée, ou sans verrou dans ce navigateur : le moteur attend le
 * prochain déclencheur.
 */
export function runCycle(
  db: LocalDatabase,
  accountId: string,
  options?: TurnOptions,
): Promise<'done' | SyncFailure> {
  const work = async () => {
    await showLink(db, 'syncing');
    const result = await sendThenReceive(db, accountId).catch((error: unknown) => {
      if (db.hasBeenClosed()) throw error;
      console.error('Synchro interrompue :', error);
      return 'failed' as const;
    });
    await showLink(db, linkAfter(result));
    return result;
  };
  return inTurn(db, work, options);
}

/** Vide seulement la file. */
export function sendPendingChanges(
  db: LocalDatabase,
  accountId: string,
  options?: TurnOptions,
): Promise<'done' | SyncFailure> {
  return inTurn(db, () => emptyOutbox(db, accountId), options);
}

/** La session a expiré : plus aucun cycle ne le dira. */
export function showSignedOut(db: LocalDatabase): Promise<void> {
  return inTurn(db, () => showLink(db, 'signed-out'));
}

/**
 * Un seul onglet à la fois : deux cycles mêlés laisseraient une ancienne valeur sous une version à jour.
 * Ce verrou n'est pas celui de la base : une écriture n'attend jamais le réseau.
 */
async function inTurn<T>(
  db: LocalDatabase,
  work: () => Promise<T>,
  options: TurnOptions = {},
): Promise<T> {
  return navigator.locks.request(`${db.name}-sync`, options, work);
}

async function sendThenReceive(
  db: LocalDatabase,
  accountId: string,
): Promise<'done' | SyncFailure> {
  const sent = await emptyOutbox(db, accountId);
  return sent === 'done' ? receive(db, accountId) : sent;
}

async function emptyOutbox(db: LocalDatabase, accountId: string): Promise<'done' | SyncFailure> {
  for (;;) {
    // Relue à chaque tour : des écritures ont pu s'ajouter pendant l'envoi.
    const waiting = await db.outbox.orderBy('seq').limit(MAX_PUSH_ENTRIES).toArray();
    const [first] = waiting;
    if (!first) return 'done';

    // Un envoi n'a qu'un `clientId` : il s'arrête à la première entrée d'une autre ouverture de la base.
    const { clientId } = first;
    const end = waiting.findIndex((entry) => entry.clientId !== clientId);
    const entries = end < 0 ? waiting : waiting.slice(0, end);
    const request: PushRequest = { protocol: SYNC_PROTOCOL, accountId, clientId, entries };
    const result = await push(request);
    if (!result.ok) return result.failure;

    // Sans avancée, la même file repartirait sans fin.
    if (result.data.lastSeq < first.seq) return 'failed';
    await applyPushResponse(db, request, result.data);
  }
}

async function receive(db: LocalDatabase, accountId: string): Promise<'done' | SyncFailure> {
  const request: PullRequest = {
    protocol: SYNC_PROTOCOL,
    accountId,
    lists: await readKnownVersions(db),
  };
  const result = await pull(request);
  if (!result.ok) return result.failure;
  await applyPullResponse(db, request, result.data);
  return 'done';
}

/**
 * Une liste en version 0 est à recevoir entière : le serveur la rend, même supprimée depuis. Sauf si une
 * modification de la liste attend encore : il ne la connaît peut-être pas. Celles de ses articles n'y changent
 * rien, car elles partent toujours après sa création.
 */
function readKnownVersions(db: LocalDatabase): Promise<PullRequest['lists']> {
  return db.transaction('r', db.lists, db.outbox, async () => {
    const entries = await db.outbox.toArray();
    const pending = new Set(
      entries.filter(({ table }) => table === 'lists').map(({ rowId }) => rowId),
    );
    const lists = await db.lists.toArray();
    const known = lists.filter(({ id, version }) => version > 0 || !pending.has(id));
    return Object.fromEntries(known.map(({ id, version }) => [id, version]));
  });
}

function linkAfter(result: 'done' | SyncFailure): SyncLink {
  if (result === 'done') return 'idle';
  // La session n'est plus celle de ce compte : il faut se reconnecter.
  return result === 'account-changed' ? 'signed-out' : result;
}

/** Au mieux : un état qui ne s'enregistre pas n'arrête pas la synchro. */
async function showLink(db: LocalDatabase, link: SyncLink): Promise<void> {
  await db.device.update('device', { link }).catch(() => {});
}
