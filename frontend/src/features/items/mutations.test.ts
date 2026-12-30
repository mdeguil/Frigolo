import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  closeLocalDatabase,
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { addItem, setInCart } from './mutations';

const listId = '00000000-0000-4000-8000-000000000001';

let db: LocalDatabase;

beforeEach(async () => {
  db = openLocalDatabase('ana');
  await db.lists.add({
    id: listId,
    name: 'Courses',
    createdAt: '2026-12-29T10:00:00.000Z',
    deletedAt: null,
    version: 1,
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

test('ajouter rend l’identifiant de l’article, daté par l’appareil', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T10:00:00Z') });

  const id = await addItem(listId, { name: '  Farine ', quantity: ' 500 g ' });

  const fields = {
    listId,
    name: 'Farine',
    quantity: '500 g',
    createdAt: '2026-12-30T10:00:00.000Z',
  };
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(await db.items.toArray()).toEqual([{ id, ...fields, inCart: false, deletedAt: null }]);
  expect(await db.outbox.toArray()).toMatchObject([
    { table: 'items', rowId: id, op: 'create', fields },
  ]);
});

test('cocher et décocher n’envoient que ce champ', async () => {
  const id = await addItem(listId, { name: 'Lait', quantity: '2' });
  await db.outbox.clear();

  await setInCart(id, true);
  expect(await db.items.get(id)).toMatchObject({ name: 'Lait', quantity: '2', inCart: true });
  await setInCart(id, false);
  expect((await db.items.get(id))?.inCart).toBe(false);

  const sent = (await db.outbox.toArray()).map(({ seq: _, clientId: __, ...entry }) => entry);
  expect(sent).toEqual([
    { table: 'items', rowId: id, op: 'update', fields: { inCart: true } },
    { table: 'items', rowId: id, op: 'update', fields: { inCart: false } },
  ]);
});

test('un échec d’écriture est rendu à l’appelant', async () => {
  const id = await addItem(listId, { name: 'Lait', quantity: '' });
  closeLocalDatabase();

  await expect(addItem(listId, { name: 'Pain', quantity: '' })).rejects.toThrow();
  await expect(setInCart(id, true)).rejects.toThrow();
});
