import 'fake-indexeddb/auto';
import type { ListRow, PullRequest, PullResponse, PushResponse } from '@frigolo/shared';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { closeLocalDatabase, type LocalDatabase, openLocalDatabase } from '../local-database';
import { recordChange } from '../record-change';
import { applyPullResponse, applyPushResponse } from './apply';

const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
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

function create(rowId = id, name = 'Courses') {
  return recordChange({ table: 'lists', rowId, op: 'create', fields: { name, createdAt } });
}

function update(fields: { name?: string; deletedAt?: string }) {
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields });
}

/** « Courses » connue du serveur, sans rien en attente. */
async function synced(version = 1) {
  await db.lists.add({ id, name: 'Courses', createdAt, deletedAt: null, version });
}

function row(name: string): ListRow {
  return { id, name, createdAt, deletedAt: null };
}

function refusal(
  seq: number,
  reason: PushResponse['refused'][number]['reason'],
  state: ListRow | null,
): PushResponse['refused'][number] {
  return { seq, table: 'lists', rowId: id, reason, row: state };
}

const request: PullRequest = { protocol: 1, accountId: otherId, lists: { [id]: 1 } };

function pulled({ version, name }: { version: number; name: string }): PullResponse {
  return { lists: [{ version, list: row(name) }], removed: [] };
}

const removed: PullResponse = { lists: [], removed: [id] };

test('les entrées jusqu’à lastSeq quittent la file, les suivantes restent', async () => {
  await create();
  await update({ name: 'Marché' });
  await update({ name: 'Primeur' });

  await applyPushResponse(db, { lastSeq: 2, refused: [] });

  expect(await db.outbox.toArray()).toMatchObject([{ seq: 3 }]);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur', version: 0 });
});

test('un refus remet l’état du serveur et laisse un seul message', async () => {
  await create();
  await update({ name: 'Courses' });
  await update({ deletedAt });

  await applyPushResponse(db, {
    lastSeq: 2,
    refused: [refusal(1, 'invalid', null), refusal(2, 'not-found', null)],
  });

  expect(await db.lists.get(id)).toBeUndefined();
  expect(await db.outbox.count()).toBe(0);
  expect(await db.refused.toArray()).toMatchObject([{ label: 'Courses', reason: 'invalid' }]);
});

test('un refus ne touche ni la version ni la modification encore en attente', async () => {
  await synced(3);
  await update({ name: 'Marché' });
  await update({ deletedAt });

  await applyPushResponse(db, { lastSeq: 1, refused: [refusal(1, 'invalid', row('Épicerie'))] });

  expect(await db.lists.get(id)).toEqual({
    id,
    name: 'Épicerie',
    createdAt,
    deletedAt,
    version: 3,
  });
  expect(await db.outbox.toArray()).toMatchObject([{ seq: 2 }]);
  expect(await db.refused.toArray()).toMatchObject([{ label: 'Épicerie', reason: 'invalid' }]);
});

test('la même réponse appliquée deux fois ne laisse qu’un message', async () => {
  await synced();
  await update({ name: 'Marché' });
  const response = { lastSeq: 1, refused: [refusal(1, 'invalid', row('Courses'))] };

  await applyPushResponse(db, response);
  await update({ name: 'Primeur' });
  await applyPushResponse(db, response);

  expect(await db.refused.count()).toBe(1);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur' });
});

test('recevoir ajoute les listes et note l’heure', async () => {
  await applyPullResponse(db, { ...request, lists: {} }, pulled({ version: 4, name: 'Courses' }));

  expect(await db.lists.toArray()).toEqual([{ ...row('Courses'), version: 4 }]);
  expect((await db.device.get('device'))?.pulledAt).toEqual(expect.any(String));
});

test('recevoir garde les modifications en attente', async () => {
  await synced();
  await update({ name: 'Marché' });

  await applyPullResponse(db, request, pulled({ version: 2, name: 'Supermarché' }));

  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché', version: 2 });
  expect(await db.outbox.count()).toBe(1);
});

test('une réponse en retard est ignorée pour la liste qui a changé depuis', async () => {
  await synced(3);
  await create(otherId, 'Bricolage');

  await applyPullResponse(db, request, {
    lists: [
      { version: 2, list: row('Vieux nom') },
      { version: 1, list: { id: otherId, name: 'Jardin', createdAt, deletedAt: null } },
    ],
    removed: [],
  });

  expect(await db.lists.get(id)).toMatchObject({ name: 'Courses', version: 3 });
  expect(await db.lists.get(otherId)).toMatchObject({ version: 1 });
});

test('une liste retirée est effacée', async () => {
  await synced();

  await applyPullResponse(db, request, removed);

  expect(await db.lists.count()).toBe(0);
});

test('une liste retirée avec des modifications en attente reste : l’envoi dira le refus', async () => {
  await synced();
  await update({ name: 'Marché' });

  await applyPullResponse(db, request, removed);

  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché' });
});

test('un retrait en retard est ignoré si la liste a changé depuis', async () => {
  await synced(3);

  await applyPullResponse(db, request, removed);

  expect(await db.lists.count()).toBe(1);
});
