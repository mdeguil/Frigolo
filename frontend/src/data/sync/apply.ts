/** Applique les réponses du serveur à la base locale. */
import type {
  ItemRow,
  ListRow,
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
  RefusalReason,
} from '@frigolo/shared';
import type { ListRecord, LocalDatabase, OutboxEntry, RefusedChange } from '../local-database';

type Refusal = PushResponse['refused'][number];

/** Les modifications en attente d'une ligne, dans l'ordre. */
type PendingOf = (table: OutboxEntry['table'], rowId: string) => OutboxEntry[];

/** Lue une seule fois par réponse : une liste peut avoir des centaines d'articles. */
function readOutbox(db: LocalDatabase): Promise<OutboxEntry[]> {
  return db.outbox.orderBy('seq').toArray();
}

async function removeFromOutbox(db: LocalDatabase, entries: OutboxEntry[]): Promise<void> {
  await db.outbox.bulkDelete(entries.map(({ seq }) => seq));
}

/** L'identifiant ne suffit pas à désigner une ligne : il faut aussi sa table. */
function keyOf(table: string, rowId: string): string {
  return `${table} ${rowId}`;
}

function groupByRow(entries: OutboxEntry[]): PendingOf {
  const groups = new Map<string, OutboxEntry[]>();
  for (const entry of entries) {
    const key = keyOf(entry.table, entry.rowId);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return (table, rowId) => groups.get(keyOf(table, rowId)) ?? [];
}

/** L'état du serveur, avec par-dessus les modifications encore en attente. */
function withPending<Row extends object>(state: Row, pending: OutboxEntry[]): Row {
  return Object.assign({ ...state }, ...pending.map(({ fields }) => fields));
}

async function putList(
  db: LocalDatabase,
  state: ListRow,
  version: number,
  pendingOf: PendingOf,
): Promise<void> {
  await db.lists.put(withPending({ ...state, version }, pendingOf('lists', state.id)));
}

/** Pose les articles rendus par le serveur. Ceux qu'il dit supprimés partent, avec ce qui les attendait. */
async function putItems(db: LocalDatabase, states: ItemRow[], pendingOf: PendingOf): Promise<void> {
  await db.items.bulkPut(states.map((state) => withPending(state, pendingOf('items', state.id))));
  const deleted = states.filter(({ deletedAt }) => deletedAt !== null).map(({ id }) => id);
  await removeItems(db, deleted, pendingOf);
}

async function removeItems(db: LocalDatabase, ids: string[], pendingOf: PendingOf): Promise<void> {
  await db.items.bulkDelete(ids);
  await removeFromOutbox(
    db,
    ids.flatMap((id) => pendingOf('items', id)),
  );
}

function readItemIds(db: LocalDatabase, listId: string): Promise<string[]> {
  return db.items.where('listId').equals(listId).primaryKeys();
}

export async function applyPushResponse(
  db: LocalDatabase,
  { clientId, entries }: PushRequest,
  { lastSeq, refused }: PushResponse,
): Promise<void> {
  await db.transaction('rw', db.lists, db.items, db.outbox, db.refused, async () => {
    const outbox = await readOutbox(db);
    const sent = new Set(entries.map(({ seq }) => seq));
    const received = new Map<number, OutboxEntry>();
    for (const entry of outbox) {
      // Le numéro ne suffit pas : depuis l'envoi, la base a pu renaître vide et le redonner.
      const isReceived = entry.clientId === clientId && entry.seq <= lastSeq && sent.has(entry.seq);
      if (isReceived) received.set(entry.seq, entry);
    }
    await db.outbox.bulkDelete([...received.keys()]);

    // Un refus dont l'entrée a déjà quitté la file a déjà été traité.
    const fresh = refused.filter(({ seq }) => received.has(seq));
    const refusedSeqs = new Set(fresh.map(({ seq }) => seq));
    const waiting = outbox.filter(({ seq }) => !received.has(seq));
    const unsaved = outbox.filter(({ seq }) => !received.has(seq) || refusedSeqs.has(seq));
    const pendingOf = groupByRow(waiting);

    // Un seul message par ligne : le premier refus. Celui d'une liste perdue vaut pour ses articles.
    const handled = new Set<string>();
    for (const refusal of fresh) {
      const listId = findLostList(refusal, received.get(refusal.seq));
      if (listId === undefined || handled.has(keyOf('lists', listId))) continue;
      handled.add(keyOf('lists', listId));
      const isRefused = fresh.some(({ table, rowId }) => table === 'lists' && rowId === listId);
      const changes = { outbox, unsaved, isRefused };
      const itemIds = await removeLostList(db, listId, refusal.reason, changes);
      for (const itemId of itemIds) handled.add(keyOf('items', itemId));
    }
    for (const refusal of fresh) {
      const key = keyOf(refusal.table, refusal.rowId);
      if (handled.has(key)) continue;
      handled.add(key);
      await restoreRow(db, refusal, pendingOf);
    }
  });
}

/** La liste que le serveur n'a pas, ou plus, d'après ce refus. `entry` : la modification refusée. */
function findLostList(refusal: Refusal, entry: OutboxEntry | undefined): string | undefined {
  if (refusal.table === 'lists') return refusal.row ? undefined : refusal.rowId;
  if (refusal.table !== 'items' || entry?.op !== 'create') return undefined;
  if (refusal.reason !== 'list-deleted' && refusal.reason !== 'not-found') return undefined;
  // Lue dans la modification : l'article n'est peut-être plus sur l'appareil.
  const { listId } = entry.fields;
  return typeof listId === 'string' ? listId : undefined;
}

/**
 * Retire une liste avec ses articles et tout ce qui les attendait, même prévu pour l'envoi suivant.
 * `outbox` : toute la file, lue avant la réponse. `unsaved` : ce que le serveur n'en a pas gardé, refusé ou
 * en attente. `isRefused` : la liste elle-même est refusée, et pas seulement ses articles. Rend les articles
 * retirés.
 */
async function removeLostList(
  db: LocalDatabase,
  listId: string,
  reason: RefusalReason,
  {
    outbox,
    unsaved,
    isRefused,
  }: { outbox: OutboxEntry[]; unsaved: OutboxEntry[]; isRefused: boolean },
): Promise<Set<string>> {
  const label = (await db.lists.get(listId))?.name ?? '';
  const items = await db.items.where('listId').equals(listId).toArray();
  const created = unsaved.filter(
    ({ table, op, fields }) => table === 'items' && op === 'create' && fields.listId === listId,
  );
  const itemIds = new Set([...items.map(({ id }) => id), ...created.map(({ rowId }) => rowId)]);
  const dropped = unsaved.filter(({ table, rowId }) =>
    table === 'items' ? itemIds.has(rowId) : rowId === listId,
  );

  // Cherché dans toute la file : la suppression a pu être acceptée par ce même envoi. La ligne ne suffit
  // pas, car la suppression peut venir du serveur.
  const isDeletedHere = outbox.some(
    ({ table, rowId, fields }) => table === 'lists' && rowId === listId && fields.deletedAt,
  );
  const loss = describeLoss({ reason, items, dropped, isDeletedHere, isRefused });
  if (loss) await db.refused.add({ label, reason, ...loss });

  await db.lists.delete(listId);
  await db.items.bulkDelete([...itemIds]);
  await removeFromOutbox(db, dropped);
  return itemIds;
}

/**
 * Ce que dit le seul message d'une liste perdue : le nom des articles perdus, s'il y en a. Rien si la personne
 * n'y perd rien. `dropped` : les modifications qui partent avec la liste.
 */
function describeLoss({
  reason,
  items,
  dropped,
  isDeletedHere,
  isRefused,
}: {
  reason: RefusalReason;
  items: ItemRow[];
  dropped: OutboxEntry[];
  isDeletedHere: boolean;
  isRefused: boolean;
}): Pick<RefusedChange, 'items'> | undefined {
  // La personne ne voulait plus de ces articles : seul le refus de la liste elle-même se dit.
  if (isDeletedHere) return isRefused && reason !== 'list-deleted' ? {} : undefined;

  const local = new Map(items.map((item) => [item.id, item]));
  // Seuls ceux-là sont perdus : les autres étaient sur le serveur.
  const created = dropped.filter(({ table, op }) => table === 'items' && op === 'create');
  const names = created
    .map(({ rowId, fields }) => local.get(rowId) ?? fields)
    .filter(({ deletedAt }) => !deletedAt)
    .map(({ name }) => String(name));
  if (names.length > 0) return { items: names };

  // Modifier ce qui est dans une liste supprimée est accepté sans effet : ce n'est pas une perte.
  if (reason === 'list-deleted') return undefined;
  // Ni ce qui a été créé puis supprimé ici.
  const createdIds = new Set(created.map(({ rowId }) => rowId));
  const isLoss = dropped.some(({ table, rowId }) => table === 'lists' || !createdIds.has(rowId));
  return isLoss ? {} : undefined;
}

/** Remet l'état du serveur à la place d'une modification refusée, et le dit. */
async function restoreRow(
  db: LocalDatabase,
  refusal: Refusal,
  pendingOf: PendingOf,
): Promise<void> {
  const { rowId, reason } = refusal;
  // Un article a tous les champs d'une liste, et le compilateur ne les distingue pas : trier sur `table`.
  if (refusal.table === 'lists' && refusal.row) {
    await db.refused.add({ label: refusal.row.name, reason });
    // La version ne bouge pas : sinon, un changement pas encore reçu serait sauté.
    const version = (await db.lists.get(rowId))?.version ?? 0;
    await putList(db, refusal.row, version, pendingOf);
  } else if (refusal.table === 'items') {
    const label = refusal.row?.name ?? (await db.items.get(rowId))?.name ?? '';
    await db.refused.add({ label, reason });
    if (refusal.row) await putItems(db, [refusal.row], pendingOf);
    else await removeItems(db, [rowId], pendingOf);
  }
}

export async function applyPullResponse(
  db: LocalDatabase,
  request: PullRequest,
  response: PullResponse,
): Promise<void> {
  await db.transaction('rw', db.lists, db.items, db.outbox, db.device, async () => {
    const pendingOf = groupByRow(await readOutbox(db));
    // Réponse en retard : la liste a changé sur l'appareil depuis la demande.
    const isStale = (id: string, local: ListRecord | undefined) =>
      (local?.version ?? 0) !== (request.lists[id] ?? 0);

    for (const received of response.lists) {
      const { version, list } = received;
      if (isStale(list.id, await db.lists.get(list.id))) continue;
      const { isUpToDate } = await receiveItems(db, received, pendingOf);
      // Version 0 : au prochain cycle, le serveur rend la liste entière.
      await putList(db, list, isUpToDate ? version : 0, pendingOf);
    }
    for (const id of response.removed) {
      if (isStale(id, await db.lists.get(id))) continue;
      const itemIds = await readItemIds(db, id);
      const isWaiting =
        pendingOf('lists', id).length > 0 ||
        itemIds.some((itemId) => pendingOf('items', itemId).length > 0);
      // Avec des modifications en attente, c'est l'envoi qui dira le refus.
      if (isWaiting) continue;
      await db.lists.delete(id);
      await db.items.bulkDelete(itemIds);
    }
    await db.device.update('device', { pulledAt: new Date().toISOString() });
  });
}

/**
 * Pose les articles d'une liste reçue. `isUpToDate` : faux si l'appareil garde un article que le serveur a
 * peut-être déjà supprimé, et dont il ne reparlerait plus.
 */
async function receiveItems(
  db: LocalDatabase,
  { list, complete, items }: PullResponse['lists'][number],
  pendingOf: PendingOf,
): Promise<{ isUpToDate: boolean }> {
  const isCreating = (id: string) => pendingOf('items', id).some(({ op }) => op === 'create');

  if (list.deletedAt !== null) {
    // Un article que le serveur n'a pas encore reste : c'est l'envoi qui dira qu'il est perdu.
    const known = (await readItemIds(db, list.id)).filter((id) => !isCreating(id));
    await removeItems(db, known, pendingOf);
    return { isUpToDate: true };
  }

  await putItems(db, items, pendingOf);
  if (!complete) return { isUpToDate: true };
  const receivedIds = new Set(items.map(({ id }) => id));
  const absent = (await readItemIds(db, list.id)).filter((id) => !receivedIds.has(id));
  const isWaiting = (id: string) => pendingOf('items', id).length > 0;
  await db.items.bulkDelete(absent.filter((id) => !isWaiting(id)));
  return { isUpToDate: !absent.some((id) => isWaiting(id) && !isCreating(id)) };
}
