import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { getList, getLists } from './queries';

let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  await eraseLocalDatabase('ana', NO_LIMIT);
});

function row(id: string, createdAt: string, deletedAt: string | null = null) {
  return { id, name: `Liste ${id}`, createdAt, deletedAt, version: 1 };
}

test('rend les listes non supprimées, de la plus ancienne à la plus récente', async () => {
  await db.lists.bulkAdd([
    row('d', '2026-12-29T12:00:00.000Z'),
    row('c', '2026-12-29T10:00:00.000Z'),
    row('a', '2026-12-29T11:00:00.000Z', '2026-12-29T13:00:00.000Z'),
    // Même date que « c » : l'identifiant départage.
    row('b', '2026-12-29T10:00:00.000Z'),
  ]);

  const { lists } = await getLists();

  expect(lists.map(({ id }) => id)).toEqual(['b', 'c', 'd']);
});

test('marque les listes qui ont une modification en attente', async () => {
  await db.lists.bulkAdd([
    row('a', '2026-12-29T10:00:00.000Z'),
    row('b', '2026-12-29T11:00:00.000Z'),
  ]);
  await db.outbox.add({
    clientId: 'x',
    table: 'lists',
    rowId: 'b',
    op: 'update',
    fields: { name: 'Liste b' },
  });

  expect((await getLists()).lists).toEqual([
    { id: 'a', name: 'Liste a', pending: false },
    { id: 'b', name: 'Liste b', pending: true },
  ]);
});

test('une modification d’une autre table ne marque pas la liste', async () => {
  await db.lists.add(row('a', '2026-12-29T10:00:00.000Z'));
  await db.outbox.add({ clientId: 'x', table: 'items', rowId: 'a', op: 'update', fields: {} });

  expect((await getLists()).lists).toEqual([{ id: 'a', name: 'Liste a', pending: false }]);
});

test('dit si une première réception a eu lieu', async () => {
  expect((await getLists()).received).toBe(false);

  await db.device.update('device', { pulledAt: '2026-12-29T10:00:00.000Z' });

  expect((await getLists()).received).toBe(true);
});

test('rend une liste par son identifiant, avec son repère d’envoi', async () => {
  await db.lists.add(row('a', '2026-12-29T10:00:00.000Z'));
  await db.outbox.add({ clientId: 'x', table: 'lists', rowId: 'a', op: 'update', fields: {} });

  expect(await getList('a')).toEqual({
    list: { id: 'a', name: 'Liste a', pending: true },
    received: false,
  });
});

test('ne rend ni une liste supprimée ni une liste inconnue', async () => {
  await db.lists.add(row('a', '2026-12-29T10:00:00.000Z', '2026-12-29T13:00:00.000Z'));
  await db.device.update('device', { pulledAt: '2026-12-29T10:00:00.000Z' });

  expect(await getList('a')).toEqual({ list: null, received: true });
  expect(await getList('inconnue')).toEqual({ list: null, received: true });
});
