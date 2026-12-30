import 'fake-indexeddb/auto';
import { type ListRow, type PushRequest, SYNC_PROTOCOL } from '@frigolo/shared';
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

function create(rowId: string = crypto.randomUUID(), name = 'Courses') {
  return recordChange({ table: 'lists', rowId, op: 'create', fields: { name, createdAt } });
}

function rename(name: string) {
  return recordChange({ table: 'lists', rowId: id, op: 'update', fields: { name } });
}

function row(changes: Partial<ListRow> = {}): ListRow {
  return { id, name: 'Courses', createdAt, deletedAt: null, ...changes };
}

const entry = (seq: number): OutboxEntry => ({
  seq,
  clientId: '00000000-0000-4000-8000-0000000000aa',
  table: 'lists',
  rowId: crypto.randomUUID(),
  op: 'update',
  fields: { name: 'Courses' },
});
const fill = (count: number) =>
  db.outbox.bulkAdd(Array.from({ length: count }, (_, index) => entry(index + 1)));

const seqs = (request: PushRequest | undefined) => request?.entries.map(({ seq }) => seq);
const clientIds = () => server.pushes.map(({ clientId }) => clientId);
const appliedNames = () => server.applied.map(({ fields }) => fields.name);
const pendingSeqs = () => db.outbox.toCollection().primaryKeys();
const device = async () => (await db.device.get('device')) ?? expect.fail('Pas d’appareil');

