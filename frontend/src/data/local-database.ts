/** Base du navigateur, propre à un compte : les listes et la file des modifications à envoyer. */
import type { ListRow, RefusalReason } from '@frigolo/shared';
import { Dexie, type EntityTable } from 'dexie';

const PREFIX = 'frigolo-';

export interface ListRecord extends ListRow {
  /** 0 tant que le serveur ne l'a pas rendue. */
  version: number;
}

export interface OutboxEntry {
  seq: number;
  table: 'lists';
  rowId: string;
  op: 'create' | 'update';
  fields: Record<string, unknown>;
}

export interface RefusedChange {
  id: number;
  label: string;
  reason: RefusalReason;
}

export type SyncLink =
  'syncing' | 'idle' | 'unreachable' | 'failed' | 'signed-out' | 'update-required';

export interface DeviceState {
  key: 'device';
  clientId: string;
  link: SyncLink;
  pulledAt: string | null;
}

export type LocalDatabase = Dexie & {
  lists: EntityTable<ListRecord, 'id'>;
  outbox: EntityTable<OutboxEntry, 'seq'>;
  refused: EntityTable<RefusedChange, 'id'>;
  device: EntityTable<DeviceState, 'key'>;
};

/**
 * `erased` : vrai aussi pour une base laissée au prochain démarrage. `pendingCount` : ce qui attend encore
 * dans la file, ou `null` si la base ne répond pas.
 */
export type Erasure = { erased: true } | { erased: false; pendingCount: number | null };

/** Pour `eraseLocalDatabase` : tout ce qui attend peut être perdu. */
export const NO_LIMIT = Number.POSITIVE_INFINITY;

// Un autre onglet, ou le navigateur, peut bloquer la base.
const ERASURE_TIMEOUT = 2_000;

let current: LocalDatabase | undefined;

function createDatabase(name: string): LocalDatabase {
  const db = new Dexie(name) as LocalDatabase;
  db.version(1).stores({
    lists: 'id',
    outbox: '++seq, [table+rowId]',
    refused: '++id',
    device: 'key',
  });
  db.on('populate', (transaction) => {
    transaction
      .table('device')
      .add({ key: 'device', clientId: crypto.randomUUID(), link: 'idle', pulledAt: null });
  });
  // Un autre onglet efface la base. Sans `return false`, Dexie la recréerait vide.
  db.on('versionchange', () => {
    db.close();
    return false;
  });
  return db;
}

export function openLocalDatabase(accountId: string): LocalDatabase {
  const name = PREFIX + accountId;
  // `hasFailed` : fermée, ou jamais ouverte.
  if (current?.name === name && !current.hasFailed()) return current;
  closeLocalDatabase();
  current = createDatabase(name);
  // Tout de suite, et non à la première lecture : effacée d'ici là par un autre onglet, la base
  // renaîtrait vide. Un échec se voit à chaque lecture, qui échoue à son tour.
  current.open().catch(() => {});
  return current;
}

export function getLocalDatabase(): LocalDatabase {
  if (!current) throw new Error('Aucune base locale ouverte.');
  return current;
}

/** Rouvre la base fermée ou en échec. `true` si une nouvelle s'est ouverte : les écrans doivent la relire. */
export async function reopenLocalDatabase(accountId: string): Promise<boolean> {
  const previous = current;
  const db = openLocalDatabase(accountId);
  if (db === previous) return false;
  return db.open().then(
    () => true,
    () => false,
  );
}

export function closeLocalDatabase(): void {
  current?.close();
  current = undefined;
}

/**
 * Toute écriture qui ajoute à la file passe par ici. Elle attend l'effacement en cours : s'il va au bout,
 * elle trouve la base fermée et échoue, au lieu de se perdre sans bruit.
 */
export function writeToOutbox(db: LocalDatabase, write: () => Promise<void>): Promise<void> {
  return navigator.locks.request(db.name, { mode: 'shared' }, write);
}

/**
 * Efface la base du compte, sauf si sa file contient plus de modifications que `acceptedLoss`. Aucune
 * écriture ne s'ajoute entre le comptage et l'effacement. `leave` est appelée entre les deux : elle retire
 * le compte de l'appareil, ou rend `false` pour renoncer.
 */
export async function eraseLocalDatabase(
  accountId: string,
  acceptedLoss: number,
  leave: () => boolean = () => true,
): Promise<Erasure> {
  const name = PREFIX + accountId;
  const { signal, withinTimeout, stop } = startTimeout();
  try {
    return await navigator.locks.request(name, { signal }, async (): Promise<Erasure> => {
      // Sans limite, le nombre ne compte pas : une base muette ne retient personne.
      const pendingCount = acceptedLoss === NO_LIMIT ? 0 : await withinTimeout(countOutbox(name));
      if (pendingCount > acceptedLoss || !leave()) return { erased: false, pendingCount };
      // Ce qui ne s'efface pas à temps part au prochain démarrage.
      await withinTimeout(deleteDatabase(name)).catch(() => {});
      return { erased: true };
    });
  } catch {
    // Quand tout peut être perdu, personne n'attend une base bloquée : elle part au prochain démarrage.
    if (acceptedLoss === NO_LIMIT && leave()) return { erased: true };
    return { erased: false, pendingCount: null };
  } finally {
    stop();
  }
}

/** `readKept` donne le compte à garder. Il est lu au dernier moment : un autre onglet a pu en changer. */
export async function deleteOtherLocalDatabases(readKept: () => string | undefined): Promise<void> {
  const names = await Dexie.getDatabaseNames();
  const kept = PREFIX + readKept();
  const others = names.filter((name) => name.startsWith(PREFIX) && name !== kept);
  await Promise.all(others.map(deleteDatabase));
}

async function countOutbox(name: string): Promise<number> {
  const db = getLocalDatabase();
  if (db.name !== name) throw new Error("La base de ce compte n'est pas ouverte.");
  return db.outbox.count();
}

async function deleteDatabase(name: string): Promise<void> {
  if (current?.name === name) closeLocalDatabase();
  await Dexie.delete(name);
}

/** Un seul délai pour toutes les étapes : le verrou, le comptage, l'effacement. */
function startTimeout() {
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), ERASURE_TIMEOUT);
  const expired = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  // Le délai peut passer pendant l'attente du verrou, quand personne n'écoute encore cette promesse.
  expired.catch(() => {});
  return {
    signal,
    withinTimeout: <T>(work: Promise<T>) => Promise.race([work, expired]),
    stop: () => clearTimeout(timer),
  };
}
