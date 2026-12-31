import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  closeLocalDatabase,
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { addItem, deleteItem, deleteItems, setInCart, updateItem } from './mutations';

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

const readSent = async () =>
  (await db.outbox.toArray()).map(({ seq: _, clientId: __, ...entry }) => entry);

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

  expect(await readSent()).toEqual([
    { table: 'items', rowId: id, op: 'update', fields: { inCart: true } },
    { table: 'items', rowId: id, op: 'update', fields: { inCart: false } },
  ]);
});

test('modifier n’envoie que les champs donnés, sans leurs espaces de bord', async () => {
  const id = await addItem(listId, { name: 'Lait', quantity: '2' });
  await db.outbox.clear();

  await updateItem(id, { quantity: ' 3 ' });
  await updateItem(id, { name: 'Lait entier', quantity: '' });

  expect(await db.items.get(id)).toMatchObject({ name: 'Lait entier', quantity: '' });
  expect(await readSent()).toEqual([
    { table: 'items', rowId: id, op: 'update', fields: { quantity: '3' } },
    { table: 'items', rowId: id, op: 'update', fields: { name: 'Lait entier', quantity: '' } },
  ]);
});

test('supprimer un article ne touche que lui, et le date', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T10:00:00Z') });
  const id = await addItem(listId, { name: 'Lait', quantity: '' });
  const other = await addItem(listId, { name: 'Pain', quantity: '' });
  await db.outbox.clear();

  await deleteItem(id);

  const deletedAt = '2026-12-30T10:00:00.000Z';
  expect((await db.items.get(id))?.deletedAt).toBe(deletedAt);
  expect((await db.items.get(other))?.deletedAt).toBeNull();
  expect(await readSent()).toEqual([
    { table: 'items', rowId: id, op: 'update', fields: { deletedAt } },
  ]);
});

test('supprimer 120 articles les supprime tous ensemble, sans toucher celui déjà supprimé', async () => {
  const ids: string[] = [];
  for (let index = 0; index < 120; index += 1) {
    ids.push(await addItem(listId, { name: `Article ${index}`, quantity: '' }));
  }
  const [first = ''] = ids;
  const before = '2026-12-29T10:00:00.000Z';
  await db.items.update(first, { deletedAt: before });
  await db.outbox.clear();

  await deleteItems(ids);

  expect(await db.items.filter(({ deletedAt }) => deletedAt === null).count()).toBe(0);
  expect((await db.items.get(first))?.deletedAt).toBe(before);
  expect((await readSent()).map(({ rowId }) => rowId)).toEqual(ids.slice(1));
});

test('si un seul article ne peut pas être supprimé, aucun ne l’est', async () => {
  const id = await addItem(listId, { name: 'Lait', quantity: '' });
  await db.outbox.clear();

  await expect(deleteItems([id, 'pas un identifiant'])).rejects.toThrow();

  expect((await db.items.get(id))?.deletedAt).toBeNull();
  expect(await readSent()).toEqual([]);
});

test('un échec d’écriture est rendu à l’appelant', async () => {
  const id = await addItem(listId, { name: 'Lait', quantity: '' });
  closeLocalDatabase();

  await expect(addItem(listId, { name: 'Pain', quantity: '' })).rejects.toThrow();
  await expect(setInCart(id, true)).rejects.toThrow();
  await expect(updateItem(id, { name: 'Pain' })).rejects.toThrow();
  await expect(deleteItem(id)).rejects.toThrow();
  await expect(deleteItems([id])).rejects.toThrow();
});
