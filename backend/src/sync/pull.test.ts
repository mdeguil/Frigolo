import { randomUUID } from 'node:crypto';
import { type PushEntry, SYNC_PROTOCOL } from '@frigolo/shared';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../test/signed-in-user.ts';
import { createDatabase } from '../db/client.ts';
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

function pull(known: Record<string, number>) {
  return readPull(db, ana.id, { protocol: SYNC_PROTOCOL, accountId: ana.id, lists: known });
}

/** Une liste reçue, encore sans articles. */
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
