import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, expect, test, vi } from 'vitest';
import {
  closeLocalDatabase,
  deleteLocalDatabase,
  deleteOtherLocalDatabases,
  getLocalDatabase,
  openLocalDatabase,
} from './local-database';

afterEach(async () => {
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

test('l’identifiant de l’appareil est créé une fois et gardé à la réouverture', async () => {
  const first = await openLocalDatabase('ana').device.get('device');
  closeLocalDatabase();
  const second = await openLocalDatabase('ana').device.get('device');

  expect(first).toEqual({
    key: 'device',
    clientId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    link: 'idle',
    pulledAt: null,
  });
  expect(second).toEqual(first);
});

test('deux comptes ont deux bases', async () => {
  const ana = await openLocalDatabase('ana').device.get('device');
  const ben = await openLocalDatabase('ben').device.get('device');

  expect(ben?.clientId).not.toBe(ana?.clientId);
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

  await deleteLocalDatabase('ana');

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
});

test('la base ouverte pendant l’effacement des autres reste', async () => {
  // La liste des bases peut arriver après une connexion.
  vi.spyOn(indexedDB, 'databases').mockImplementation(async () => {
    await openLocalDatabase('ana').open();
    return [{ name: 'frigolo-ana' }];
  });

  await deleteOtherLocalDatabases(null);

  expect(await getLocalDatabase().lists.count()).toBe(0);
});

test('seules les bases des autres comptes sont effacées', async () => {
  for (const name of ['frigolo-ana', 'frigolo-ben', 'frigolo-chloe', 'frigolo.db', 'autre']) {
    const database = new Dexie(name);
    database.version(1).stores({ rows: 'id' });
    await database.open();
    database.close();
  }

  await deleteOtherLocalDatabases('ana');
  expect((await Dexie.getDatabaseNames()).sort()).toEqual(['autre', 'frigolo-ana', 'frigolo.db']);

  await deleteOtherLocalDatabases(null);
  expect((await Dexie.getDatabaseNames()).sort()).toEqual(['autre', 'frigolo.db']);
});
