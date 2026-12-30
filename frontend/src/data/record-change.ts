/** La seule écriture de l'app : la ligne et la file changent ensemble, ou pas du tout. */
import {
  type ItemCreate,
  type ItemUpdate,
  itemCreateSchema,
  itemUpdateSchema,
  type ListCreate,
  type ListUpdate,
  listCreateSchema,
  listUpdateSchema,
  pushEntrySchema,
} from '@frigolo/shared';
import { getLocalDatabase, type LocalDatabase, writeToOutbox } from './local-database';

type Write<Create, Update> = { op: 'create'; fields: Create } | { op: 'update'; fields: Update };
type ListWrite = Write<ListCreate, ListUpdate>;
type ItemWrite = Write<ItemCreate, ItemUpdate>;

export type Change = { rowId: string } & (
  | ({ table: 'lists' } & ListWrite)
  | ({ table: 'items' } & ItemWrite)
);

export function recordChange(change: Change): Promise<void> {
  return recordChanges([change]);
}

/** Toutes, ou aucune. */
export async function recordChanges(changes: Change[]): Promise<void> {
  if (changes.length === 0) return;
  const db = getLocalDatabase();

  await writeToOutbox(db, () =>
    db.transaction('rw', db.lists, db.items, db.outbox, async () => {
      for (const change of changes) await write(db, change);
    }),
  );
}

async function write(db: LocalDatabase, change: Change): Promise<void> {
  const { table, op } = change;
  // Ce que le serveur refuserait toujours n'entre pas dans la file.
  const rowId = pushEntrySchema.shape.rowId.parse(change.rowId);
  const fields =
    change.table === 'lists'
      ? await writeList(db, rowId, change)
      : await writeItem(db, rowId, change);
  if (fields) await db.outbox.add({ clientId: db.clientId, table, rowId, op, fields });
}

/** Rend les champs à envoyer, ou rien si la modification est sans effet. */
async function writeList(db: LocalDatabase, id: string, { op, fields }: ListWrite) {
  if (op === 'create') {
    const created = listCreateSchema.parse(fields);
    await db.lists.add({ id, ...created, deletedAt: null, version: 0 });
    return created;
  }
  const changed = listUpdateSchema.parse(fields);
  const list = await findList(db, id);
  if (!list) return undefined;
  await db.lists.put({ ...list, ...changed });
  return changed;
}

/** Comme `writeList`. Échoue si la liste où créer l'article n'est plus là : il serait perdu sans bruit. */
async function writeItem(db: LocalDatabase, id: string, { op, fields }: ItemWrite) {
  if (op === 'create') {
    const created = itemCreateSchema.parse(fields);
    if (!(await findList(db, created.listId))) throw new Error("Cette liste n'existe plus.");
    await db.items.add({ id, ...created, inCart: false, deletedAt: null });
    return created;
  }
  const changed = itemUpdateSchema.parse(fields);
  const item = await db.items.get(id);
  if (!item || item.deletedAt !== null || !(await findList(db, item.listId))) return undefined;
  await db.items.put({ ...item, ...changed });
  return changed;
}

/** La liste, si elle est sur l'appareil et n'est pas supprimée. */
async function findList(db: LocalDatabase, id: string) {
  const list = await db.lists.get(id);
  return list?.deletedAt === null ? list : undefined;
}
