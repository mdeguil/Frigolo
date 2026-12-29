/** Les limites des messages de `shared/`, qui n'a pas de tests à lui. */
import { randomUUID } from 'node:crypto';
import {
  listCreateSchema,
  listUpdateSchema,
  MAX_PUSH_ENTRIES,
  pushEntrySchema,
  pushRequestSchema,
} from '@frigolo/shared';
import { expect, test } from 'vitest';

function request(seqs: number[]) {
  return {
    protocol: 1,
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
