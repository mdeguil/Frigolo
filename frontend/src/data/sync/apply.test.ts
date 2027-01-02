import 'fake-indexeddb/auto';
import {
  type ItemRow,
  type ItemUpdate,
  type ListRow,
  type PullRequest,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  SYNC_PROTOCOL,
} from '@frigolo/shared';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeLocalDatabase, type LocalDatabase, openLocalDatabase } from '../local-database';
import { recordChange } from '../record-change';
import { applyPullResponse, applyPushResponse } from './apply';

const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const milkId = '00000000-0000-4000-8000-00000000000a';
const flourId = '00000000-0000-4000-8000-00000000000b';
const eggsId = '00000000-0000-4000-8000-00000000000c';
const createdAt = '2026-12-29T10:00:00.000Z';
const deletedAt = '2026-12-29T11:00:00.000Z';
let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  vi.restoreAllMocks();
  closeLocalDatabase();
  await Dexie.delete('frigolo-ana');
});

function create(rowId = id, name = 'Courses') {
  return recordChange({ table: 'lists', rowId, op: 'create', fields: { name, createdAt } });
}

function update(fields: { name?: string; deletedAt?: string }) {
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields });
}

/** L'envoi de tout ce qui attend dans la file. */
async function send(): Promise<PushRequest> {
  const entries = await db.outbox.toArray();
  return { protocol: SYNC_PROTOCOL, accountId: otherId, clientId: db.clientId, entries };
}

/** « Courses » connue du serveur, sans rien en attente. */
async function synced(version = 1) {
  await db.lists.add({ id, name: 'Courses', createdAt, deletedAt: null, version });
}

function row(name: string): ListRow {
  return { id, name, createdAt, deletedAt: null };
}

function refusal(
  seq: number,
  reason: PushResponse['refused'][number]['reason'],
  state: ListRow | null,
): PushResponse['refused'][number] {
  return { seq, table: 'lists', rowId: id, reason, row: state };
}

const request: PullRequest = { protocol: SYNC_PROTOCOL, accountId: otherId, lists: { [id]: 1 } };

function pulled({ version, name }: { version: number; name: string }): PullResponse {
  return { lists: [{ version, complete: false, list: row(name), items: [] }], removed: [] };
}

const removed: PullResponse = { lists: [], removed: [id] };

test('les entrées jusqu’à lastSeq quittent la file, les suivantes restent', async () => {
  await create();
  await update({ name: 'Marché' });
  await update({ name: 'Primeur' });

  await applyPushResponse(db, await send(), { lastSeq: 2, refused: [] });

  expect(await db.outbox.toArray()).toMatchObject([{ seq: 3 }]);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur', version: 0 });
});

test('un refus remet l’état du serveur et laisse un seul message', async () => {
  await create();
  await update({ name: 'Courses' });
  await update({ deletedAt });

  await applyPushResponse(db, await send(), {
    lastSeq: 2,
    refused: [refusal(1, 'invalid', null), refusal(2, 'not-found', null)],
  });

  expect(await db.lists.get(id)).toBeUndefined();
  expect(await db.outbox.count()).toBe(0);
  expect(await db.refused.toArray()).toMatchObject([{ label: 'Courses', reason: 'invalid' }]);
});

test('un refus ne touche ni la version ni la modification encore en attente', async () => {
  await synced(3);
  await update({ name: 'Marché' });
  await update({ deletedAt });

  await applyPushResponse(db, await send(), {
    lastSeq: 1,
    refused: [refusal(1, 'invalid', row('Épicerie'))],
  });

  expect(await db.lists.get(id)).toEqual({
    id,
    name: 'Épicerie',
    createdAt,
    deletedAt,
    version: 3,
  });
  expect(await db.outbox.toArray()).toMatchObject([{ seq: 2 }]);
  expect(await db.refused.toArray()).toMatchObject([{ label: 'Épicerie', reason: 'invalid' }]);
});

