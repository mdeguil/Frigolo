import {
  type ListRow,
  listCreateSchema,
  listUpdateSchema,
  type PushEntry,
  type RefusalReason,
} from '@frigolo/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../../db/client.ts';
import type { SyncedTable } from '../../db/synced-table.ts';
import { listMembers, lists } from './schema.ts';

/**
 * La liste est à ce compte. Toute lecture et toute modification passent par ce filtre, qui suppose
 * `lists` déjà présente dans la requête.
 */
export function isMember(userId: string) {
  return and(eq(listMembers.listId, lists.id), eq(listMembers.userId, userId));
}

/** La ligne telle que les messages de synchro la portent. */
function toRow(list: { id: string; name: string; createdAt: Date; deletedAt: Date | null }) {
  return {
    id: list.id,
    name: list.name,
    createdAt: list.createdAt.toISOString(),
    deletedAt: list.deletedAt?.toISOString() ?? null,
  };
}

const rowColumns = {
  id: lists.id,
  name: lists.name,
  createdAt: lists.createdAt,
  deletedAt: lists.deletedAt,
};

/** Toutes les listes du compte, supprimées comprises, avec leur version. */
export async function readMemberLists(tx: Transaction, userId: string) {
  const found = await tx
    .select({ ...rowColumns, version: lists.version })
    .from(lists)
    .innerJoin(listMembers, isMember(userId));
  return found.map((list) => ({ version: list.version, list: toRow(list) }));
}

async function findList(tx: Transaction, userId: string, listId: string) {
  const [found] = await tx
    .select(rowColumns)
    .from(lists)
    .innerJoin(listMembers, isMember(userId))
    .where(eq(lists.id, listId));
  return found;
}

/**
 * Verrouille une liste du compte avant d'y changer un article : deux changements ne prennent pas le
 * même numéro de version.
 */
export async function lockMemberList(tx: Transaction, userId: string, listId: string) {
  const [found] = await tx
    .select({ version: lists.version, deletedAt: lists.deletedAt })
    .from(lists)
    .innerJoin(listMembers, isMember(userId))
    .where(eq(lists.id, listId))
    .for('update', { of: lists });
  return found;
}

/** Compte dans la liste un changement de son contenu. Elle doit être verrouillée. */
export async function setListVersion(tx: Transaction, listId: string, version: number) {
  await tx.update(lists).set({ version }).where(eq(lists.id, listId));
}

async function createList(
  tx: Transaction,
  userId: string,
  { rowId, fields }: PushEntry,
): Promise<RefusalReason | undefined> {
  const parsed = listCreateSchema.safeParse(fields);
  if (!parsed.success) return 'invalid';
  const { name, createdAt } = parsed.data;

  const inserted = await tx
    .insert(lists)
    .values({
      id: rowId,
      ownerId: userId,
      name,
      createdAt: new Date(createdAt),
      version: 1,
      rowVersion: 1,
    })
    .onConflictDoNothing()
    .returning({ id: lists.id });
  if (inserted.length === 0) return 'already-exists';

  await tx.insert(listMembers).values({ listId: rowId, userId });
  return undefined;
}

async function updateList(
  tx: Transaction,
  userId: string,
  { rowId, fields }: PushEntry,
): Promise<RefusalReason | undefined> {
  const parsed = listUpdateSchema.safeParse(fields);
  if (!parsed.success) return 'invalid';
  if (!(await findList(tx, userId, rowId))) return 'not-found';
  const { name, deletedAt } = parsed.data;

  const nextVersion = sql`${lists.version} + 1`;
  await tx
    .update(lists)
    .set({
      ...(name !== undefined && { name }),
      ...(deletedAt !== undefined && { deletedAt: new Date(deletedAt) }),
      version: nextVersion,
      rowVersion: nextVersion,
    })
    // Une liste supprimée ne change plus : l'entrée est acceptée, sans effet.
    .where(and(eq(lists.id, rowId), isNull(lists.deletedAt)));
  return undefined;
}

export const listsSync: SyncedTable<ListRow> = {
  async listIds(tx, userId, entries) {
    const touched = entries.filter((entry) => entry.table === 'lists').map((entry) => entry.rowId);
    const found = await tx
      .select({ id: lists.id })
      .from(lists)
      .innerJoin(listMembers, isMember(userId))
      .where(inArray(lists.id, touched));
    return found.map((list) => list.id);
  },

  apply(tx, userId, entry) {
    return entry.op === 'create' ? createList(tx, userId, entry) : updateList(tx, userId, entry);
  },

  async read(tx, userId, rowId) {
    const found = await findList(tx, userId, rowId);
    return found ? toRow(found) : null;
  },
};
