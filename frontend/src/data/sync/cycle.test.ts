import 'fake-indexeddb/auto';
import type { ListRow, PushRequest } from '@frigolo/shared';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFakeSyncServer, hold } from '../../../test/fake-sync-server';
import {
  closeLocalDatabase,
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  type OutboxEntry,
  openLocalDatabase,
} from '../local-database';
import { recordChange } from '../record-change';
import { runCycle } from './cycle';

const accountId = '6f1c0c3e-5b0a-4a53-9d2e-2f6f0d1a7b11';
const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const createdAt = '2026-12-29T10:00:00.000Z';
const deletedAt = '2026-12-29T11:00:00.000Z';

let db: LocalDatabase;
let server: ReturnType<typeof createFakeSyncServer>;

beforeEach(() => {
  server = createFakeSyncServer();
  vi.stubGlobal('fetch', server.fetch);
  db = openLocalDatabase(accountId);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  closeLocalDatabase();
  await Dexie.delete(db.name);
});

const run = () => runCycle(db, accountId);
const failWith = (status: number) => Response.json({ error: 'raison' }, { status });

function create(rowId: string = crypto.randomUUID()) {
  return recordChange({
    table: 'lists',
    rowId,
    op: 'create',
    fields: { name: 'Courses', createdAt },
  });
}

function row(changes: Partial<ListRow> = {}): ListRow {
  return { id, name: 'Courses', createdAt, deletedAt: null, ...changes };
}

const entry = (seq: number): OutboxEntry => ({
  seq,
  table: 'lists',
  rowId: crypto.randomUUID(),
  op: 'update',
  fields: { name: 'Courses' },
});
const fill = (count: number) =>
  db.outbox.bulkAdd(Array.from({ length: count }, (_, index) => entry(index + 1)));

const seqs = (request: PushRequest | undefined) => request?.entries.map(({ seq }) => seq);
const pendingSeqs = () => db.outbox.toCollection().primaryKeys();
const device = async () => (await db.device.get('device')) ?? expect.fail('Pas d’appareil');

describe('envoyer', () => {
  test('vide la file par lots de 100, puis reçoit', async () => {
    await fill(250);
    const { clientId } = await device();

    expect(await run()).toBe('done');

    expect(server.routes).toEqual(['push', 'push', 'push', 'pull']);
    expect(server.pushes.map(({ entries }) => entries.length)).toEqual([100, 100, 50]);
    expect(server.pushes.flatMap(seqs)).toEqual(Array.from({ length: 250 }, (_, n) => n + 1));
    for (const request of server.pushes) {
      expect(request).toMatchObject({ protocol: 1, accountId, clientId });
    }
    expect(await db.outbox.count()).toBe(0);
  });

  test('sans rien en attente, reçoit seulement', async () => {
    expect(await run()).toBe('done');

    expect(server.routes).toEqual(['pull']);
  });

  test('une écriture pendant l’envoi part avant la réception', async () => {
    await create();
    const answer = hold({ lastSeq: 1, refused: [] });
    vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
    const cycle = run();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));

    await create();
    answer.arrive();

    expect(await cycle).toBe('done');
    expect(server.routes).toEqual(['push', 'push', 'pull']);
    expect(server.pushes.map(seqs)).toEqual([[1], [2]]);
  });

  test('le deuxième lot échoue : le premier est parti, le reste attend, rien n’est reçu', async () => {
    await fill(150);
    const { onPush } = server;
    vi.spyOn(server, 'onPush').mockImplementationOnce(onPush).mockReturnValue(failWith(502));

    expect(await run()).toBe('unreachable');

    expect(server.routes).toEqual(['push', 'push']);
    expect(await pendingSeqs()).toEqual(Array.from({ length: 50 }, (_, n) => n + 101));
  });

  test('un accusé de réception qui n’avance pas ne tourne pas en boucle', async () => {
    await fill(3);
    await db.outbox.delete(1);
    vi.spyOn(server, 'onPush').mockReturnValue({ lastSeq: 1, refused: [] });

    expect(await run()).toBe('failed');

    expect(server.routes).toEqual(['push']);
    expect(await pendingSeqs()).toEqual([2, 3]);
  });

  test('un accusé de réception partiel : le reste repart', async () => {
    await fill(3);
    vi.spyOn(server, 'onPush').mockReturnValueOnce({ lastSeq: 2, refused: [] });

    expect(await run()).toBe('done');

    expect(server.pushes.map(seqs)).toEqual([[1, 2, 3], [3]]);
  });

  test('un refus est appliqué', async () => {
    await create(id);
    vi.spyOn(server, 'onPush').mockReturnValue({
      lastSeq: 1,
      refused: [{ seq: 1, table: 'lists', rowId: id, reason: 'invalid', row: null }],
    });

    expect(await run()).toBe('done');

    expect(await db.refused.toArray()).toMatchObject([{ label: 'Courses', reason: 'invalid' }]);
    expect(await db.lists.count()).toBe(0);
  });
});

