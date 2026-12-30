import { randomUUID } from 'node:crypto';
import type { PushEntry } from '@frigolo/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../../test/signed-in-user.ts';
import { createDatabase } from '../../db/client.ts';
import { lists, listsSync } from '../lists/index.ts';
import { items, itemsSync } from './index.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);
const createdAt = '2026-12-29T08:30:00.000Z';
const deletedAt = '2026-12-29T09:00:00.000Z';

let ana: { id: string };
let ben: { id: string };
let listId: string;
let itemId: string;

beforeEach(async () => {
  ({ user: ana } = await createSignedInUser(auth, 'Ana'));
  ({ user: ben } = await createSignedInUser(auth, 'Ben'));
  listId = randomUUID();
  itemId = randomUUID();
  await applyList(ana, 'create', listId, { name: 'Courses', createdAt });
});

afterAll(async () => {
  await database.close();
});

function applyList(
  user: { id: string },
  op: PushEntry['op'],
  rowId: string,
  fields: Record<string, unknown>,
) {
  return db.transaction((tx) =>
    listsSync.apply(tx, user.id, { seq: 1, table: 'lists', rowId, op, fields }),
  );
}

function deleteList() {
  return applyList(ana, 'update', listId, { deletedAt });
}

function createEntry(rowId: string, fields: Record<string, unknown> = {}): PushEntry {
  return {
    seq: 1,
    table: 'items',
    rowId,
    op: 'create',
    fields: { listId, name: 'Lait', quantity: '2', createdAt, ...fields },
  };
}

function updateEntry(rowId: string, fields: Record<string, unknown>): PushEntry {
  return { seq: 2, table: 'items', rowId, op: 'update', fields };
}

function apply(user: { id: string }, entry: PushEntry) {
  return db.transaction((tx) => itemsSync.apply(tx, user.id, entry));
}

function read(user: { id: string }, rowId: string) {
  return db.transaction((tx) => itemsSync.read(tx, user.id, rowId));
}

function listIds(user: { id: string }, entries: PushEntry[]) {
  return db.transaction((tx) => itemsSync.listIds(tx, user.id, entries));
}

async function storedItem(id: string) {
  const [row] = await db.select().from(items).where(eq(items.id, id));
  return row;
}

async function versionOf(id: string) {
  const [row] = await db.select().from(lists).where(eq(lists.id, id));
  return row?.version;
}

describe('création', () => {
  test('ajoute l’article à la liste, dont la version augmente', async () => {
    expect(await apply(ana, createEntry(itemId, { name: '  Lait ', quantity: ' 2 ' }))).toBe(
      undefined,
    );

    expect(await storedItem(itemId)).toEqual({
      id: itemId,
      listId,
      name: 'Lait',
      quantity: '2',
      inCart: false,
      createdAt: new Date(createdAt),
      deletedAt: null,
      rowVersion: 2,
    });
    expect(await versionOf(listId)).toBe(2);
  });

  test.each(['de Ben', 'inconnue'])('refuse une liste %s', async (kind) => {
    const other = randomUUID();
    if (kind === 'de Ben') await applyList(ben, 'create', other, { name: 'Secret', createdAt });

    expect(await apply(ana, createEntry(itemId, { listId: other }))).toBe('not-found');

    expect(await storedItem(itemId)).toBeUndefined();
    expect(await versionOf(other)).toBe(kind === 'de Ben' ? 1 : undefined);
  });

  test('refuse à Ben d’ajouter dans la liste d’Ana', async () => {
    expect(await apply(ben, createEntry(itemId))).toBe('not-found');

    expect(await storedItem(itemId)).toBeUndefined();
    expect(await versionOf(listId)).toBe(1);
  });

  test('refuse une liste supprimée', async () => {
    await deleteList();

    expect(await apply(ana, createEntry(itemId))).toBe('list-deleted');

    expect(await storedItem(itemId)).toBeUndefined();
    expect(await versionOf(listId)).toBe(2);
  });

  test('ne dit pas à Ben que la liste d’Ana est supprimée', async () => {
    await deleteList();

    expect(await apply(ben, createEntry(itemId))).toBe('not-found');
  });

  test('dit que la liste est supprimée avant de dire que l’identifiant est pris', async () => {
    await apply(ana, createEntry(itemId));
    await deleteList();
    const before = await storedItem(itemId);

    expect(await apply(ana, createEntry(itemId, { name: 'Autre' }))).toBe('list-deleted');

    expect(await storedItem(itemId)).toEqual(before);
    expect(await versionOf(listId)).toBe(3);
  });

  test.each(['Ana', 'Ben'])('refuse un identifiant déjà pris, repris par %s', async (name) => {
    await apply(ana, createEntry(itemId));
    const before = await storedItem(itemId);
    const user = name === 'Ana' ? ana : ben;
    const target = randomUUID();
    await applyList(user, 'create', target, { name: 'Marché', createdAt });

    const again = await apply(user, createEntry(itemId, { listId: target, name: 'Autre' }));

    expect(again).toBe('already-exists');
    expect(await storedItem(itemId)).toEqual(before);
    expect(await versionOf(target)).toBe(1);
  });
});

