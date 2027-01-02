import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import {
  eraseLocalDatabase,
  type ItemRecord,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { getItems } from './queries';

let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  await eraseLocalDatabase('ana', NO_LIMIT);
});

function row(id: string, createdAt: string, other: Partial<ItemRecord> = {}): ItemRecord {
  return {
    id,
    listId: 'courses',
    name: `Article ${id}`,
    quantity: '',
    inCart: false,
    createdAt,
    deletedAt: null,
    ...other,
  };
}

const update = (table: 'lists' | 'items', rowId: string) => ({
  clientId: 'x',
  table,
  rowId,
  op: 'update' as const,
  fields: {},
});

test('rend les articles non supprimés de cette liste, du plus ancien au plus récent', async () => {
  await db.items.bulkAdd([
    row('d', '2026-12-30T12:00:00.000Z', { inCart: true }),
    row('c', '2026-12-30T10:00:00.000Z', { quantity: '500 g' }),
    row('a', '2026-12-30T11:00:00.000Z', { deletedAt: '2026-12-30T13:00:00.000Z' }),
    // Même date que « c » : l'identifiant départage.
    row('b', '2026-12-30T10:00:00.000Z'),
    row('e', '2026-12-30T10:00:00.000Z', { listId: 'jardin' }),
  ]);

  expect(await getItems('courses')).toEqual([
    { id: 'b', name: 'Article b', quantity: '', inCart: false, pending: false },
    { id: 'c', name: 'Article c', quantity: '500 g', inCart: false, pending: false },
    { id: 'd', name: 'Article d', quantity: '', inCart: true, pending: false },
  ]);
  expect(await getItems('inconnue')).toEqual([]);
});

test('marque les articles qui ont une modification en attente, par table et identifiant', async () => {
  await db.items.bulkAdd([
    row('a', '2026-12-30T10:00:00.000Z'),
    row('b', '2026-12-30T11:00:00.000Z'),
    row('c', '2026-12-30T12:00:00.000Z'),
  ]);
  await db.outbox.bulkAdd([update('items', 'b'), update('lists', 'c')]);

  const items = await getItems('courses');

  expect(items.map(({ id, pending }) => [id, pending])).toEqual([
    ['a', false],
    ['b', true],
    ['c', false],
  ]);
});
