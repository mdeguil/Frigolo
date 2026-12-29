/** La seule écriture de l'app : la ligne et la file changent ensemble, ou pas du tout. */
import {
  type ListCreate,
  type ListUpdate,
  listCreateSchema,
  listUpdateSchema,
  pushEntrySchema,
} from '@frigolo/shared';
import { getLocalDatabase, writeToOutbox } from './local-database';

export type Change = { table: 'lists'; rowId: string } & (
  | { op: 'create'; fields: ListCreate }
  | { op: 'update'; fields: ListUpdate }
);

export async function recordChange(change: Change): Promise<void> {
  const { table, op } = change;
  // Ce que le serveur refuserait toujours n'entre pas dans la file.
  const rowId = pushEntrySchema.shape.rowId.parse(change.rowId);
  const db = getLocalDatabase();

  await writeToOutbox(db, () =>
    db.transaction('rw', db.lists, db.outbox, async () => {
      if (change.op === 'create') {
        const fields = listCreateSchema.parse(change.fields);
        await db.lists.add({ id: rowId, ...fields, deletedAt: null, version: 0 });
        await db.outbox.add({ clientId: db.clientId, table, rowId, op, fields });
        return;
      }
      const fields = listUpdateSchema.parse(change.fields);
      const list = await db.lists.get(rowId);
      if (!list || list.deletedAt !== null) return;
      await db.lists.put({ ...list, ...fields });
      await db.outbox.add({ clientId: db.clientId, table, rowId, op, fields });
    }),
  );
}
