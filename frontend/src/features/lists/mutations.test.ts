import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  closeLocalDatabase,
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { createList, deleteList, renameList } from './mutations';

let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  vi.useRealTimers();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

async function createdList() {
  await createList('  Courses  ');
  const [list] = await db.lists.toArray();
  if (!list) throw new Error('Aucune liste créée.');
  return list;
}

test('créer donne un identifiant et une date de l’appareil', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T10:00:00Z') });

  const list = await createdList();

  expect(list).toEqual({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    name: 'Courses',
    createdAt: '2026-12-29T10:00:00.000Z',
    deletedAt: null,
    version: 0,
  });
  expect(await db.outbox.toArray()).toMatchObject([
    { rowId: list.id, op: 'create', fields: { name: 'Courses', createdAt: list.createdAt } },
  ]);
});

test('renommer n’envoie que le nom', async () => {
  const { id } = await createdList();

  await renameList(id, ' Marché ');

  expect((await db.lists.get(id))?.name).toBe('Marché');
  expect((await db.outbox.toArray()).at(-1)).toMatchObject({
    rowId: id,
    op: 'update',
    fields: { name: 'Marché' },
  });
});

test('supprimer garde la ligne et n’envoie que la date de suppression', async () => {
  const { id } = await createdList();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T11:00:00Z') });

  await deleteList(id);

  const deletedAt = '2026-12-29T11:00:00.000Z';
  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses', deletedAt });
  expect((await db.outbox.toArray()).at(-1)).toMatchObject({ op: 'update', fields: { deletedAt } });
});

test('un échec d’écriture est rendu à l’appelant', async () => {
  closeLocalDatabase();

  await expect(createList('Courses')).rejects.toThrow();
});