test('la même réponse appliquée deux fois ne laisse qu’un message', async () => {
  await synced();
  await update({ name: 'Marché' });
  const sent = await send();
  const response = { lastSeq: 1, refused: [refusal(1, 'invalid', row('Courses'))] };

  await applyPushResponse(db, sent, response);
  await update({ name: 'Primeur' });
  await applyPushResponse(db, sent, response);

  expect(await db.refused.count()).toBe(1);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur' });
});

test('ce qui ne faisait pas partie de l’envoi n’est pas touché', async () => {
  await create();
  await create(otherId, 'Bricolage');
  const both = await send();
  const response = { lastSeq: 2, refused: [refusal(1, 'invalid', null)] };

  // Les mêmes numéros, redonnés par une autre ouverture de la base.
  await applyPushResponse(db, { ...both, clientId: crypto.randomUUID() }, response);
  expect(await db.outbox.count()).toBe(2);

  // Une entrée ajoutée depuis l'envoi.
  await applyPushResponse(db, { ...both, entries: both.entries.slice(1) }, response);
  expect(await db.outbox.toArray()).toMatchObject([{ seq: 1 }]);

  expect(await db.refused.count()).toBe(0);
  expect(await db.lists.count()).toBe(2);
});

test('recevoir ajoute les listes et note l’heure', async () => {
  await applyPullResponse(db, { ...request, lists: {} }, pulled({ version: 4, name: 'Courses' }));

  expect(await db.lists.toArray()).toEqual([{ ...row('Courses'), version: 4 }]);
  expect((await db.device.get('device'))?.pulledAt).toEqual(expect.any(String));
});

test('recevoir garde les modifications en attente', async () => {
  await synced();
  await update({ name: 'Marché' });

  await applyPullResponse(db, request, pulled({ version: 2, name: 'Supermarché' }));

  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché', version: 2 });
  expect(await db.outbox.count()).toBe(1);
});

test('une réponse en retard est ignorée pour la liste qui a changé depuis', async () => {
  await synced(3);
  await create(otherId, 'Bricolage');

  await applyPullResponse(db, request, {
    lists: [
      { version: 2, complete: false, list: row('Vieux nom'), items: [] },
      {
        version: 1,
        complete: true,
        list: { id: otherId, name: 'Jardin', createdAt, deletedAt: null },
        items: [],
      },
    ],
    removed: [],
  });

  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses', version: 3 });
  expect(await db.lists.get(otherId)).toMatchObject({ version: 1 });
});

test('une liste retirée est effacée', async () => {
  await synced();

  await applyPullResponse(db, request, removed);

  expect(await db.lists.count()).toBe(0);
});

test('une liste retirée avec des modifications en attente reste : l’envoi dira le refus', async () => {
  await synced();
  await update({ name: 'Marché' });

  await applyPullResponse(db, request, removed);

  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché' });
});

test('un retrait en retard est ignoré si la liste a changé depuis', async () => {
  await synced(3);

  await applyPullResponse(db, request, removed);

  expect(await db.lists.count()).toBe(1);
});

/** « Lait », dans « Courses », tel que le serveur le rend. */
function item(changes: Partial<ItemRow> = {}): ItemRow {
  return {
    id: milkId,
    listId: id,
    name: 'Lait',
    quantity: '',
    inCart: false,
    createdAt,
    deletedAt: null,
    ...changes,
  };
}

function createItem(rowId = milkId, name = 'Lait', listId = id) {
  const fields = { listId, name, quantity: '', createdAt };
  return recordChange({ table: 'items', rowId, op: 'create', fields });
}

function updateItem(fields: ItemUpdate, rowId = milkId) {
  return recordChange({ table: 'items', rowId, op: 'update', fields });
}

function itemRefusal(
  seq: number,
  reason: PushResponse['refused'][number]['reason'],
  { rowId = milkId, state = null }: { rowId?: string; state?: ItemRow | null } = {},
): PushResponse['refused'][number] {
  return { seq, table: 'items', rowId, reason, row: state };
}

function pulledItems(
  items: ItemRow[],
  { complete = false, list = row('Courses'), version = 2 } = {},
): PullResponse {
  return { lists: [{ version, complete, list, items }], removed: [] };
}