describe('base restaurée d’une ancienne copie', () => {
  test('la file repart en entier sous un nouvel identifiant d’appareil', async () => {
    await create(id);
    const { clientId } = await device();
    // Le serveur a déjà vu 10 modifications de cet appareil : il a ignoré celle-ci.
    const answer = hold({
      lastSeq: 10,
      refused: [{ seq: 1, table: 'lists', rowId: id, reason: 'invalid' as const, row: null }],
    });
    vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
    const cycle = run();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    await create(otherId);
    answer.arrive();

    expect(await cycle).toBe('done');

    expect(server.routes).toEqual(['push', 'push', 'pull']);
    expect(server.pushes.map(seqs)).toEqual([[1], [1, 2]]);
    const renewed = (await device()).clientId;
    expect(renewed).not.toBe(clientId);
    expect(server.pushes.map((request) => request.clientId)).toEqual([clientId, renewed]);
    // Rien de la première réponse n'est appliqué.
    expect(await db.refused.count()).toBe(0);
    expect(await db.lists.count()).toBe(2);
  });

  test('une seule fois par cycle', async () => {
    await create();
    vi.spyOn(server, 'onPush').mockReturnValue({ lastSeq: 10, refused: [] });

    expect(await run()).toBe('failed');

    expect(server.routes).toEqual(['push', 'push']);
    expect(await db.outbox.count()).toBe(1);
  });
});

describe('recevoir', () => {
  test('annonce la version de chaque liste, même jamais reçue', async () => {
    await db.lists.bulkAdd([
      { ...row(), version: 3 },
      { ...row({ id: otherId }), version: 0 },
    ]);

    await run();

    expect(server.pulls).toEqual([{ protocol: 1, accountId, lists: { [id]: 3, [otherId]: 0 } }]);
  });

  test('n’annonce pas une liste créée juste après le dernier envoi', async () => {
    await db.lists.add({ ...row(), version: 3 });
    // La file vient d'être lue vide : la transaction suivante lit les versions.
    const transaction = db.transaction.bind(db) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(db, 'transaction').mockImplementationOnce((async (...args: unknown[]) => {
      await create(otherId);
      await recordChange({ table: 'lists', rowId: id, op: 'update', fields: { name: 'Marché' } });
      return transaction(...args);
    }) as unknown as typeof db.transaction);

    expect(await run()).toBe('done');

    expect(server.routes).toEqual(['pull']);
    expect(server.pulls[0]?.lists).toEqual({ [id]: 3 });
    expect(await db.outbox.count()).toBe(2);
  });

  test('une liste créée ici, envoyée, puis supprimée ailleurs disparaît', async () => {
    await create(id);
    vi.spyOn(server, 'onPull').mockReturnValue({
      lists: [{ version: 2, list: row({ deletedAt }) }],
      removed: [],
    });

    await run();

    expect(server.pulls[0]?.lists).toEqual({ [id]: 0 });
    expect(await db.lists.get(id)).toMatchObject({ deletedAt, version: 2 });
  });

  test('un échec laisse les listes telles quelles', async () => {
    await db.lists.add({ ...row(), version: 3 });
    vi.spyOn(server, 'onPull').mockReturnValue(failWith(500));

    expect(await run()).toBe('failed');

    expect(await db.lists.toArray()).toEqual([{ ...row(), version: 3 }]);
    expect((await device()).pulledAt).toBeNull();
  });
});

