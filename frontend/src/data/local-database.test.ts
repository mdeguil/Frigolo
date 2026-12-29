import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  closeLocalDatabase,
  countPendingChanges,
  deleteOtherLocalDatabases,
  eraseLocalDatabase,
  getLocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
  reopenLocalDatabase,
} from './local-database';
import { recordChange } from './record-change';

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  closeLocalDatabase();
  const names = await Dexie.getDatabaseNames();
  await Promise.all(names.map((name) => Dexie.delete(name)));
});

/** Un module neuf a sa propre base courante, comme un autre onglet. */
async function openInAnotherTab(accountId: string) {
  vi.resetModules();
  const otherTab = await import('./local-database');
  return otherTab.openLocalDatabase(accountId);
}

test('l’état de l’appareil est gardé à la réouverture', async () => {
  // Rien n'est encore reçu : l'en-tête ne doit pas annoncer « À jour ».
  const initial = { key: 'device', link: 'syncing', pulledAt: null };
  expect(await openLocalDatabase('ana').device.toArray()).toEqual([initial]);
  await getLocalDatabase().device.update('device', { link: 'failed' });

  closeLocalDatabase();

  expect(await openLocalDatabase('ana').device.toArray()).toEqual([{ ...initial, link: 'failed' }]);
});

test('chaque ouverture de la base a son identifiant d’envoi, même si Dexie la rouvre seule', async () => {
  const database = openLocalDatabase('ana');
  await database.lists.count();
  const first = database.clientId;
  await database.lists.count();
  expect(database.clientId).toBe(first);

  // Après une page restaurée, ou des données du site effacées : la même instance se rouvre.
  database.close({ disableAutoOpen: false });
  await database.lists.count();
  const second = database.clientId;

  closeLocalDatabase();
  const reopened = openLocalDatabase('ana');
  await reopened.lists.count();

  for (const clientId of [first, second, reopened.clientId]) {
    expect(clientId).toMatch(/^[0-9a-f-]{36}$/);
  }
  expect(new Set([first, second, reopened.clientId]).size).toBe(3);
});

test('une écriture n’est annoncée finie qu’une fois sur le disque', async () => {
  const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
  await openLocalDatabase('ana').device.update('device', { link: 'failed' });

  expect(transaction).toHaveBeenLastCalledWith(expect.anything(), 'readwrite', {
    durability: 'strict',
  });
});

test('deux comptes ont deux bases', async () => {
  await openLocalDatabase('ana').open();
  await openLocalDatabase('ben').open();

  expect((await Dexie.getDatabaseNames()).sort()).toEqual(['frigolo-ana', 'frigolo-ben']);
});

test('la base courante est celle du dernier compte ouvert', () => {
  const ana = openLocalDatabase('ana');
  expect(openLocalDatabase('ana')).toBe(ana);
  expect(getLocalDatabase()).toBe(ana);

  const ben = openLocalDatabase('ben');
  expect(getLocalDatabase()).toBe(ben);
  expect(ana.hasBeenClosed()).toBe(true);

  closeLocalDatabase();
  expect(() => getLocalDatabase()).toThrow();
});

test('un onglet qui efface la base ne la voit pas renaître', async () => {
  const other = await openInAnotherTab('ana');
  openLocalDatabase('ana');

  await eraseLocalDatabase('ana', NO_LIMIT);

  await expect(other.lists.count()).rejects.toThrow(
    expect.objectContaining({ name: 'DatabaseClosedError' }),
  );
  expect(await Dexie.getDatabaseNames()).toEqual([]);
  expect(() => getLocalDatabase()).toThrow();
});

test('une base impossible à ouvrir ne casse que ses lectures', async () => {
  const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new DOMException('Accès refusé', 'SecurityError');
  });

  const database = openLocalDatabase('ana');
  // L'échec arrive sans attendre une lecture.
  await vi.waitFor(() => expect(database.hasFailed()).toBe(true));

  expect(open).toHaveBeenCalledOnce();
  await expect(database.lists.count()).rejects.toThrow('Accès refusé');

  // Redemander la base la rouvre.
  open.mockRestore();
  expect(await openLocalDatabase('ana').lists.count()).toBe(0);
});

