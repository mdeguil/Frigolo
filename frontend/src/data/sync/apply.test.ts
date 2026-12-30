import 'fake-indexeddb/auto';
import {
  type ListRow,
  type PullRequest,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  SYNC_PROTOCOL,
} from '@frigolo/shared';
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

/** L'envoi de tout ce qui attend dans la file. */
async function send(): Promise<PushRequest> {
  const entries = await db.outbox.toArray();
  return { protocol: SYNC_PROTOCOL, accountId: otherId, clientId: db.clientId, entries };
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

const request: PullRequest = { protocol: SYNC_PROTOCOL, accountId: otherId, lists: { [id]: 1 } };

function pulled({ version, name }: { version: number; name: string }): PullResponse {
  return { lists: [{ version, complete: false, list: row(name), items: [] }], removed: [] };
}

const removed: PullResponse = { lists: [], removed: [id] };

test('les entrées jusqu’à lastSeq quittent la file, les suivantes restent', async () => {
  await create();
  await update({ name: 'Marché' });
  await update({ name: 'Primeur' });

  await applyPushResponse(db, await send(), { lastSeq: 2, refused: [] });

  expect(await db.outbox.toArray()).toMatchObject([{ seq: 3 }]);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur', version: 0 });
});

test('un refus remet l’état du serveur et laisse un seul message', async () => {
  await create();
  await update({ name: 'Courses' });
  await update({ deletedAt });

  await applyPushResponse(db, await send(), {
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

  await applyPushResponse(db, await send(), {
    lastSeq: 1,
    refused: [refusal(1, 'invalid', row('Épicerie'))],
  });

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
  const sent = await send();
  const response = { lastSeq: 1, refused: [refusal(1, 'invalid', row('Courses'))] };

  await applyPushResponse(db, sent, response);
  await update({ name: 'Primeur' });
  await applyPushResponse(db, sent, response);

  expect(await db.refused.count()).toBe(1);
  expect(await db.lists.get(id)).toMatchObject({ name: 'Primeur' });
});

test('ce qui ne faisait pas partie de l’envoi n’est pas touché', async () => {
  await create();
  await create(otherId, 'Bricolage');
  const both = await send();
  const response = { lastSeq: 2, refused: [refusal(1, 'invalid', null)] };

  // Les mêmes numéros, redonnés par une autre ouverture de la base.
  await applyPushResponse(db, { ...both, clientId: crypto.randomUUID() }, response);
  expect(await db.outbox.count()).toBe(2);

  // Une entrée ajoutée depuis l'envoi.
  await applyPushResponse(db, { ...both, entries: both.entries.slice(1) }, response);
  expect(await db.outbox.toArray()).toMatchObject([{ seq: 1 }]);

  expect(await db.refused.count()).toBe(0);
  expect(await db.lists.count()).toBe(2);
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
      { version: 2, complete: false, list: row('Vieux nom'), items: [] },
      {
        version: 1,
        complete: true,
        list: { id: otherId, name: 'Jardin', createdAt, deletedAt: null },
        items: [],
      },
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