const waitingRows = async () => (await db.outbox.toArray()).map(({ rowId }) => rowId);
const itemIds = () => db.items.toCollection().primaryKeys();

/** Combien de demandes de lecture `act` fait à la file. */
async function countOutboxReads(act: () => Promise<void>): Promise<number> {
  const methods = ['get', 'getAll', 'getAllKeys', 'getKey', 'count'] as const;
  const cursors = ['openCursor', 'openKeyCursor'] as const;
  const spies = [IDBObjectStore.prototype, IDBIndex.prototype].flatMap((store) =>
    [...methods, ...cursors].map((method) => vi.spyOn(store, method)),
  );
  await act();
  const stores = spies
    .flatMap(({ mock }) => mock.contexts)
    .map((context) => (context instanceof IDBIndex ? context.objectStore : context));
  return stores.filter((store) => (store as IDBObjectStore).name === 'outbox').length;
}

describe('un article refusé', () => {
  beforeEach(() => synced());

  test('disparaît avec ce qui l’attendait, et laisse un message à son nom', async () => {
    await createItem();
    await updateItem({ inCart: true });
    await updateItem({ quantity: '2' });

    await applyPushResponse(db, await send(), {
      lastSeq: 2,
      refused: [itemRefusal(1, 'invalid'), itemRefusal(2, 'not-found')],
    });

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.refused.toArray()).toEqual([{ id: 1, label: 'Lait', reason: 'invalid' }]);
    expect(await db.lists.count()).toBe(1);
  });

  test('retrouve l’état du serveur, sous ses modifications encore en attente', async () => {
    await db.items.add(item());
    await updateItem({ name: 'Lait entier' });
    await updateItem({ inCart: true });

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [itemRefusal(1, 'invalid', { state: item({ quantity: '1 L' }) })],
    });

    expect(await db.items.toArray()).toEqual([item({ quantity: '1 L', inCart: true })]);
    expect(await db.outbox.toArray()).toMatchObject([{ seq: 2 }]);
    expect(await db.refused.toArray()).toEqual([{ id: 1, label: 'Lait', reason: 'invalid' }]);
  });

  test('supprimé sur le serveur, disparaît avec ce qui l’attendait', async () => {
    await db.items.add(item());
    await updateItem({ name: 'Lait entier' });
    await updateItem({ inCart: true });

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [itemRefusal(1, 'invalid', { state: item({ deletedAt }) })],
    });

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.refused.toArray()).toMatchObject([{ label: 'Lait' }]);
  });

  test('ne touche pas les autres articles', async () => {
    await db.items.add(item());
    await createItem(flourId, 'Farine');
    await updateItem({ inCart: true });
    await createItem(eggsId, 'Œufs');

    await applyPushResponse(db, await send(), {
      lastSeq: 3,
      refused: [itemRefusal(2, 'not-found'), itemRefusal(3, 'invalid', { rowId: eggsId })],
    });

    expect(await itemIds()).toEqual([flourId]);
    expect(await db.lists.count()).toBe(1);
    expect(await db.refused.toArray()).toEqual([
      { id: 1, label: 'Lait', reason: 'not-found' },
      { id: 2, label: 'Œufs', reason: 'invalid' },
    ]);
  });
});