describe('envoyer', () => {
  test('vide la file par lots de 100, puis reçoit', async () => {
    await fill(250);

    expect(await run()).toBe('done');

    expect(server.routes).toEqual(['push', 'push', 'push', 'pull']);
    expect(server.pushes.map(({ entries }) => entries.length)).toEqual([100, 100, 50]);
    expect(server.pushes.flatMap(seqs)).toEqual(Array.from({ length: 250 }, (_, n) => n + 1));
    for (const request of server.pushes) {
      expect(request).toMatchObject({
        protocol: SYNC_PROTOCOL,
        accountId,
        clientId: entry(1).clientId,
      });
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

/**
 * Copie la base. La fonction rendue la remet dans cet état, compteur compris, comme une coupure de courant
 * qui annule les dernières écritures : l'app s'ouvre ensuite à nouveau.
 */
async function copyDatabase({ lastSeq }: { lastSeq: number }) {
  const lists = await db.lists.toArray();
  const entries = await db.outbox.toArray();
  const state = await device();
  return async () => {
    closeLocalDatabase();
    await Dexie.delete(db.name);
    db = openLocalDatabase(accountId);
    await db.lists.bulkAdd(lists);
    await db.device.put(state);
    // Un numéro donné à la main fait avancer le compteur, même si l'entrée ne reste pas.
    await db.outbox.delete(await db.outbox.add(entry(lastSeq)));
    await db.outbox.bulkAdd(entries);
  };
}

describe('la base locale revient en arrière', () => {
  test('une modification déjà envoyée ne recouvre pas la suivante', async () => {
    await create(id);
    await run();
    await rename('Marché');
    const rewind = await copyDatabase({ lastSeq: 2 });
    await run();
    await rename('Drive');
    await run();

    await rewind();
    expect(await pendingSeqs()).toEqual([2]);
    expect(await run()).toBe('done');

    expect(appliedNames()).toEqual(['Courses', 'Marché', 'Drive']);
    expect(await db.outbox.count()).toBe(0);
  });

  test('les écritures qui reprennent des numéros déjà envoyés partent toutes', async () => {
    for (let seq = 1; seq <= 3; seq += 1) await create();
    await run();
    const rewind = await copyDatabase({ lastSeq: 3 });
    for (let seq = 4; seq <= 10; seq += 1) await create();
    await run();

    await rewind();
    const names = Array.from({ length: 8 }, (_, index) => `Hors ligne ${index + 4}`);
    for (const name of names) await create(undefined, name);
    expect(await pendingSeqs()).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(await run()).toBe('done');

    expect(appliedNames().slice(10)).toEqual(names);
    expect(await db.outbox.count()).toBe(0);
  });

  test('la réponse vaut aussi pour une entrée dont le serveur a déjà vu la suite', async () => {
    await create(id);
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

    // Écrite pendant l'envoi, la seconde n'en faisait pas partie : elle part à son tour.
    expect(server.pushes.map(seqs)).toEqual([[1], [2]]);
    expect(await db.refused.count()).toBe(1);
    expect(await db.lists.toCollection().primaryKeys()).toEqual([otherId]);
  });
});

test('les données du site sont effacées pendant l’envoi : l’ancienne réponse ne vide pas la nouvelle file', async () => {
  await create(id, 'Ancienne');
  const answer = hold({
    lastSeq: 1,
    refused: [{ seq: 1, table: 'lists', rowId: id, reason: 'invalid' as const, row: null }],
  });
  vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
  const cycle = run();
  await vi.waitFor(() => expect(server.pushes).toHaveLength(1));

  // Comme Dexie quand le navigateur ferme la base : la même instance se rouvrira à la prochaine lecture.
  db.close({ disableAutoOpen: false });
  await Dexie.delete(db.name);
  await create(otherId, 'Nouvelle');
  expect(await pendingSeqs()).toEqual([1]);
  answer.arrive();

  expect(await cycle).toBe('done');
  expect(server.pushes.map(seqs)).toEqual([[1], [1]]);
  expect(appliedNames()).toEqual(['Nouvelle']);
  expect(await db.refused.count()).toBe(0);
});

describe('un envoi ne contient que les entrées d’une même ouverture de la base', () => {
  test('deux onglets écrivent tour à tour', async () => {
    await create(undefined, 'Ici 1');
    vi.resetModules();
    const otherTab = await import('../local-database');
    otherTab.openLocalDatabase(accountId);
    const { recordChange: recordInOtherTab } = await import('../record-change');
    await recordInOtherTab({
      table: 'lists',
      rowId: crypto.randomUUID(),
      op: 'create',
      fields: { name: 'Ailleurs', createdAt },
    });
    otherTab.closeLocalDatabase();
    await create(undefined, 'Ici 2');
    await create(undefined, 'Ici 3');

    expect(await run()).toBe('done');

    expect(server.pushes.map(seqs)).toEqual([[1], [2], [3, 4]]);
    const [here, elsewhere] = clientIds();
    expect(elsewhere).not.toBe(here);
    expect(clientIds()).toEqual([here, elsewhere, here]);
    expect(appliedNames()).toEqual(['Ici 1', 'Ailleurs', 'Ici 2', 'Ici 3']);
  });

  test('plusieurs ouvertures hors ligne partent dans l’ordre', async () => {
    await create(id, 'Lundi');
    for (const name of ['Mardi', 'Mercredi']) {
      closeLocalDatabase();
      db = openLocalDatabase(accountId);
      await rename(name);
      await rename(`${name} soir`);
    }

    expect(await run()).toBe('done');

    expect(server.pushes.map(seqs)).toEqual([[1], [2, 3], [4, 5]]);
    expect(new Set(clientIds()).size).toBe(3);
    expect(appliedNames()).toEqual(['Lundi', 'Mardi', 'Mardi soir', 'Mercredi', 'Mercredi soir']);
    expect(await db.outbox.count()).toBe(0);
  });
});

describe('recevoir', () => {
  test('annonce la version de chaque liste, même jamais reçue', async () => {
    await db.lists.bulkAdd([
      { ...row(), version: 3 },
      { ...row({ id: otherId }), version: 0 },
    ]);

    await run();

    expect(server.pulls).toEqual([
      { protocol: SYNC_PROTOCOL, accountId, lists: { [id]: 3, [otherId]: 0 } },
    ]);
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
      lists: [{ version: 2, complete: true, list: row({ deletedAt }), items: [] }],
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
  const received = hold({
    lists: [{ version: 1, complete: true, list: row(), items: [] }],
    removed: [],
  });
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