test('deux cycles demandés en même temps passent l’un après l’autre', async () => {
  await create();
  const received = hold({ lists: [{ version: 1, list: row() }], removed: [] });
  vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);

  const cycles = Promise.all([run(), run()]);
  await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(server.routes).toEqual(['push', 'pull']);
  received.arrive();

  expect(await cycles).toEqual(['done', 'done']);
  expect(server.routes).toEqual(['push', 'pull', 'pull']);
  // Le second a lu ce que le premier a reçu.
  expect(server.pulls[1]?.lists).toMatchObject({ [id]: 1 });
});

describe('l’état affiché', () => {
  test.each([
    { answer: 'une réponse', response: { lists: [], removed: [] }, link: 'idle' },
    { answer: 'un statut 502', response: failWith(502), link: 'unreachable' },
    { answer: 'un statut 500', response: failWith(500), link: 'failed' },
    { answer: 'un statut 401', response: failWith(401), link: 'signed-out' },
    { answer: 'un statut 409', response: failWith(409), link: 'signed-out' },
    { answer: 'un statut 426', response: failWith(426), link: 'update-required' },
  ])('« syncing » pendant le cycle, puis « $link » après $answer', async ({ response, link }) => {
    const { answer, arrive } = hold(response);
    vi.spyOn(server, 'onPull').mockReturnValue(answer);
    const cycle = run();
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
    expect((await device()).link).toBe('syncing');

    arrive();
    await cycle;

    expect((await device()).link).toBe(link);
  });

  test('s’il ne s’enregistre pas, la file part quand même', async () => {
    await create();
    vi.spyOn(db.device, 'update').mockImplementationOnce(() =>
      Dexie.Promise.reject(new DOMException('Disque plein', 'QuotaExceededError')),
    );

    expect(await run()).toBe('done');

    expect(await db.outbox.count()).toBe(0);
  });
});

test('une réponse impossible à enregistrer : la file est gardée', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await create();
  db.outbox.hook('deleting', () => {
    throw new Error('disque plein');
  });

  expect(await run()).toBe('failed');

  expect(server.routes).toEqual(['push']);
  expect(await db.outbox.count()).toBe(1);
  expect((await device()).link).toBe('failed');
  expect(log).toHaveBeenCalledOnce();
});

describe('la base est effacée pendant l’envoi', () => {
  const closed = expect.objectContaining({ name: 'DatabaseClosedError' });

  async function eraseDuringPush() {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await create();
    const { answer, arrive } = hold({ lastSeq: 1, refused: [] });
    vi.spyOn(server, 'onPush').mockReturnValueOnce(answer);
    const cycle = run();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    await eraseLocalDatabase(accountId, NO_LIMIT);
    return { log, cycle, arrive };
  }

  test('le cycle s’arrête sans message et ne la recrée pas', async () => {
    const { log, cycle, arrive } = await eraseDuringPush();

    arrive();

    await expect(cycle).rejects.toThrow(closed);
    expect(await Dexie.getDatabaseNames()).toEqual([]);
    expect(server.routes).toEqual(['push']);
    expect(log).not.toHaveBeenCalled();
  });

  test('puis rouverte : l’ancienne réponse ne retire rien de la nouvelle file', async () => {
    const { cycle, arrive } = await eraseDuringPush();
    const reopened = openLocalDatabase(accountId);
    await create();

    arrive();

    await expect(cycle).rejects.toThrow(closed);
    expect(await reopened.outbox.toCollection().primaryKeys()).toEqual([1]);
  });
});