describe('une liste et un article de même identifiant', () => {
  // L'article est dans une autre liste : perdre « Courses » ne l'emporte pas.
  const twin = item({ id, listId: otherId });

  beforeEach(async () => {
    await synced();
    await db.lists.add({ id: otherId, name: 'Bricolage', createdAt, deletedAt: null, version: 1 });
    await db.items.add(twin);
  });

  test.each([
    { answer: 'sans ligne', state: null, left: [], label: 'Lait entier' },
    { answer: 'avec sa ligne', state: twin, left: [twin], label: 'Lait' },
  ])('un refus de l’article, $answer, ne touche pas la liste', async ({ state, left, label }) => {
    await updateItem({ name: 'Lait entier' }, id);
    await update({ name: 'Marché' });

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [itemRefusal(1, 'not-found', { rowId: id, state })],
    });

    expect(await db.items.toArray()).toEqual(left);
    expect(await db.lists.get(id)).toEqual({ ...row('Marché'), version: 1 });
    expect(await db.outbox.toArray()).toMatchObject([{ table: 'lists', seq: 2 }]);
    expect(await db.refused.toArray()).toMatchObject([{ label }]);
  });

  test.each([
    { answer: 'sans ligne', state: null, left: [otherId] },
    { answer: 'avec sa ligne', state: row('Courses'), left: [id, otherId] },
  ])('un refus de la liste, $answer, ne touche pas l’article', async ({ state, left }) => {
    await update({ name: 'Marché' });
    await updateItem({ inCart: true }, id);

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [refusal(1, 'not-found', state)],
    });

    expect(await db.lists.toCollection().primaryKeys()).toEqual(left);
    expect(await db.items.toArray()).toEqual([{ ...twin, inCart: true }]);
    expect(await db.outbox.toArray()).toMatchObject([{ table: 'items', seq: 2 }]);
    expect(await db.refused.count()).toBe(1);
  });

  test('recevoir la liste ne lui donne pas les modifications de l’article', async () => {
    await updateItem({ name: 'Lait entier' }, id);

    await applyPullResponse(db, request, pulled({ version: 2, name: 'Marché' }));

    expect(await db.lists.get(id)).toEqual({ ...row('Marché'), version: 2 });
  });
});

