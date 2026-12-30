import { recordChange } from '@/data/record-change';

/** Rend l'identifiant de l'article, pour le montrer une fois relu. */
export async function addItem(
  listId: string,
  fields: { name: string; quantity: string },
): Promise<string> {
  const id = crypto.randomUUID();
  await recordChange({
    table: 'items',
    rowId: id,
    op: 'create',
    fields: { listId, ...fields, createdAt: new Date().toISOString() },
  });
  return id;
}

export function setInCart(id: string, inCart: boolean): Promise<void> {
  return recordChange({ table: 'items', rowId: id, op: 'update', fields: { inCart } });
}
