/** Base du navigateur, propre à un compte : listes, articles et file des modifications à envoyer. */
import type { ItemRow, ListRow, RefusalReason } from '@frigolo/shared';
import { Dexie, type EntityTable } from 'dexie';
import { startTimeout } from './start-timeout';

const PREFIX = 'frigolo-';

export interface ListRecord extends ListRow {
  /** 0 tant que le serveur ne l'a pas rendue, ou s'il doit la rendre entière. */
  version: number;
}

/** Sans version : celle de sa liste compte aussi les changements de ses articles. */
export type ItemRecord = ItemRow;

export interface OutboxEntry {
  seq: number;
  /** Celui de la base ouverte au moment de l'écriture. */
  clientId: string;
  table: 'lists' | 'items';
  rowId: string;
  op: 'create' | 'update';
  fields: Record<string, unknown>;
}

export interface RefusedChange {
  id: number;
  label: string;
  reason: RefusalReason;
  /** Les articles perdus avec leur liste. Absent des refus d'avant. */
  items?: string[];
}

export type SyncLink =
  'syncing' | 'idle' | 'unreachable' | 'failed' | 'signed-out' | 'update-required';

export interface DeviceState {
  key: 'device';
  link: SyncLink;
  pulledAt: string | null;
}

export type LocalDatabase = Dexie & {
  lists: EntityTable<ListRecord, 'id'>;
  items: EntityTable<ItemRecord, 'id'>;
  outbox: EntityTable<OutboxEntry, 'seq'>;
  refused: EntityTable<RefusedChange, 'id'>;
  device: EntityTable<DeviceState, 'key'>;
  /**
   * Avec `seq`, l'identité d'une modification pour le serveur, qui ignore celles déjà vues. Tiré au hasard à
   * chaque ouverture, jamais relu du disque : si la base revient en arrière ou renaît vide, ses numéros
   * resservent, et une nouvelle modification passerait pour une ancienne.
   */
  clientId: string;
};

/**
 * `erased` : vrai aussi pour une base laissée au prochain démarrage. `pendingCount` : ce qui attend encore
 * dans la file, ou `null` si la base ne répond pas.
 */
export type Erasure = { erased: true } | { erased: false; pendingCount: number | null };

/** Pour `eraseLocalDatabase`, quand le compte est supprimé : tout ce qui attend peut être perdu. */
export const NO_LIMIT = Number.POSITIVE_INFINITY;

// Un autre onglet, ou le navigateur, peut bloquer la base.
const ERASURE_TIMEOUT = 2_000;

let current: LocalDatabase | undefined;

function createDatabase(name: string): LocalDatabase {
  // `strict` : sans lui, Chrome annonce une écriture finie avant qu'elle soit sur le disque, et une coupure
  // de courant l'annule.
  const db = new Dexie(name, { chromeTransactionDurability: 'strict' }) as LocalDatabase;
  db.version(1).stores({
    lists: 'id',
    outbox: '++seq, [table+rowId]',
    refused: '++id',
    device: 'key',
  });
  db.version(2).stores({ items: 'id, listId' });
  db.on('populate', (transaction) => {
    transaction.table('device').add({ key: 'device', link: 'syncing', pulledAt: null });
  });
  // `true` : à chaque ouverture, même quand Dexie rouvre seule cette instance.
  db.on(
    'ready',
    () => {
      db.clientId = crypto.randomUUID();
    },
    true,
  );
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

/** La base ouverte, si c'est celle de ce compte. */
export function findLocalDatabase(accountId: string): LocalDatabase | undefined {
  return current?.name === PREFIX + accountId ? current : undefined;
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

/** Ce qui attend dans la file du compte, ou `null` si sa base ne répond pas. */
export function countPendingChanges(accountId: string): Promise<number | null> {
  return readInTime(() => countOutbox(accountId));
}

/**
 * Le numéro du dernier refus que la personne n'a pas effacé, 0 s'il n'y en a pas, ou `null` si la base ne
 * répond pas. Un nouveau refus a toujours un numéro plus grand.
 */
export function readLastRefusal(accountId: string): Promise<number | null> {
  return readInTime(async () => {
    const last = await findOpenDatabase(accountId).refused.toCollection().last();
    return last?.id ?? 0;
  });
}

async function readInTime(read: () => Promise<number>): Promise<number | null> {
  const { withinTimeout, stop } = startTimeout(ERASURE_TIMEOUT);
  const value = await withinTimeout(read()).catch(() => null);
  stop();
  return value;
}

/**
 * Efface la base du compte, sauf si sa file contient plus de modifications que `acceptedLoss`. Avec `null`,
 * la personne a accepté un nombre inconnu : il ne vaut que si la base reste muette. Aucune écriture ne
 * s'ajoute entre le comptage et l'effacement. `leave` est appelée entre les deux : elle retire le compte de
 * l'appareil, ou rend `false` pour renoncer. Avec `NO_LIMIT`, rien n'est à compter : `leave` passe en
 * premier, et recharger la page pendant l'attente ne ramène pas un compte supprimé.
 */
export async function eraseLocalDatabase(
  accountId: string,
  acceptedLoss: number | null,
  leave: () => boolean = () => true,
): Promise<Erasure> {
  const name = PREFIX + accountId;
  const isUnlimited = acceptedLoss === NO_LIMIT;
  if (isUnlimited && !leave()) return { erased: false, pendingCount: null };
  const isAccepted = (pendingCount: number | null) =>
    pendingCount === null ? acceptedLoss === null : pendingCount <= (acceptedLoss ?? 0);
  const { signal, withinTimeout, stop } = startTimeout(ERASURE_TIMEOUT);
  try {
    return await navigator.locks.request(name, { signal }, async (): Promise<Erasure> => {
      if (!isUnlimited) {
        const pendingCount = await withinTimeout(countOutbox(accountId)).catch(() => null);
        if (!isAccepted(pendingCount) || !leave()) return { erased: false, pendingCount };
      }
      // Ce qui ne s'efface pas à temps part au prochain démarrage.
      await withinTimeout(deleteDatabase(name)).catch(() => {});
      return { erased: true };
    });
  } catch {
    // Le verrou n'est pas venu. Quand tout peut être perdu, la base part au prochain démarrage.
    if (isUnlimited || (isAccepted(null) && leave())) return { erased: true };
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

async function countOutbox(accountId: string): Promise<number> {
  return findOpenDatabase(accountId).outbox.count();
}

function findOpenDatabase(accountId: string): LocalDatabase {
  const db = findLocalDatabase(accountId);
  if (!db) throw new Error("La base de ce compte n'est pas ouverte.");
  return db;
}

async function deleteDatabase(name: string): Promise<void> {
  if (current?.name === name) closeLocalDatabase();
  await Dexie.delete(name);
}