describe('une liste perdue', () => {
  beforeEach(() => synced());

  test.each(['list-deleted', 'not-found'] as const)(
    '%s : ses articles pas encore gardés partent avec elle, en un seul message',
    async (reason) => {
      await db.lists.add({
        id: otherId,
        name: 'Bricolage',
        createdAt,
        deletedAt: null,
        version: 1,
      });
      await createItem(crypto.randomUUID(), 'Clous', otherId);
      await db.items.add(item({ id: eggsId, name: 'Œufs' }));
      await createItem();
      await createItem(flourId, 'Farine');
      await updateItem({ inCart: true });
      await updateItem({ name: 'Lait entier' });
      await updateItem({ inCart: true }, eggsId);
      await update({ name: 'Marché' });
      const forgotten = crypto.randomUUID();
      await createItem(forgotten, 'Sel');
      await updateItem({ deletedAt }, forgotten);

      // Seuls les deux premiers étaient dans l'envoi.
      const sent = await send();
      await applyPushResponse(
        db,
        { ...sent, entries: sent.entries.slice(0, 2) },
        { lastSeq: 2, refused: [itemRefusal(2, reason)] },
      );

      expect(await db.refused.toArray()).toEqual([
        // Œufs était déjà gardé par le serveur, Sel supprimé ici.
        { id: 1, label: 'Marché', reason, items: ['Lait entier', 'Farine'] },
      ]);
      expect(await db.outbox.count()).toBe(0);
      expect(await db.items.toArray()).toMatchObject([{ name: 'Clous' }]);
      expect(await db.lists.toCollection().primaryKeys()).toEqual([otherId]);
    },
  );

  test('le refus d’un cochage dans le même envoi n’ajoute pas de message', async () => {
    await db.items.add(item({ id: eggsId, name: 'Œufs' }));
    await updateItem({ inCart: true }, eggsId);
    await createItem();
    await updateItem({ inCart: true });

    await applyPushResponse(db, await send(), {
      lastSeq: 3,
      refused: [
        itemRefusal(1, 'not-found', { rowId: eggsId }),
        itemRefusal(2, 'not-found'),
        itemRefusal(3, 'not-found'),
      ],
    });

    expect(await db.refused.toArray()).toEqual([
      { id: 1, label: 'Courses', reason: 'not-found', items: ['Lait'] },
    ]);
  });

  test('deux listes perdues laissent chacune leur message', async () => {
    await create(otherId, 'Bricolage');
    await createItem(flourId, 'Clous', otherId);
    await createItem();

    await applyPushResponse(db, await send(), {
      lastSeq: 3,
      refused: [
        { ...refusal(1, 'already-exists', null), rowId: otherId },
        itemRefusal(2, 'not-found', { rowId: flourId }),
        itemRefusal(3, 'list-deleted'),
      ],
    });

    expect(await db.refused.toArray()).toEqual([
      { id: 1, label: 'Bricolage', reason: 'already-exists', items: ['Clous'] },
      { id: 2, label: 'Courses', reason: 'list-deleted', items: ['Lait'] },
    ]);
    expect(await db.items.count()).toBe(0);
    expect(await db.lists.count()).toBe(0);
  });

  test('refusée avec sa ligne mais supprimée, elle ne revient pas', async () => {
    await update({ name: 'Marché' });
    await createItem();

    await applyPushResponse(db, await send(), {
      lastSeq: 2,
      refused: [
        refusal(1, 'invalid', { ...row('Courses'), deletedAt }),
        itemRefusal(2, 'list-deleted'),
      ],
    });

    expect(await db.refused.toArray()).toMatchObject([{ reason: 'list-deleted', items: ['Lait'] }]);
    expect(await db.lists.count()).toBe(0);
  });

  test('un renommage refusé sans ligne emporte aussi les articles', async () => {
    await db.items.add(item({ id: eggsId, name: 'Œufs' }));
    await update({ name: 'Marché' });
    await createItem();

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [refusal(1, 'not-found', null)],
    });

    expect(await db.refused.toArray()).toEqual([
      { id: 1, label: 'Marché', reason: 'not-found', items: ['Lait'] },
    ]);
    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('sans article perdu, un message seulement si autre chose l’est', async () => {
    await db.items.add(item({ id: eggsId, name: 'Œufs' }));
    await createItem();
    await updateItem({ deletedAt });
    const refused = [itemRefusal(1, 'not-found'), itemRefusal(2, 'not-found')];
    const sent = await send();

    await updateItem({ inCart: true }, eggsId);
    const withCheck = await db.outbox.toArray();
    await applyPushResponse(db, sent, { lastSeq: 2, refused });
    expect(await db.refused.toArray()).toEqual([{ id: 1, label: 'Courses', reason: 'not-found' }]);

    // Le même envoi, sans le cochage d'Œufs : tout ce qui part a été supprimé ici.
    await db.refused.clear();
    await synced();
    await db.items.add(item({ deletedAt }));
    await db.outbox.bulkAdd(withCheck.slice(0, 2));
    await applyPushResponse(db, sent, { lastSeq: 2, refused });
    expect(await db.refused.count()).toBe(0);
    expect(await db.lists.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('supprimée ailleurs, elle ne dit rien d’un article déjà connu coché entre-temps', async () => {
    await db.items.add(item({ id: eggsId, name: 'Œufs' }));
    await createItem();
    await updateItem({ deletedAt });
    const sent = await send();
    // Dans l'envoi, le serveur l'aurait accepté sans effet.
    await updateItem({ inCart: true }, eggsId);

    await applyPushResponse(db, sent, {
      lastSeq: 2,
      refused: [itemRefusal(1, 'list-deleted'), itemRefusal(2, 'not-found')],
    });

    expect(await db.refused.count()).toBe(0);
    expect(await db.lists.count()).toBe(0);
    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test.each([
    { when: 'acceptée dans le même envoi', lastSeq: 2 },
    { when: 'encore en attente', lastSeq: 1 },
  ])('supprimée ici aussi, sa suppression $when : aucun message', async ({ lastSeq }) => {
    await createItem();
    await update({ deletedAt });

    await applyPushResponse(db, await send(), {
      lastSeq,
      refused: [itemRefusal(1, 'list-deleted')],
    });

    expect(await db.refused.count()).toBe(0);
    expect(await db.lists.count()).toBe(0);
    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('supprimée ici mais refusée elle-même, elle le dit sans nommer d’article', async () => {
    await create(otherId, 'Bricolage');
    await createItem(flourId, 'Clous', otherId);
    await recordChange({ table: 'lists', rowId: otherId, op: 'update', fields: { deletedAt } });

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [{ ...refusal(1, 'invalid', null), rowId: otherId }],
    });

    expect(await db.refused.toArray()).toEqual([{ id: 1, label: 'Bricolage', reason: 'invalid' }]);
    expect(await db.lists.toCollection().primaryKeys()).toEqual([id]);
    expect(await db.outbox.count()).toBe(0);
  });

  test('supprimée des deux côtés, un renommage refusé n’ajoute aucun message', async () => {
    await createItem();
    await update({ name: 'Épicerie' });
    await update({ deletedAt });

    await applyPushResponse(db, await send(), {
      lastSeq: 3,
      refused: [
        itemRefusal(1, 'list-deleted'),
        refusal(2, 'invalid', { ...row('Courses'), deletedAt }),
      ],
    });

    expect(await db.refused.count()).toBe(0);
    expect(await db.lists.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('dite supprimée par le serveur, et non ici, elle nomme ses articles', async () => {
    await createItem();
    const list = { ...row('Courses'), deletedAt };
    await applyPullResponse(db, request, pulledItems([], { list }));

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [itemRefusal(1, 'list-deleted')],
    });

    expect(await db.refused.toArray()).toMatchObject([{ label: 'Courses', items: ['Lait'] }]);
  });

  test('se retrouve même si l’article refusé n’est plus sur l’appareil', async () => {
    await createItem();
    await createItem(flourId, 'Farine');
    await db.items.delete(milkId);

    await applyPushResponse(db, await send(), {
      lastSeq: 1,
      refused: [itemRefusal(1, 'list-deleted')],
    });

    expect(await db.refused.toArray()).toMatchObject([
      { label: 'Courses', items: ['Lait', 'Farine'] },
    ]);
    expect(await db.outbox.count()).toBe(0);
  });

  test('un article accepté dans le même envoi n’est pas dit perdu', async () => {
    await createItem(flourId, 'Farine');
    await createItem();

    await applyPushResponse(db, await send(), {
      lastSeq: 2,
      refused: [itemRefusal(2, 'list-deleted')],
    });

    expect(await db.refused.toArray()).toMatchObject([{ items: ['Lait'] }]);
  });
});

test('la réponse à un gros envoi ne lit la file qu’une fois', async () => {
  await synced();
  for (let index = 0; index < 20; index += 1) await createItem(crypto.randomUUID());
  const sent = await send();
  const refused = sent.entries.map(({ seq, rowId }) => itemRefusal(seq, 'invalid', { rowId }));

  const reads = await countOutboxReads(() => applyPushResponse(db, sent, { lastSeq: 20, refused }));

  expect(reads).toBe(1);
  expect(await db.refused.count()).toBe(20);
});

describe('recevoir des articles', () => {
  beforeEach(() => synced());

  test('pose les nouveaux, remplace les anciens, garde les autres', async () => {
    await db.items.bulkAdd([item(), item({ id: eggsId, name: 'Œufs' })]);

    await applyPullResponse(
      db,
      request,
      pulledItems([item({ inCart: true }), item({ id: flourId, name: 'Farine' })]),
    );

    expect(await db.items.toArray()).toEqual([
      item({ inCart: true }),
      item({ id: flourId, name: 'Farine' }),
      item({ id: eggsId, name: 'Œufs' }),
    ]);
    expect(await db.lists.get(id)).toMatchObject({ version: 2 });
  });

  test('garde les modifications en attente', async () => {
    await db.items.add(item());
    await updateItem({ inCart: true });

    await applyPullResponse(db, request, pulledItems([item({ quantity: '2 L' })]));

    expect(await db.items.toArray()).toEqual([item({ quantity: '2 L', inCart: true })]);
    expect(await db.outbox.count()).toBe(1);
  });

  test('un article supprimé part avec ses modifications en attente, et elles seules', async () => {
    await db.items.bulkAdd([item(), item({ id: eggsId })]);
    await updateItem({ inCart: true });
    await updateItem({ inCart: true }, eggsId);
    await update({ name: 'Marché' });

    await applyPullResponse(db, request, pulledItems([item({ deletedAt })]));

    expect(await itemIds()).toEqual([eggsId]);
    expect(await waitingRows()).toEqual([eggsId, id]);
  });

  test('une liste complète retire les articles absents, sauf ceux qui attendent', async () => {
    const gone = crypto.randomUUID();
    await db.items.bulkAdd([
      item({ id: gone }),
      item({ id: eggsId, name: 'Œufs' }),
      item({ id: otherId, listId: otherId }),
    ]);
    await updateItem({ inCart: true }, eggsId);
    await createItem();

    await applyPullResponse(
      db,
      request,
      pulledItems([item({ id: flourId, name: 'Farine' })], { complete: true }),
    );

    expect((await itemIds()).sort()).toEqual([otherId, milkId, flourId, eggsId].sort());
    expect(await waitingRows()).toEqual([eggsId, milkId]);
    // Le serveur a peut-être supprimé Œufs : la liste sera redemandée entière.
    expect(await db.lists.get(id)).toMatchObject({ version: 0 });
  });

  test('un article créé pendant qu’une liste arrive entière reste, sans la redemander', async () => {
    await createItem();
    await updateItem({ inCart: true });

    await applyPullResponse(db, request, pulledItems([], { complete: true }));

    expect(await db.items.toArray()).toEqual([item({ inCart: true })]);
    expect(await db.lists.get(id)).toMatchObject({ version: 2 });
  });

  test('une liste supprimée emporte ses articles, sauf ceux pas encore créés sur le serveur', async () => {
    await db.items.bulkAdd([
      item({ id: eggsId, name: 'Œufs' }),
      item({ id: otherId, listId: otherId }),
    ]);
    await updateItem({ inCart: true }, eggsId);
    await createItem();
    await updateItem({ inCart: true });

    const list = { ...row('Courses'), deletedAt };
    await applyPullResponse(db, request, pulledItems([], { list }));

    expect(await db.lists.get(id)).toMatchObject({ deletedAt, version: 2 });
    expect((await itemIds()).sort()).toEqual([otherId, milkId].sort());
    expect(await waitingRows()).toEqual([milkId, milkId]);
  });

  test('une liste retirée emporte ses articles', async () => {
    await db.items.bulkAdd([item(), item({ id: otherId, listId: otherId })]);

    await applyPullResponse(db, request, removed);

    expect(await db.lists.count()).toBe(0);
    expect(await itemIds()).toEqual([otherId]);
  });

  test('une liste retirée reste entière si l’un de ses articles attend', async () => {
    await db.items.bulkAdd([item(), item({ id: eggsId })]);
    await updateItem({ inCart: true });

    await applyPullResponse(db, request, removed);

    expect(await db.lists.count()).toBe(1);
    expect(await db.items.count()).toBe(2);
    expect(await db.outbox.count()).toBe(1);
  });

  test('une liste retirée reste entière si elle attend elle-même', async () => {
    await db.items.add(item());
    await update({ name: 'Marché' });

    await applyPullResponse(db, request, removed);

    expect(await db.lists.count()).toBe(1);
    expect(await db.items.count()).toBe(1);
  });

  test('une réponse en retard est ignorée avec ses articles', async () => {
    await db.lists.update(id, { version: 5 });
    await db.items.add(item({ name: 'Lait entier' }));

    await applyPullResponse(
      db,
      request,
      pulledItems([item(), item({ id: flourId })], { complete: true }),
    );
    await applyPullResponse(db, request, removed);

    expect(await db.items.toArray()).toEqual([item({ name: 'Lait entier' })]);
    expect(await db.lists.get(id)).toMatchObject({ version: 5 });
  });

  test('300 articles : la file n’est lue qu’une fois', async () => {
    await createItem();
    const items = Array.from({ length: 300 }, () => item({ id: crypto.randomUUID() }));

    const reads = await countOutboxReads(() =>
      applyPullResponse(db, request, pulledItems(items, { complete: true })),
    );

    expect(reads).toBe(1);
    expect(await db.items.count()).toBe(301);
  });
});
