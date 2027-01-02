import type { ItemRow, ListRow, PushEntry, PushRequest, PushResponse } from '@frigolo/shared';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.ts';
import type { SyncedTable } from '../db/synced-table.ts';
import { user } from '../features/auth/index.ts';
import { itemsSync } from '../features/items/index.ts';
import { listMembers, lists, listsSync } from '../features/lists/index.ts';
import { syncClients } from './schema.ts';

/** Les tables synchronisées, chacune avec la forme de sa ligne. */
const synced: { lists: SyncedTable<ListRow>; items: SyncedTable<ItemRow> } = {
  lists: listsSync,
  items: itemsSync,
};
/** Une `Map` : un objet aurait aussi des clés comme `constructor`. */
const tables = new Map(Object.entries(synced));

type Refused = PushResponse['refused'][number];

/** Le refus avec l'état actuel de sa ligne, dont la forme dépend de la table. */
async function withRow(
  tx: Transaction,
  userId: string,
  refusal: Omit<Refused, 'row'>,
): Promise<Refused> {
  const row = (await tables.get(refusal.table)?.read(tx, userId, refusal.rowId)) ?? null;
  // TypeScript ne relie pas la table à la forme de sa ligne.
  return { ...refusal, row } as Refused;
}

/** Les listes du compte que ces entrées touchent, toutes tables réunies. */
async function touchedLists(tx: Transaction, userId: string, entries: PushEntry[]) {
  const ids = new Set<string>();
  // L'une après l'autre : la transaction n'a qu'une connexion.
  for (const table of tables.values()) {
    for (const id of await table.listIds(tx, userId, entries)) ids.add(id);
  }
  return [...ids];
}

/** Une liste changée par un envoi, et les comptes à prévenir. */
export interface ListChange {
  id: string;
  version: number;
  memberIds: string[];
}

/**
 * Retient le compte jusqu'à la fin de l'envoi : sa suppression attend, au lieu de prendre les mêmes
 * verrous dans l'autre ordre. Rend `false` s'il est déjà supprimé.
 */
async function lockAccount(tx: Transaction, userId: string) {
  const found = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, userId))
    .for('key share');
  return found.length > 0;
}

/** La ligne de l'appareil, verrouillée : ses envois passent l'un après l'autre. */
async function lockClient(tx: Transaction, userId: string, clientId: string) {
  await tx.insert(syncClients).values({ clientId, userId }).onConflictDoNothing();
  const [client] = await tx
    .select()
    .from(syncClients)
    .where(eq(syncClients.clientId, clientId))
    .for('update');
  if (!client) throw new Error('Appareil introuvable après sa création');
  return client;
}

/**
 * Verrouille d'un coup les listes touchées, toujours dans le même ordre : deux envois croisés ne
 * se bloquent pas. Rend leur version avant l'envoi.
 */
async function lockLists(tx: Transaction, userId: string, entries: PushEntry[]) {
  const ids = await touchedLists(tx, userId, entries);
  const locked = await tx
    .select({ id: lists.id, version: lists.version })
    .from(lists)
    .where(inArray(lists.id, ids))
    .orderBy(asc(lists.id))
    .for('update');
  return new Map(locked.map((list) => [list.id, list.version]));
}

async function findChanges(
  tx: Transaction,
  userId: string,
  accepted: PushEntry[],
  versionsBefore: Map<string, number>,
): Promise<ListChange[]> {
  const ids = await touchedLists(tx, userId, accepted);
  const rows = await tx
    .select({ id: lists.id, version: lists.version, memberId: listMembers.userId })
    .from(lists)
    .innerJoin(listMembers, eq(listMembers.listId, lists.id))
    .where(inArray(lists.id, ids));

  const changes = new Map<string, ListChange>();
  for (const { id, version, memberId } of rows) {
    if (versionsBefore.get(id) === version) continue;
    const change = changes.get(id) ?? { id, version, memberIds: [] };
    change.memberIds.push(memberId);
    changes.set(id, change);
  }
  return [...changes.values()];
}

/**
 * Applique un envoi en une transaction. Une entrée refusée n'arrête pas le lot ; une erreur
 * imprévue l'annule en entier, et l'appareil le renverra.
 */
export function applyPush(
  db: Database,
  userId: string,
  { clientId, entries }: PushRequest,
): Promise<{ response: PushResponse; changes: ListChange[] } | 'account-changed' | 'signed-out'> {
  return db.transaction(async (tx) => {
    if (!(await lockAccount(tx, userId))) return 'signed-out';
    const client = await lockClient(tx, userId, clientId);
    if (client.userId !== userId) return 'account-changed';

    const pending = entries.filter((entry) => entry.seq > client.lastSeq);
    const versionsBefore = await lockLists(tx, userId, pending);

    // La réponse précédente s'est peut-être perdue : ses refus sont redonnés.
    const sent = new Set(entries.map((entry) => entry.seq));
    const refusals = client.refusals.filter((refusal) => sent.has(refusal.seq));
    const accepted: PushEntry[] = [];
    for (const entry of pending) {
      const table = tables.get(entry.table);
      const reason = table ? await table.apply(tx, userId, entry) : 'invalid';
      if (reason) {
        refusals.push({ seq: entry.seq, table: entry.table, rowId: entry.rowId, reason });
      } else {
        accepted.push(entry);
      }
    }

    // L'état des lignes refusées est lu après tout le lot.
    const refused: Refused[] = [];
    for (const refusal of refusals) refused.push(await withRow(tx, userId, refusal));

    const lastSeq = Math.max(client.lastSeq, ...sent);
    // Un envoi sans rien de nouveau est peut-être un ancien, arrivé en retard : l'écrire ferait
    // oublier les refus du dernier.
    if (pending.length > 0) {
      await tx
        .update(syncClients)
        .set({ lastSeq, refusals })
        .where(eq(syncClients.clientId, clientId));
    }

    const changes = await findChanges(tx, userId, accepted, versionsBefore);
    return { response: { lastSeq, refused }, changes };
  });
}
