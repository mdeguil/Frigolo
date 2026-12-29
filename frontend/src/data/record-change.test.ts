import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { closeLocalDatabase, type LocalDatabase, openLocalDatabase } from './local-database';
import { recordChange } from './record-change';

const id = '00000000-0000-4000-8000-000000000001';
const createdAt = '2026-12-29T10:00:00.000Z';
const deletedAt = '2026-12-29T11:00:00.000Z';
let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  closeLocalDatabase();
  await Dexie.delete('frigolo-ana');
});

function create(name = 'Courses') {
  return recordChange({ table: 'lists', rowId: id, op: 'create', fields: { name, createdAt } });
}

function update(fields: { name?: string; deletedAt?: string }) {
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields });
}

test('créer ajoute la ligne en version 0 et une entrée', async () => {
  await create('  Courses  ');

  expect(await db.lists.toArray()).toEqual([
    { id, name: 'Courses', createdAt, deletedAt: null, version: 0 },
  ]);
  expect(await db.outbox.toArray()).toEqual([
    {
      seq: 1,
      clientId: db.clientId,
      table: 'lists',
      rowId: id,
      op: 'create',
      fields: { name: 'Courses', createdAt },
    },
  ]);
});

test('renommer n’envoie que le nom', async () => {
  await create();
  await update({ name: 'Marché' });

  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché', createdAt });
  expect((await db.outbox.toArray()).at(-1)).toEqual({
    seq: 2,
    clientId: db.clientId,
    table: 'lists',
    rowId: id,
    op: 'update',
    fields: { name: 'Marché' },
  });
});

test('supprimer remplit deletedAt et garde la ligne', async () => {
  await create();
  await update({ deletedAt });

  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses', deletedAt });
  expect(await db.outbox.count()).toBe(2);
});

test('modifier une liste absente ne fait rien', async () => {
  await update({ name: 'Marché' });

  expect(await db.lists.count()).toBe(0);
  expect(await db.outbox.count()).toBe(0);
});

test('modifier une liste supprimée ne fait rien', async () => {
  await create();
  await update({ deletedAt });
  await update({ name: 'Marché' });

  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses' });
  expect(await db.outbox.count()).toBe(2);
});

test.each(['   ', 'a'.repeat(201), 'a\u0000b'])(
  'refuse le nom %j sans rien écrire',
  async (name) => {
    await expect(create(name)).rejects.toThrow();

    expect(await db.lists.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  },
);

test('refuse ce que le serveur refuserait toujours', async () => {
  await create();

  await expect(update({})).rejects.toThrow();
  await expect(update({ deletedAt: 'hier' })).rejects.toThrow();
  await expect(
    recordChange({ table: 'lists', rowId: 'x', op: 'create', fields: { name: 'A', createdAt } }),
  ).rejects.toThrow();

  expect(await db.lists.count()).toBe(1);
  expect(await db.outbox.count()).toBe(1);
});

test('chaque entrée porte l’identifiant de l’ouverture qui l’a écrite', async () => {
  // Demandée avant que la base soit ouverte.
  await create();
  const first = db.clientId;
  // Dexie rouvre seule la même instance à la lecture suivante.
  db.close({ disableAutoOpen: false });
  await update({ name: 'Marché' });

  expect(first).toEqual(expect.any(String));
  expect(db.clientId).not.toBe(first);
  expect((await db.outbox.toArray()).map(({ clientId }) => clientId)).toEqual([first, db.clientId]);
});

test('si la file ne s’écrit pas, la ligne n’est pas changée', async () => {
  await create();
  db.outbox.hook('creating', () => {
    throw new Error('disque plein');
  });

  await expect(update({ name: 'Marché' })).rejects.toThrow('disque plein');

  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses' });
});
