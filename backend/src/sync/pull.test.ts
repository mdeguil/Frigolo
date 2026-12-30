import { randomUUID } from 'node:crypto';
import { type ItemRow, type PushEntry, SYNC_PROTOCOL } from '@frigolo/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../test/signed-in-user.ts';
import { backendPid, deferred } from '../../test/wait-until-blocked.ts';
import { createDatabase } from '../db/client.ts';
import { itemsSync } from '../features/items/index.ts';
import { listsSync } from '../features/lists/index.ts';
import { readPull } from './pull.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);
const createdAt = '2026-12-29T08:30:00.000Z';
const deletedAt = '2026-12-29T09:00:00.000Z';

let ana: { id: string };
let ben: { id: string };
let listId: string;
let bensList: string;

beforeEach(async () => {
  ({ user: ana } = await createSignedInUser(auth, 'Ana'));
  ({ user: ben } = await createSignedInUser(auth, 'Ben'));
  listId = randomUUID();
  bensList = randomUUID();
  await apply(ana, create(listId, 'Courses'));
  await apply(ben, create(bensList, 'Secret'));
});

afterAll(async () => {
  await database.close();
});

function create(rowId: string, name: string): PushEntry {
  return { seq: 1, table: 'lists', rowId, op: 'create', fields: { name, createdAt } };
}

function update(rowId: string, fields: Record<string, unknown>): PushEntry {
  return { seq: 2, table: 'lists', rowId, op: 'update', fields };
}

function apply(user: { id: string }, entry: PushEntry) {
  return db.transaction((tx) => listsSync.apply(tx, user.id, entry));
}

function pull(known: Record<string, number>, from = db) {
  return readPull(from, ana.id, { protocol: SYNC_PROTOCOL, accountId: ana.id, lists: known });
}

/** Une liste reçue sans articles. */
function received(version: number, list: ReturnType<typeof row>, complete = false) {
  return { version, complete, list, items: [] };
}

function row(id: string, name: string, changes: { deletedAt?: string } = {}) {
  return { id, name, createdAt, deletedAt: null, ...changes };
}

test('rend à un nouvel appareil toutes les listes non supprimées du compte, et elles seules', async () => {
  const gone = randomUUID();
  await apply(ana, create(gone, 'Ancienne'));
  await apply(ana, update(gone, { deletedAt }));

  expect(await pull({})).toEqual({
    lists: [received(1, row(listId, 'Courses'), true)],
    removed: [],
  });
});

test('ne rend rien quand la version est à jour', async () => {
  expect(await pull({ [listId]: 1 })).toEqual({ lists: [], removed: [] });
});

describe('version différente', () => {
  test('en retard : rend la liste', async () => {
    await apply(ana, update(listId, { name: 'Marché' }));

    expect(await pull({ [listId]: 1 })).toEqual({
      lists: [received(2, row(listId, 'Marché'))],
      removed: [],
    });
  });

  test('en retard sur une suppression : rend la liste supprimée', async () => {
    await apply(ana, update(listId, { deletedAt }));

    expect(await pull({ [listId]: 1 })).toEqual({
      lists: [received(2, row(listId, 'Courses', { deletedAt }))],
      removed: [],
    });
  });

  // Après une sauvegarde restaurée, le serveur peut être en retard sur l'appareil.
  test('plus haute que celle du serveur : rend la liste entière', async () => {
    expect(await pull({ [listId]: 7 })).toEqual({
      lists: [received(1, row(listId, 'Courses'), true)],
      removed: [],
    });
  });
});

// L'appareil demande avec la version 0 une liste dont il veut l'état du serveur.
test('la version 0 rend toujours la liste entière, vivante ou supprimée', async () => {
  expect(await pull({ [listId]: 0 })).toEqual({
    lists: [received(1, row(listId, 'Courses'), true)],
    removed: [],
  });

  await apply(ana, update(listId, { deletedAt }));

  expect(await pull({ [listId]: 0 })).toEqual({
    lists: [received(2, row(listId, 'Courses', { deletedAt }), true)],
    removed: [],
  });
});

test.each(['de Ben', 'inconnue'])('une liste %s ne rend que son identifiant', async (kind) => {
  const id = kind === 'de Ben' ? bensList : randomUUID();

  expect(await pull({ [listId]: 1, [id]: 1 })).toEqual({ lists: [], removed: [id] });
});

