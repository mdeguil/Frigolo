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
  if (current?.name === name && !current.hasBeenClosed()) return current;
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

export function closeLocalDatabase(): void {
  current?.close();
  current = undefined;
}

async function deleteDatabase(name: string): Promise<void> {
  if (current?.name === name) closeLocalDatabase();
  await Dexie.delete(name);
}

export function deleteLocalDatabase(accountId: string): Promise<void> {
  return deleteDatabase(PREFIX + accountId);
}

export async function deleteOtherLocalDatabases(accountId: string | null): Promise<void> {
  const kept = accountId === null ? null : PREFIX + accountId;
  const names = await Dexie.getDatabaseNames();
  // `current` : un compte a pu se connecter pendant la lecture des noms.
  const others = names.filter(
    (name) => name.startsWith(PREFIX) && name !== kept && name !== current?.name,
  );
  await Promise.all(others.map(deleteDatabase));
}
