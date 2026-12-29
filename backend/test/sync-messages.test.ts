/** Les limites des messages de `shared/`, qui n'a pas de tests à lui. */
import { randomUUID } from 'node:crypto';
import { listUpdateSchema, MAX_PUSH_ENTRIES, pushRequestSchema } from '@frigolo/shared';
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