describe('articles', () => {
  function createItem(user: { id: string }, list: string, id: string, name: string) {
    const fields = { listId: list, name, quantity: '', createdAt };
    return db.transaction((tx) =>
      itemsSync.apply(tx, user.id, { seq: 1, table: 'items', rowId: id, op: 'create', fields }),
    );
  }

  function updateItem(id: string, fields: Record<string, unknown>) {
    return db.transaction((tx) =>
      itemsSync.apply(tx, ana.id, { seq: 2, table: 'items', rowId: id, op: 'update', fields }),
    );
  }

  function item(id: string, name: string, changes: Partial<ItemRow> = {}): ItemRow {
    const base = { id, listId, name, quantity: '', inCart: false, createdAt, deletedAt: null };
    return { ...base, ...changes };
  }

  async function receivedItems(known: Record<string, number>) {
    const { lists } = await pull(known);
    return lists.flatMap((list) => list.items).sort((a, b) => a.name.localeCompare(b.name));
  }

  let ids: { milk: string; flour: string; eggs: string };

  beforeEach(async () => {
    ids = { milk: randomUUID(), flour: randomUUID(), eggs: randomUUID() };
    await createItem(ana, listId, ids.milk, 'Lait'); // version 2
    await createItem(ana, listId, ids.flour, 'Farine'); // version 3
    await createItem(ana, listId, ids.eggs, 'Œufs'); // version 4
    await updateItem(ids.eggs, { deletedAt }); // version 5
    await createItem(ben, bensList, randomUUID(), 'Secret');
  });

  test('liste entière : tous les articles non supprimés, et eux seuls', async () => {
    const all = [item(ids.flour, 'Farine'), item(ids.milk, 'Lait')];

    expect(await receivedItems({})).toEqual(all);
    expect(await receivedItems({ [listId]: 0 })).toEqual(all);
    expect(await receivedItems({ [listId]: 9 })).toEqual(all);
  });

  test('en retard : les seuls articles changés depuis, supprimés compris', async () => {
    expect(await receivedItems({ [listId]: 3 })).toEqual([item(ids.eggs, 'Œufs', { deletedAt })]);

    await updateItem(ids.milk, { inCart: true }); // version 6

    expect(await receivedItems({ [listId]: 5 })).toEqual([
      item(ids.milk, 'Lait', { inCart: true }),
    ]);
  });

  test('chaque liste reçoit ses articles depuis sa propre version', async () => {
    const other = randomUUID();
    await apply(ana, create(other, 'Marché'));
    const bread = randomUUID();
    await createItem(ana, other, bread, 'Pain');

    const { lists } = await pull({ [listId]: 4 });

    expect(Object.fromEntries(lists.map(({ list, items }) => [list.id, items]))).toEqual({
      [listId]: [item(ids.eggs, 'Œufs', { deletedAt })],
      [other]: [item(bread, 'Pain', { listId: other })],
    });
  });

  test.each([0, 1])(
    'aucun article pour une liste supprimée, connue à la version %i',
    async (known) => {
      await apply(ana, update(listId, { deletedAt }));

      const { lists } = await pull({ [listId]: known });

      expect(lists).toMatchObject([{ list: { id: listId, deletedAt }, items: [] }]);
    },
  );

  test('aucun article d’un autre compte, même demandé par sa liste', async () => {
    const response = await pull({ [bensList]: 0 });

    expect(response.removed).toEqual([bensList]);
    expect(
      response.lists
        .flatMap((list) => list.items)
        .map(({ name }) => name)
        .sort(),
    ).toEqual(['Farine', 'Lait']);
  });

  test('la version et les articles viennent d’une même vue de la base', async () => {
    // Une connexion nommée : d'autres fichiers de test attendent aussi ce verrou.
    const name = `pull-${randomUUID()}`;
    const url = new URL(testDatabaseUrl);
    url.searchParams.set('application_name', name);
    const reader = createDatabase(url.href);
    const locked = deferred<number>();
    const reading = deferred();
    // La réception lit les listes, puis attend la table des articles, changée entre-temps.
    const writing = db.transaction(async (tx) => {
      await tx.execute(sql`lock table items in access exclusive mode`);
      locked.resolve(await backendPid(tx));
      await reading.promise;
      await itemsSync.apply(tx, ana.id, {
        seq: 3,
        table: 'items',
        rowId: ids.milk,
        op: 'update',
        fields: { inCart: true },
      });
    });
    const pid = await locked.promise;

    const pulling = pull({ [listId]: 3 }, reader.db);
    await vi.waitFor(async () => {
      const { rows } = await db.execute(
        sql`select 1 from pg_stat_activity
            where application_name = ${name} and ${pid} = any(pg_blocking_pids(pid))`,
      );
      expect(rows).toHaveLength(1);
    });
    reading.resolve();
    await writing;
    const { lists } = await pulling;
    await reader.close();

    expect(lists).toMatchObject([{ version: 5, items: [{ id: ids.eggs, deletedAt }] }]);
  });
});
