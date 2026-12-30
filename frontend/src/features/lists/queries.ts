import { getLocalDatabase } from '@/data/local-database';

export interface ListItem {
  id: string;
  name: string;
  /** Une modification de cette liste attend encore d'être envoyée. */
  pending: boolean;
}

/** `received` : l'appareil a déjà reçu les listes du serveur au moins une fois. */
export function getLists(): Promise<{ lists: ListItem[]; received: boolean }> {
  const db = getLocalDatabase();

  return db.transaction('r', db.lists, db.outbox, db.device, async () => {
    const records = await db.lists.toArray();
    const changes = await db.outbox.toArray();
    // Celles de ses articles n'en font pas partie.
    const pending = new Set(
      changes.filter(({ table }) => table === 'lists').map(({ rowId }) => rowId),
    );
    const device = await db.device.get('device');

    const lists = records
      .filter(({ deletedAt }) => deletedAt === null)
      // L'identifiant départage deux listes de même date, pour un ordre stable.
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map(({ id, name }) => ({ id, name, pending: pending.has(id) }));

    return { lists, received: Boolean(device?.pulledAt) };
  });
}

/** `list` vaut `null` si elle est supprimée ou inconnue de l'appareil. */
export async function getList(id: string): Promise<{ list: ListItem | null; received: boolean }> {
  const { lists, received } = await getLists();
  return { list: lists.find((list) => list.id === id) ?? null, received };
}
