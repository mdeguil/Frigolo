import { getLocalDatabase } from '@/data/local-database';

export interface Item {
  id: string;
  name: string;
  /** Vide sans quantité. */
  quantity: string;
  inCart: boolean;
  /** Une modification de cet article attend encore d'être envoyée. */
  pending: boolean;
}

/** Les articles non supprimés d'une liste, dans l'ordre où ils ont été ajoutés. */
export function getItems(listId: string): Promise<Item[]> {
  const db = getLocalDatabase();

  return db.transaction('r', db.items, db.outbox, async () => {
    const records = await db.items.where('listId').equals(listId).toArray();
    const changes = await db.outbox.toArray();
    const pending = new Set(
      changes.filter(({ table }) => table === 'items').map(({ rowId }) => rowId),
    );

    return (
      records
        .filter(({ deletedAt }) => deletedAt === null)
        // L'identifiant départage deux articles de même date, pour un ordre stable.
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map(({ id, name, quantity, inCart }) => ({
          id,
          name,
          quantity,
          inCart,
          pending: pending.has(id),
        }))
    );
  });
}
