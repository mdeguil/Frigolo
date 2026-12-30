import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeLocalDatabase, type LocalDatabase, openLocalDatabase } from './local-database';
import { type Change, recordChange, recordChanges } from './record-change';

const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const milkId = '00000000-0000-4000-8000-00000000000a';
const flourId = '00000000-0000-4000-8000-00000000000b';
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

/** La création d'un article de « Courses ». */
function newItem(rowId = milkId, name = 'Lait', listId = id): Change {
  return { table: 'items', rowId, op: 'create', fields: { listId, name, quantity: '', createdAt } };
}

function checked(rowId = milkId): Change {
  return { table: 'items', rowId, op: 'update', fields: { inCart: true } };
}

const writtenRows = async () => (await db.outbox.toArray()).map(({ rowId }) => rowId);

describe('les articles', () => {
  test('créer ajoute l’article, hors du panier, et une entrée', async () => {
    await create();
    await recordChange({
      table: 'items',
      rowId: milkId,
      op: 'create',
      fields: { listId: id, name: ' Lait ', quantity: ' 1 L ', createdAt },
    });

    const fields = { listId: id, name: 'Lait', quantity: '1 L', createdAt };
    expect(await db.items.toArray()).toEqual([
      { id: milkId, ...fields, inCart: false, deletedAt: null },
    ]);
    expect((await db.outbox.toArray()).at(-1)).toEqual({
      seq: 2,
      clientId: db.clientId,
      table: 'items',
      rowId: milkId,
      op: 'create',
      fields,
    });
  });

  test('modifier n’envoie que les champs changés', async () => {
    await create();
    await recordChange(newItem());
    await recordChange(checked());

    expect(await db.items.get(milkId)).toMatchObject({ name: 'Lait', quantity: '', inCart: true });
    expect((await db.outbox.toArray()).at(-1)).toMatchObject({
      table: 'items',
      rowId: milkId,
      op: 'update',
      fields: { inCart: true },
    });
  });

  test('supprimer remplit deletedAt et garde la ligne', async () => {
    await create();
    await recordChange(newItem());
    await recordChange({ table: 'items', rowId: milkId, op: 'update', fields: { deletedAt } });

    expect(await db.items.get(milkId)).toMatchObject({ name: 'Lait', deletedAt });
  });

  test('créer dans une liste absente échoue sans rien écrire', async () => {
    await expect(recordChange(newItem())).rejects.toThrow('liste');

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });

  test('créer dans une liste supprimée échoue sans rien écrire', async () => {
    await create();
    await update({ deletedAt });

    await expect(recordChange(newItem())).rejects.toThrow('liste');

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(2);
  });

  test('modifier un article absent ou supprimé ne fait rien', async () => {
    await create();
    await recordChange(newItem());
    await recordChange({ table: 'items', rowId: milkId, op: 'update', fields: { deletedAt } });

    await recordChange(checked());
    await recordChange(checked(flourId));

    expect(await db.items.toArray()).toMatchObject([{ id: milkId, inCart: false }]);
    expect(await db.outbox.count()).toBe(3);
  });

  test('modifier un article d’une liste supprimée ne fait rien', async () => {
    await create();
    await recordChange(newItem());
    await update({ deletedAt });

    await recordChange(checked());

    expect(await db.items.get(milkId)).toMatchObject({ inCart: false });
    expect(await db.outbox.count()).toBe(3);
  });

  test.each([
    { fields: { listId: id, name: '', quantity: '', createdAt } },
    { fields: { listId: id, name: 'Lait', quantity: 'a'.repeat(51), createdAt } },
  ])('refuse %j sans rien écrire', async ({ fields }) => {
    await create();

    await expect(
      recordChange({ table: 'items', rowId: milkId, op: 'create', fields }),
    ).rejects.toThrow();

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(1);
  });

  test('un article ne change pas de liste', async () => {
    await create();
    await recordChange(newItem());
    const fields = { listId: otherId } as never;

    await expect(
      recordChange({ table: 'items', rowId: milkId, op: 'update', fields }),
    ).rejects.toThrow();

    expect(await db.items.get(milkId)).toMatchObject({ listId: id });
    expect(await db.outbox.count()).toBe(2);
  });
});

describe('plusieurs modifications à la fois', () => {
  test('s’écrivent dans l’ordre, chacune avec son entrée', async () => {
    await recordChanges([
      { table: 'lists', rowId: id, op: 'create', fields: { name: 'Courses', createdAt } },
      newItem(),
      checked(),
    ]);

    expect(await db.items.get(milkId)).toMatchObject({ inCart: true });
    expect(await writtenRows()).toEqual([id, milkId, milkId]);
  });

  test.each([
    { wrong: 'un nom vide', change: newItem(flourId, '') },
    { wrong: 'une liste absente', change: newItem(flourId, 'Farine', otherId) },
    { wrong: 'un identifiant déjà pris', change: newItem() },
  ])('avec $wrong, aucune ne s’écrit', async ({ change }) => {
    await create();

    await expect(recordChanges([newItem(), change])).rejects.toThrow();

    expect(await db.items.count()).toBe(0);
    expect(await db.outbox.count()).toBe(1);
  });

  test('un article supprimé entre-temps n’arrête pas les autres', async () => {
    await create();
    await recordChanges([newItem(), newItem(flourId, 'Farine')]);
    await recordChange({ table: 'items', rowId: milkId, op: 'update', fields: { deletedAt } });

    await recordChanges([checked(), checked(flourId)]);

    expect((await writtenRows()).slice(4)).toEqual([flourId]);
  });

  test('sans modification, la base n’est pas touchée', async () => {
    const transaction = vi.spyOn(db, 'transaction');

    await recordChanges([]);

    expect(transaction).not.toHaveBeenCalled();
  });
});
