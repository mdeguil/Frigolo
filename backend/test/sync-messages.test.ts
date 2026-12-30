/** Les limites des messages de `shared/`, qui n'a pas de tests à lui. */
import { randomUUID } from 'node:crypto';
import {
  itemCreateSchema,
  itemNameSchema,
  itemQuantitySchema,
  itemRowSchema,
  itemUpdateSchema,
  listCreateSchema,
  listUpdateSchema,
  MAX_PUSH_ENTRIES,
  pushEntrySchema,
  pushRequestSchema,
  pushResponseSchema,
  SYNC_PROTOCOL,
} from '@frigolo/shared';
import { expect, test } from 'vitest';

function request(seqs: number[]) {
  return {
    protocol: SYNC_PROTOCOL,
    accountId: randomUUID(),
    clientId: randomUUID(),
    entries: seqs.map((seq) => ({
      seq,
      table: 'lists',
      rowId: randomUUID(),
      op: 'update',
      fields: {},
    })),
  };
}

function seqs(length: number) {
  return Array.from({ length }, (_, index) => index + 1);
}

function accepts(message: unknown) {
  return pushRequestSchema.safeParse(message).success;
}

test(`un envoi porte de 1 à ${MAX_PUSH_ENTRIES} entrées`, () => {
  expect(accepts(request([]))).toBe(false);
  expect(accepts(request(seqs(1)))).toBe(true);
  expect(accepts(request(seqs(MAX_PUSH_ENTRIES)))).toBe(true);
  expect(accepts(request(seqs(MAX_PUSH_ENTRIES + 1)))).toBe(false);
});

test('les numéros d’un envoi sont strictement croissants', () => {
  expect(accepts(request([1, 5]))).toBe(true);
  expect(accepts(request([2, 2]))).toBe(false);
  expect(accepts(request([2, 1]))).toBe(false);
});

test('un identifiant qui n’est pas un UUID rend l’envoi illisible', () => {
  const message = request([1]);
  const entry = { ...message.entries[0], rowId: 'liste' };
  expect(accepts({ ...message, entries: [entry] })).toBe(false);
});

test('une modification ne porte pas de champ `undefined`', () => {
  expect(listUpdateSchema.safeParse({ name: 'Marché' }).success).toBe(true);
  expect(listUpdateSchema.safeParse({ name: 'Marché', deletedAt: undefined }).success).toBe(false);
});

// Un refus retient le nom de la table en `jsonb`, qui ne stocke pas tous les textes.
test('le nom d’une table est un nom simple', () => {
  const [entry] = request([1]).entries;
  const acceptsTable = (table: string) => pushEntrySchema.safeParse({ ...entry, table }).success;

  expect(acceptsTable('table_inconnue')).toBe(true);
  expect(acceptsTable('a'.repeat(50))).toBe(true);
  for (const table of ['', 'a'.repeat(51), 'li\u0000sts', 'lists\ud800', 'Lists', 'lists ']) {
    expect(acceptsTable(table)).toBe(false);
  }
});

// Avant l'an 100, la date relue dans la base n'est plus la même.
test('une date dont l’année commence par 00 est refusée', () => {
  const acceptsDate = (createdAt: string) =>
    listCreateSchema.safeParse({ name: 'Courses', createdAt }).success;

  expect(acceptsDate('0100-01-01T00:00:00Z')).toBe(true);
  expect(acceptsDate('0099-12-31T00:00:00Z')).toBe(false);
  expect(acceptsDate('0001-01-01T00:00:00Z')).toBe(false);
});

test('une quantité a de 0 à 50 caractères, sans les espaces de bord', () => {
  const acceptsQuantity = (quantity: string) => itemQuantitySchema.safeParse(quantity).success;

  expect(acceptsQuantity('')).toBe(true);
  expect(acceptsQuantity('a'.repeat(50))).toBe(true);
  expect(acceptsQuantity('a'.repeat(51))).toBe(false);
  expect(itemQuantitySchema.parse(` ${'a'.repeat(50)} `)).toBe('a'.repeat(50));
});

test('le caractère nul est refusé dans le nom et la quantité d’un article', () => {
  expect(itemNameSchema.safeParse('La\u0000it').success).toBe(false);
  expect(itemQuantitySchema.safeParse('2\u0000L').success).toBe(false);
});

test('une modification d’article porte au moins un champ permis', () => {
  const acceptsUpdate = (fields: unknown) => itemUpdateSchema.safeParse(fields).success;

  expect(acceptsUpdate({ inCart: false })).toBe(true);
  expect(acceptsUpdate({ quantity: '' })).toBe(true);
  expect(acceptsUpdate({})).toBe(false);
  expect(acceptsUpdate({ listId: randomUUID() })).toBe(false);
  expect(acceptsUpdate({ inCart: undefined })).toBe(false);
});

test('la ligne d’un refus a la forme de sa table', () => {
  const createdAt = '2026-12-29T08:30:00.000Z';
  const list = { id: randomUUID(), name: 'Courses', createdAt, deletedAt: null };
  const item = { ...list, listId: randomUUID(), name: 'Lait', quantity: '1 L', inCart: false };
  const acceptsRefusal = (table: string, row: unknown) =>
    pushResponseSchema.safeParse({
      lastSeq: 1,
      refused: [{ seq: 1, table, rowId: randomUUID(), reason: 'list-deleted', row }],
    }).success;

  expect(itemRowSchema.parse(item)).toEqual(item);
  expect(acceptsRefusal('lists', list)).toBe(true);
  expect(acceptsRefusal('items', item)).toBe(true);
  expect(acceptsRefusal('items', null)).toBe(true);
  expect(acceptsRefusal('items', list)).toBe(false);
  expect(acceptsRefusal('inconnue', null)).toBe(true);
  expect(acceptsRefusal('inconnue', list)).toBe(false);
});

// Le serveur refuse une requête de plus de 256 Ko.
test(`${MAX_PUSH_ENTRIES} créations d’articles au plus lourd tiennent dans un envoi`, () => {
  // Chaque caractère `\u0001` prend six octets en JSON.
  const fields = {
    listId: randomUUID(),
    name: '\u0001'.repeat(200),
    quantity: '\u0001'.repeat(50),
    createdAt: '2026-12-29T08:30:00.000Z',
  };
  expect(itemCreateSchema.parse(fields)).toEqual(fields);

  const message = request(seqs(MAX_PUSH_ENTRIES));
  const entries = message.entries.map((entry) => ({
    ...entry,
    table: 'items',
    op: 'create',
    fields,
  }));

  expect(accepts({ ...message, entries })).toBe(true);
  expect(Buffer.byteLength(JSON.stringify({ ...message, entries }))).toBeLessThan(256 * 1024);
});
