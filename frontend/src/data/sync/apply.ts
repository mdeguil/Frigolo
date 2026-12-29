/** Applique les réponses du serveur à la base locale. */
import type {
  ListRow,
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
} from '@frigolo/shared';
import type { ListRecord, LocalDatabase } from '../local-database';

function pendingEntries(db: LocalDatabase, rowId: string) {
  return db.outbox.where('[table+rowId]').equals(['lists', rowId]);
}

/** Pose l'état du serveur, puis remet par-dessus les modifications encore en attente. */
async function putServerState(db: LocalDatabase, state: ListRow, version: number): Promise<void> {
  const pending = await pendingEntries(db, state.id).toArray();
  const record: ListRecord = { ...state, version };
  for (const { fields } of pending) Object.assign(record, fields);
  await db.lists.put(record);
}

export async function applyPushResponse(
  db: LocalDatabase,
  { clientId, entries }: PushRequest,
  { lastSeq, refused }: PushResponse,
): Promise<void> {
  await db.transaction('rw', db.lists, db.outbox, db.refused, async () => {
    // Le numéro ne suffit pas : depuis l'envoi, la base a pu renaître vide et le redonner.
    const received = await db.outbox
      .where('seq')
      .anyOf(entries.map(({ seq }) => seq))
      .filter((entry) => entry.clientId === clientId && entry.seq <= lastSeq)
      .primaryKeys();
    // Un refus dont l'entrée a déjà quitté la file a déjà été traité.
    const fresh = refused.filter(({ seq }) => received.includes(seq));
    await db.outbox.bulkDelete(received);

    // Un seul message par liste : le premier refus.
    const handled = new Set<string>();
    for (const { rowId, reason, row } of fresh) {
      if (handled.has(rowId)) continue;
      handled.add(rowId);

      const local = await db.lists.get(rowId);
      await db.refused.add({ label: row?.name ?? local?.name ?? '', reason });
      if (row) {
        // La version ne bouge pas : sinon, un changement pas encore reçu serait sauté.
        await putServerState(db, row, local?.version ?? 0);
      } else {
        await db.lists.delete(rowId);
        await pendingEntries(db, rowId).delete();
      }
    }
  });
}

export async function applyPullResponse(
  db: LocalDatabase,
  request: PullRequest,
  response: PullResponse,
): Promise<void> {
  await db.transaction('rw', db.lists, db.outbox, db.device, async () => {
    // Réponse en retard : la liste a changé sur l'appareil depuis la demande.
    const isStale = (id: string, local: ListRecord | undefined) =>
      (local?.version ?? 0) !== (request.lists[id] ?? 0);

    for (const { version, list } of response.lists) {
      if (isStale(list.id, await db.lists.get(list.id))) continue;
      await putServerState(db, list, version);
    }
    for (const id of response.removed) {
      if (isStale(id, await db.lists.get(id))) continue;
      // Avec des modifications en attente, c'est l'envoi qui dira le refus.
      if ((await pendingEntries(db, id).count()) === 0) await db.lists.delete(id);
    }
    await db.device.update('device', { pulledAt: new Date().toISOString() });
  });
}
