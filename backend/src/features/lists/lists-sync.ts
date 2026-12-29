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

/** La liste est à ce compte. Toute lecture et toute modification passent par ce filtre. */
function isMember(userId: string) {
  return and(eq(listMembers.listId, lists.id), eq(listMembers.userId, userId));
}

async function findList(tx: Transaction, userId: string, listId: string) {
  const [found] = await tx
    .select({
      id: lists.id,
      name: lists.name,
      createdAt: lists.createdAt,
      deletedAt: lists.deletedAt,
    })
    .from(lists)
    .innerJoin(listMembers, isMember(userId))
    .where(eq(lists.id, listId));
  return found;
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
    if (!found) return null;
    return {
      ...found,
      createdAt: found.createdAt.toISOString(),
      deletedAt: found.deletedAt?.toISOString() ?? null,
    };
  },
};
