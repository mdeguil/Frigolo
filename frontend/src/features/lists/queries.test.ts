import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { getLists } from './queries';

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

test('dit si une première réception a eu lieu', async () => {
  expect((await getLists()).received).toBe(false);

  await db.device.update('device', { pulledAt: '2026-12-29T10:00:00.000Z' });

  expect((await getLists()).received).toBe(true);
});
