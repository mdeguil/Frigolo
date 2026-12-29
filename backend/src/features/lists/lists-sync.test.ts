import { randomUUID } from 'node:crypto';
import type { PushEntry } from '@frigolo/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../../test/signed-in-user.ts';
import { createDatabase } from '../../db/client.ts';
import { listMembers, lists, listsSync } from './index.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);
const createdAt = '2026-12-29T08:30:00.000Z';
const deletedAt = '2026-12-29T09:00:00.000Z';

let ana: { id: string };
let ben: { id: string };
let listId: string;

beforeEach(async () => {
  ({ user: ana } = await createSignedInUser(auth, 'Ana'));
  ({ user: ben } = await createSignedInUser(auth, 'Ben'));
  listId = randomUUID();
});

afterAll(async () => {
  await database.close();
});

function createEntry(rowId: string, fields: Record<string, unknown> = {}): PushEntry {
  return {
    seq: 1,
    table: 'lists',
    rowId,
    op: 'create',
    fields: { name: 'Courses', createdAt, ...fields },
  };
}

function updateEntry(rowId: string, fields: Record<string, unknown>): PushEntry {
  return { seq: 2, table: 'lists', rowId, op: 'update', fields };
}

function renameEntry(rowId: string, name = 'Marché') {
  return updateEntry(rowId, { name });
}

function apply(user: { id: string }, entry: PushEntry) {
  return db.transaction((tx) => listsSync.apply(tx, user.id, entry));
}

function read(user: { id: string }, rowId: string) {
  return db.transaction((tx) => listsSync.read(tx, user.id, rowId));
}

function listIds(user: { id: string }, entries: PushEntry[]) {
  return db.transaction((tx) => listsSync.listIds(tx, user.id, entries));
}

async function storedList(id: string) {
  const [row] = await db.select().from(lists).where(eq(lists.id, id));
  return row;
}

function storedMembers(id: string) {
  return db.select().from(listMembers).where(eq(listMembers.listId, id));
}

describe('création', () => {
  test('crée la liste, dont Ana est propriétaire et seule membre', async () => {
    expect(await apply(ana, createEntry(listId, { name: '  Courses ' }))).toBeUndefined();

    expect(await storedList(listId)).toEqual({
      id: listId,
      ownerId: ana.id,
      name: 'Courses',
      createdAt: new Date(createdAt),
      deletedAt: null,
      version: 1,
      rowVersion: 1,
    });
    expect(await storedMembers(listId)).toMatchObject([{ userId: ana.id }]);
  });

  test.each(['Ana', 'Ben'])('refuse un identifiant déjà pris, repris par %s', async (name) => {
    await apply(ana, createEntry(listId));
    const before = await storedList(listId);

    const again = await apply(name === 'Ana' ? ana : ben, createEntry(listId, { name: 'Autre' }));

    expect(again).toBe('already-exists');
    expect(await storedList(listId)).toEqual(before);
    expect(await storedMembers(listId)).toMatchObject([{ userId: ana.id }]);
  });
});

describe('modification', () => {
  beforeEach(async () => {
    await apply(ana, createEntry(listId));
  });

  test('renomme la liste et augmente ses versions', async () => {
    expect(await apply(ana, renameEntry(listId))).toBeUndefined();
    expect(await storedList(listId)).toMatchObject({ name: 'Marché', version: 2, rowVersion: 2 });
  });

  test('supprime la liste en gardant la ligne', async () => {
    expect(await apply(ana, updateEntry(listId, { deletedAt }))).toBeUndefined();
    expect(await storedList(listId)).toMatchObject({
      name: 'Courses',
      deletedAt: new Date(deletedAt),
      version: 2,
      rowVersion: 2,
    });
  });

  test('ignore le changement d’une liste supprimée', async () => {
    await apply(ana, updateEntry(listId, { deletedAt }));
    const before = await storedList(listId);

    expect(await apply(ana, renameEntry(listId))).toBeUndefined();

    expect(await storedList(listId)).toEqual(before);
  });

  test.each([{ name: 'Pirate' }, { deletedAt }])(
    'refuse à Ben de changer la liste d’Ana : %o',
    async (fields) => {
      const before = await storedList(listId);

      expect(await apply(ben, updateEntry(listId, fields))).toBe('not-found');

      expect(await storedList(listId)).toEqual(before);
    },
  );

  test('refuse de renommer une liste inconnue', async () => {
    const unknown = randomUUID();
    expect(await apply(ana, renameEntry(unknown))).toBe('not-found');
    expect(await storedList(unknown)).toBeUndefined();
  });
});

const badNames = [
  ['vide', '   '],
  ['de 201 caractères', 'a'.repeat(201)],
  ['avec un caractère nul', 'Cour\u0000ses'],
] as const;

describe('entrée invalide', () => {
  test.each(badNames)('refuse de créer avec un nom %s', async (_case, name) => {
    expect(await apply(ana, createEntry(listId, { name }))).toBe('invalid');
    expect(await storedList(listId)).toBeUndefined();
  });

  test.each([
    ['un champ inconnu', { ownerId: randomUUID() }],
    ['une date illisible', { createdAt: 'hier' }],
    ['une date que PostgreSQL ne stocke pas', { createdAt: '0000-01-01T00:00:00Z' }],
  ])('refuse de créer avec %s', async (_case, fields) => {
    expect(await apply(ana, createEntry(listId, fields))).toBe('invalid');
    expect(await storedList(listId)).toBeUndefined();
  });

  test.each([
    ...badNames.map(([label, name]) => [`un nom ${label}`, { name }] as const),
    ['un champ inconnu', { name: 'Marché', version: 9 }] as const,
    ['aucun champ', {}] as const,
    ['une date que PostgreSQL ne stocke pas', { deletedAt: '0000-01-01T00:00:00Z' }] as const,
  ])('refuse de modifier avec %s', async (_case, fields) => {
    await apply(ana, createEntry(listId));
    const before = await storedList(listId);

    expect(await apply(ana, updateEntry(listId, fields))).toBe('invalid');

    expect(await storedList(listId)).toEqual(before);
  });

  test('accepte un nom de 200 caractères', async () => {
    expect(await apply(ana, createEntry(listId, { name: 'a'.repeat(200) }))).toBeUndefined();
  });
});

describe('lecture', () => {
  beforeEach(async () => {
    await apply(ana, createEntry(listId));
  });

  test('rend la ligne à Ana, même supprimée', async () => {
    expect(await read(ana, listId)).toEqual({
      id: listId,
      name: 'Courses',
      createdAt,
      deletedAt: null,
    });

    await apply(ana, updateEntry(listId, { deletedAt }));

    expect(await read(ana, listId)).toMatchObject({ deletedAt });
  });

  test("ne montre pas la liste d'Ana à Ben", async () => {
    expect(await read(ben, listId)).toBeNull();
    expect(await listIds(ben, [renameEntry(listId)])).toEqual([]);
  });

  test('donne les listes à verrouiller : existantes, à Ana, touchées par ces entrées', async () => {
    const other = randomUUID();
    await apply(ana, createEntry(other));

    const ids = await listIds(ana, [
      renameEntry(listId),
      renameEntry(listId),
      createEntry(randomUUID()),
      { ...renameEntry(other), table: 'inconnue' },
    ]);

    expect(ids).toEqual([listId]);
  });
});