test('rouvrir dit si une nouvelle base s’est ouverte', async () => {
  openLocalDatabase('ana');
  expect(await reopenLocalDatabase('ana')).toBe(false);

  closeLocalDatabase();
  expect(await reopenLocalDatabase('ana')).toBe(true);

  closeLocalDatabase();
  vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new DOMException('Accès refusé', 'SecurityError');
  });
  expect(await reopenLocalDatabase('ana')).toBe(false);
});

test('seules les bases des autres comptes sont effacées', async () => {
  for (const name of ['frigolo-ana', 'frigolo-ben', 'frigolo-chloe', 'frigolo.db', 'autre']) {
    const database = new Dexie(name);
    database.version(1).stores({ rows: 'id' });
    await database.open();
    database.close();
  }

  await deleteOtherLocalDatabases(() => 'ana');
  expect((await Dexie.getDatabaseNames()).sort()).toEqual(['autre', 'frigolo-ana', 'frigolo.db']);

  await deleteOtherLocalDatabases(() => undefined);
  expect((await Dexie.getDatabaseNames()).sort()).toEqual(['autre', 'frigolo.db']);
});

describe('effacer la base du compte', () => {
  const create = () =>
    recordChange({
      table: 'lists',
      rowId: crypto.randomUUID(),
      op: 'create',
      fields: { name: 'Courses', createdAt: '2026-12-29T10:00:00.000Z' },
    });

  const closed = expect.objectContaining({ name: 'DatabaseClosedError' });

  /** Retient le comptage de la file jusqu'à `release`. */
  function holdCount() {
    const { outbox } = getLocalDatabase();
    const actual = outbox.count();
    let release = () => {};
    const count = vi.spyOn(outbox, 'count').mockReturnValue(
      new Dexie.Promise<number>((resolve) => {
        release = () => resolve(actual);
      }) as ReturnType<typeof outbox.count>,
    );
    return { started: () => vi.waitFor(() => expect(count).toHaveBeenCalled()), release };
  }

  test.each([
    { pending: 0, accepted: 0 },
    { pending: 2, accepted: 2 },
    { pending: 2, accepted: NO_LIMIT },
    { pending: 0, accepted: null },
  ])('$pending en attente, $accepted acceptées : effacée', async ({ pending, accepted }) => {
    openLocalDatabase('ana');
    for (let index = 0; index < pending; index += 1) await create();

    expect(await eraseLocalDatabase('ana', accepted)).toEqual({ erased: true });

    expect(await Dexie.getDatabaseNames()).toEqual([]);
  });

  test('une modification de plus que prévu : rien n’est effacé', async () => {
    const { outbox } = openLocalDatabase('ana');
    await create();
    await create();
    const leave = vi.fn(() => true);

    expect(await eraseLocalDatabase('ana', 1, leave)).toEqual({ erased: false, pendingCount: 2 });

    expect(leave).not.toHaveBeenCalled();
    expect(await outbox.count()).toBe(2);
  });

  test('un nombre inconnu était accepté, mais la file répond : rien n’est effacé', async () => {
    const { outbox } = openLocalDatabase('ana');
    await create();
    const leave = vi.fn(() => true);

    expect(await eraseLocalDatabase('ana', null, leave)).toEqual({
      erased: false,
      pendingCount: 1,
    });

    expect(leave).not.toHaveBeenCalled();
    expect(await outbox.count()).toBe(1);
  });

  test('un nombre inconnu était accepté, et la file reste muette : effacée', async () => {
    await openLocalDatabase('ana').open();
    await create();
    holdCount();
    const leave = vi.fn(() => true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const erasure = eraseLocalDatabase('ana', null, leave);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await erasure).toEqual({ erased: true });
    expect(leave).toHaveBeenCalledOnce();
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await Dexie.getDatabaseNames()).toEqual([]));
  });

  test('le dernier contrôle peut y renoncer', async () => {
    const { outbox } = openLocalDatabase('ana');

    expect(await eraseLocalDatabase('ana', 0, () => false)).toMatchObject({ erased: false });

    expect(await outbox.count()).toBe(0);
  });

  test('une écriture demandée pendant le comptage échoue au lieu de se perdre', async () => {
    openLocalDatabase('ana');
    const { release, started } = holdCount();
    const erasure = eraseLocalDatabase('ana', 0);
    await started();

    const written = expect(create()).rejects.toThrow(closed);
    release();

    expect(await erasure).toEqual({ erased: true });
    await written;
    expect(await Dexie.getDatabaseNames()).toEqual([]);
  });

  test('même chose pour l’écriture d’un autre onglet', async () => {
    openLocalDatabase('ana');
    const { release, started } = holdCount();
    const other = await openInAnotherTab('ana');
    const otherTab = await import('./record-change');
    await other.lists.count();
    const erasure = eraseLocalDatabase('ana', 0);
    await started();

    const written = expect(
      otherTab.recordChange({
        table: 'lists',
        rowId: crypto.randomUUID(),
        op: 'create',
        fields: { name: 'Courses', createdAt: '2026-12-29T10:00:00.000Z' },
      }),
    ).rejects.toThrow(closed);
    release();

    expect(await erasure).toEqual({ erased: true });
    await written;
    expect(await Dexie.getDatabaseNames()).toEqual([]);
  });

  test('une écriture demandée pendant un effacement refusé est enregistrée', async () => {
    const { lists } = openLocalDatabase('ana');
    await create();
    const { release, started } = holdCount();
    const erasure = eraseLocalDatabase('ana', 0);
    await started();

    const written = create();
    release();

    expect(await erasure).toEqual({ erased: false, pendingCount: 1 });
    await written;
    expect(await lists.count()).toBe(2);
  });

  test('une file muette pendant 2 secondes ne passe pas pour vide', async () => {
    await openLocalDatabase('ana').open();
    holdCount();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const erasure = eraseLocalDatabase('ana', 0);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await erasure).toEqual({ erased: false, pendingCount: null });
    expect(await Dexie.getDatabaseNames()).toEqual(['frigolo-ana']);
  });

  test('sans limite, le compte part avant même d’attendre l’écriture en cours', async () => {
    const { outbox } = openLocalDatabase('ana');
    await outbox.count();
    let finish = () => {};
    const written = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const writing = navigator.locks.request('frigolo-ana', { mode: 'shared' }, () => written);
    const leave = vi.fn(() => true);

    const erasure = eraseLocalDatabase('ana', NO_LIMIT, leave);
    expect(leave).toHaveBeenCalledOnce();
    expect(await Dexie.getDatabaseNames()).toEqual(['frigolo-ana']);
    finish();
    await writing;

    expect(await erasure).toEqual({ erased: true });
    expect(leave).toHaveBeenCalledOnce();
    expect(await Dexie.getDatabaseNames()).toEqual([]);
  });

  test.each([
    { accepted: 0, erasure: { erased: false, pendingCount: null } },
    // La base part au prochain démarrage.
    { accepted: NO_LIMIT, erasure: { erased: true } },
  ])(
    'une écriture bloquée ailleurs, $accepted acceptées : abandonné après 2 secondes, même si elle finit',
    async ({ accepted, erasure }) => {
      const { outbox } = openLocalDatabase('ana');
      await outbox.count();
      let finish = () => {};
      const writing = navigator.locks.request(
        'frigolo-ana',
        { mode: 'shared' },
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

      const erasing = eraseLocalDatabase('ana', accepted);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await erasing).toEqual(erasure);

      finish();
      await writing;
      expect(await outbox.count()).toBe(0);
    },
  );
});

describe('compter ce qui attend', () => {
  test('rend le nombre de la file du compte', async () => {
    const { outbox } = openLocalDatabase('ana');
    await outbox.bulkAdd(
      ['Courses', 'Marché'].map((name) => ({
        clientId: crypto.randomUUID(),
        table: 'lists' as const,
        rowId: crypto.randomUUID(),
        op: 'update' as const,
        fields: { name },
      })),
    );

    expect(await countPendingChanges('ana')).toBe(2);
  });

  test('la base ouverte est celle d’un autre compte : nombre inconnu', async () => {
    openLocalDatabase('ben');

    expect(await countPendingChanges('ana')).toBeNull();
  });

  test('muette pendant 2 secondes : nombre inconnu', async () => {
    const { outbox } = openLocalDatabase('ana');
    vi.spyOn(outbox, 'count').mockReturnValue(
      new Dexie.Promise<number>(() => {}) as ReturnType<typeof outbox.count>,
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const counted = countPendingChanges('ana');
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await counted).toBeNull();
  });
});
