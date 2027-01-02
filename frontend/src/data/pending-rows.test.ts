import 'fake-indexeddb/auto';
import { afterEach, expect, test } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from './local-database';
import { getPendingRows } from './pending-rows';

afterEach(async () => {
  await eraseLocalDatabase('ana', NO_LIMIT);
});

const update = (table: 'lists' | 'items', rowId: string) => ({
  clientId: 'x',
  table,
  rowId,
  op: 'update' as const,
  fields: {},
});

test('rend une fois chaque ligne qui a une modification à envoyer, table par table', async () => {
  const db = openLocalDatabase('ana');
  expect(await getPendingRows(db, 'items')).toEqual(new Set());
  await db.outbox.bulkAdd([
    update('items', 'lait'),
    update('lists', 'courses'),
    update('items', 'pain'),
    update('items', 'lait'),
  ]);

  expect(await getPendingRows(db, 'items')).toEqual(new Set(['lait', 'pain']));
  expect(await getPendingRows(db, 'lists')).toEqual(new Set(['courses']));
});
