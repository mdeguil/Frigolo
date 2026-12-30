import {
  type ItemRow,
  itemCreateSchema,
  itemUpdateSchema,
  type PushEntry,
  type RefusalReason,
} from '@frigolo/shared';
import { and, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import type { Transaction } from '../../db/client.ts';
import type { SyncedTable } from '../../db/synced-table.ts';
import { isMember, listMembers, lists, lockMemberList, setListVersion } from '../lists/index.ts';
import { items } from './schema.ts';

/** La ligne telle que les messages de synchro la portent. */
function toRow(item: typeof items.$inferSelect): ItemRow {
  return {
    id: item.id,
    listId: item.listId,
    name: item.name,
    quantity: item.quantity,
    inCart: item.inCart,
    createdAt: item.createdAt.toISOString(),
    deletedAt: item.deletedAt?.toISOString() ?? null,
  };
}

/** L'article, s'il est dans une liste du compte. */
async function findItem(tx: Transaction, userId: string, itemId: string) {
  const [found] = await tx
    .select({ item: items, listDeletedAt: lists.deletedAt })
    .from(items)
    .innerJoin(lists, eq(lists.id, items.listId))
    .innerJoin(listMembers, isMember(userId))
    .where(eq(items.id, itemId));
  return found;
}

async function createItem(
  tx: Transaction,
  userId: string,
  { rowId, fields }: PushEntry,
): Promise<RefusalReason | undefined> {
  const parsed = itemCreateSchema.safeParse(fields);
  if (!parsed.success) return 'invalid';
  const { listId, name, quantity, createdAt } = parsed.data;
  const list = await lockMemberList(tx, userId, listId);
  if (!list) return 'not-found';
  if (list.deletedAt) return 'list-deleted';

  const version = list.version + 1;
  const inserted = await tx
    .insert(items)
    .values({
      id: rowId,
      listId,
      name,
      quantity,
      createdAt: new Date(createdAt),
      rowVersion: version,
    })
    .onConflictDoNothing()
    .returning({ id: items.id });
  if (inserted.length === 0) return 'already-exists';

  await setListVersion(tx, listId, version);
  return undefined;
}

async function updateItem(
  tx: Transaction,
  userId: string,
  { rowId, fields }: PushEntry,
): Promise<RefusalReason | undefined> {
  const parsed = itemUpdateSchema.safeParse(fields);
  if (!parsed.success) return 'invalid';
  const found = await findItem(tx, userId, rowId);
  if (!found) return 'not-found';
  const { listId } = found.item;
  const list = await lockMemberList(tx, userId, listId);
  if (!list) return 'not-found';
  // Une liste ou un article supprimé ne change plus : l'entrée est acceptée, sans effet.
  if (list.deletedAt) return undefined;

  const { name, quantity, inCart, deletedAt } = parsed.data;
  const version = list.version + 1;
  const updated = await tx
    .update(items)
    .set({
      ...(name !== undefined && { name }),
      ...(quantity !== undefined && { quantity }),
      ...(inCart !== undefined && { inCart }),
      ...(deletedAt !== undefined && { deletedAt: new Date(deletedAt) }),
      rowVersion: version,
    })
    // Vérifié à l'écriture : l'article a pu être supprimé pendant l'attente du verrou.
    .where(and(eq(items.id, rowId), isNull(items.deletedAt)))
    .returning({ id: items.id });
  if (updated.length > 0) await setListVersion(tx, listId, version);
  return undefined;
}

/**
 * `since: null` : tous les articles non supprimés. Sinon ceux changés depuis, supprimés compris.
 * Aucun contrôle des droits ici : les listes demandées doivent déjà être celles du compte.
 */
export async function readItems(
  tx: Transaction,
  wanted: { listId: string; since: number | null }[],
): Promise<Map<string, ItemRow[]>> {
  const byList = new Map<string, ItemRow[]>();
  // Sans condition, la requête rendrait les articles de tous les comptes.
  if (wanted.length === 0) return byList;

  const found = await tx
    .select()
    .from(items)
    .where(
      or(
        ...wanted.map(({ listId, since }) =>
          and(
            eq(items.listId, listId),
            since === null ? isNull(items.deletedAt) : gt(items.rowVersion, since),
          ),
        ),
      ),
    );
  for (const item of found) {
    const rows = byList.get(item.listId) ?? [];
    rows.push(toRow(item));
    byList.set(item.listId, rows);
  }
  return byList;
}

export const itemsSync: SyncedTable<ItemRow> = {
  async listIds(tx, userId, entries) {
    const own = entries.filter((entry) => entry.table === 'items');
    // Une création nomme sa liste ; une modification touche celle de l'article enregistré.
    const named = own
      .filter((entry) => entry.op === 'create')
      .map((entry) => itemCreateSchema.shape.listId.safeParse(entry.fields.listId))
      .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
    const changed = own.filter((entry) => entry.op === 'update').map((entry) => entry.rowId);
    const stored = tx.select({ id: items.listId }).from(items).where(inArray(items.id, changed));
    const found = await tx
      .select({ id: lists.id })
      .from(lists)
      .innerJoin(listMembers, isMember(userId))
      .where(or(inArray(lists.id, named), inArray(lists.id, stored)));
    return found.map((list) => list.id);
  },

  apply(tx, userId, entry) {
    return entry.op === 'create' ? createItem(tx, userId, entry) : updateItem(tx, userId, entry);
  },

  async read(tx, userId, rowId) {
    const found = await findItem(tx, userId, rowId);
    // Rien d'une liste supprimée : l'app ne doit pas y reposer un article.
    return found && !found.listDeletedAt ? toRow(found.item) : null;
  },
};