describe('modification', () => {
  beforeEach(async () => {
    await apply(ana, createEntry(itemId));
  });

  test.each([
    [{ name: ' Beurre ' }, { name: 'Beurre' }],
    [{ quantity: '' }, { quantity: '' }],
    [{ inCart: true }, { inCart: true }],
    [{ deletedAt }, { deletedAt: new Date(deletedAt) }],
  ])('change seulement les champs envoyés : %o', async (fields, changed) => {
    const before = await storedItem(itemId);

    expect(await apply(ana, updateEntry(itemId, fields))).toBeUndefined();

    expect(await storedItem(itemId)).toEqual({ ...before, ...changed, rowVersion: 3 });
    expect(await versionOf(listId)).toBe(3);
  });

  test.each([{ name: 'Pirate' }, { inCart: true }, { deletedAt }])(
    'refuse à Ben de changer un article d’Ana : %o',
    async (fields) => {
      const before = await storedItem(itemId);

      expect(await apply(ben, updateEntry(itemId, fields))).toBe('not-found');

      expect(await storedItem(itemId)).toEqual(before);
      expect(await versionOf(listId)).toBe(2);
    },
  );

  test('refuse un article inconnu', async () => {
    expect(await apply(ana, updateEntry(randomUUID(), { inCart: true }))).toBe('not-found');
    expect(await versionOf(listId)).toBe(2);
  });

  test.each(['article', 'liste'])('ignore le changement quand l’%s est supprimé', async (what) => {
    if (what === 'article') await apply(ana, updateEntry(itemId, { deletedAt }));
    else await deleteList();
    const before = await storedItem(itemId);
    const version = await versionOf(listId);

    expect(await apply(ana, updateEntry(itemId, { name: 'Beurre' }))).toBeUndefined();

    expect(await storedItem(itemId)).toEqual(before);
    expect(await versionOf(listId)).toBe(version);
  });
});

describe('entrée invalide', () => {
  test.each([
    ['un nom vide', { name: '   ' }],
    ['un nom de 201 caractères', { name: 'a'.repeat(201) }],
    ['un nom avec un caractère nul', { name: 'La\u0000it' }],
    ['une quantité de 51 caractères', { quantity: 'a'.repeat(51) }],
    ['une quantité avec un caractère nul', { quantity: '\u0000' }],
    ['un listId illisible', { listId: 'courses' }],
    ['un champ inconnu', { inCart: true }],
    ['une date illisible', { createdAt: 'hier' }],
  ])('refuse de créer avec %s', async (_case, fields) => {
    expect(await apply(ana, createEntry(itemId, fields))).toBe('invalid');

    expect(await storedItem(itemId)).toBeUndefined();
    expect(await versionOf(listId)).toBe(1);
  });

  test.each([
    ['un listId', { name: 'Beurre', listId: randomUUID() }],
    ['un champ inconnu', { name: 'Beurre', rowVersion: 9 }],
    ['aucun champ', {}],
    ['un nom vide', { name: ' ' }],
    ['une quantité de 51 caractères', { quantity: 'a'.repeat(51) }],
    ['un cochage qui n’est pas un booléen', { inCart: 'oui' }],
  ])('refuse de modifier avec %s', async (_case, fields) => {
    await apply(ana, createEntry(itemId));
    const before = await storedItem(itemId);

    expect(await apply(ana, updateEntry(itemId, fields))).toBe('invalid');

    expect(await storedItem(itemId)).toEqual(before);
    expect(await versionOf(listId)).toBe(2);
  });

  test('accepte un nom de 200 caractères, une quantité de 50 ou vide', async () => {
    const full = { name: 'a'.repeat(200), quantity: 'b'.repeat(50) };
    expect(await apply(ana, createEntry(itemId, full))).toBeUndefined();
    expect(await apply(ana, createEntry(randomUUID(), { quantity: '' }))).toBeUndefined();
  });
});

describe('lecture', () => {
  beforeEach(async () => {
    await apply(ana, createEntry(itemId));
  });

  test('rend la ligne à Ana, même supprimée, et jamais à Ben', async () => {
    const row = {
      id: itemId,
      listId,
      name: 'Lait',
      quantity: '2',
      inCart: false,
      createdAt,
      deletedAt: null,
    };
    expect(await read(ana, itemId)).toEqual(row);
    expect(await read(ben, itemId)).toBeNull();

    await apply(ana, updateEntry(itemId, { deletedAt }));

    expect(await read(ana, itemId)).toEqual({ ...row, deletedAt });
    expect(await read(ben, itemId)).toBeNull();
  });

  test('ne rend rien d’une liste supprimée', async () => {
    await deleteList();

    expect(await read(ana, itemId)).toBeNull();
  });
});

describe('listes à verrouiller', () => {
  beforeEach(async () => {
    await apply(ana, createEntry(itemId));
  });

  test('donne la liste d’une création et celle d’un article existant', async () => {
    const other = randomUUID();
    await applyList(ana, 'create', other, { name: 'Marché', createdAt });

    expect(await listIds(ana, [updateEntry(itemId, { inCart: true })])).toEqual([listId]);
    expect(await listIds(ana, [createEntry(randomUUID(), { listId: other })])).toEqual([other]);
  });

  test('ne donne à Ben aucune liste d’Ana', async () => {
    const entries = [createEntry(randomUUID()), updateEntry(itemId, { inCart: true })];

    expect(await listIds(ana, entries)).toEqual([listId]);
    expect(await listIds(ben, entries)).toEqual([]);
  });

  test('ignore un listId illisible et les autres tables', async () => {
    expect(
      await listIds(ana, [
        createEntry(randomUUID(), { listId: 'courses' }),
        createEntry(randomUUID(), { listId: 12 }),
        { ...updateEntry(itemId, { inCart: true }), table: 'lists' },
        { ...createEntry(randomUUID()), table: 'inconnue' },
      ]),
    ).toEqual([]);
  });
});
