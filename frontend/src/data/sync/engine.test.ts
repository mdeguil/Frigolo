import 'fake-indexeddb/auto';
import type { PushResponse } from '@frigolo/shared';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createFakeSyncServer, hold } from '../../../test/fake-sync-server';
import type { SyncLink } from '../local-database';

const KEY = 'frigolo.account';
const ana = {
  id: '6f1c0c3e-5b0a-4a53-9d2e-2f6f0d1a7b11',
  name: 'Ana',
  email: 'ana@example.com',
};
const ben = {
  id: 'b1f0a7de-3c55-4c0e-8a39-6f1f7a0c9e24',
  name: 'Ben',
  email: 'ben@example.com',
};
const listId = '00000000-0000-4000-8000-000000000001';
const createdAt = '2026-12-29T10:00:00.000Z';
const list = { id: listId, name: 'Courses', createdAt, deletedAt: null };

/** jsdom n'a pas `EventSource`. Ici, c'est le test qui ouvre, annonce et coupe. */
class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  readyState = 0;

  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }

  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }

  announce(data: string) {
    this.dispatchEvent(new MessageEvent('list', { data }));
  }

  /** `isFinal` : le navigateur ne se reconnectera pas, comme après un 401. */
  fail({ isFinal }: { isFinal: boolean }) {
    this.readyState = isFinal ? FakeEventSource.CLOSED : 0;
    this.dispatchEvent(new Event('error'));
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

const realSetTimeout = setTimeout;

let server: ReturnType<typeof createFakeSyncServer>;
let visibility: DocumentVisibilityState;
let stops: (() => void)[];
const spyOnListeners = () => vi.spyOn(window, 'addEventListener');
let addListener: ReturnType<typeof spyOnListeners>;

beforeEach(() => {
  addListener = spyOnListeners();
  vi.resetModules();
  localStorage.setItem(KEY, JSON.stringify(ana));
  server = createFakeSyncServer();
  vi.stubGlobal('fetch', server.fetch);
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  stops = [];
});

afterEach(async () => {
  vi.useRealTimers();
  for (const stop of stops) stop();
  for (const [type, listener] of addListener.mock.calls) window.removeEventListener(type, listener);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  (await import('../local-database')).closeLocalDatabase();
  localStorage.clear();
  await Promise.all([ana, ben].map(({ id }) => Dexie.delete(`frigolo-${id}`)));
});

/** Laisse finir ce qui a été lancé. Bien moins que la seconde du premier nouvel essai. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 40));

const failWith = (status: number) => Response.json({ error: 'raison' }, { status });
const sessionOf = (user: typeof ana) => ({ session: { id: 's' }, user });

async function openApp() {
  const account = await import('../account');
  const engine = await import('./engine');
  const { getLocalDatabase } = await import('../local-database');
  const { recordChange, recordChanges } = await import('../record-change');
  const start = () => {
    const stop = engine.startSync();
    stops.push(stop);
    return stop;
  };
  const create = (rowId: string = crypto.randomUUID()) =>
    recordChange({
      table: 'lists',
      rowId,
      op: 'create',
      fields: { name: 'Courses', createdAt },
    });
  return { ...account, ...engine, start, create, recordChanges, database: getLocalDatabase };
}

type App = Awaited<ReturnType<typeof openApp>>;

/** L'app ouverte, son premier cycle fini. Les demandes de ce cycle sont oubliées. */
async function openStarted(): Promise<App> {
  const app = await openApp();
  app.start();
  await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
  await settled();
  forgetRequests();
  return app;
}

/** Met des modifications dans la file, sans passer par les listes. */
function fillOutbox({ database }: App, count: number) {
  const { clientId, outbox } = database();
  const entries = Array.from({ length: count }, () => ({
    clientId,
    table: 'lists' as const,
    rowId: crypto.randomUUID(),
    op: 'update' as const,
    fields: { name: 'Courses' },
  }));
  return outbox.bulkAdd(entries);
}

function forgetRequests() {
  server.routes.length = 0;
  server.pushes.length = 0;
  server.pulls.length = 0;
}

const linkOf = async ({ database }: App) => (await database().device.get('device'))?.link;

const stream = () => FakeEventSource.opened.at(-1) ?? expect.fail('Aucun flux ouvert');

const comeOnline = () => window.dispatchEvent(new Event('online'));

const goOffline = () => window.dispatchEvent(new Event('offline'));

function show(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Un autre onglet change le compte de l'appareil. */
function changeInOtherTab(account: typeof ana | null) {
  if (account) localStorage.setItem(KEY, JSON.stringify(account));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
}

/** Un autre onglet synchronise la base d'Ana, jusqu'à l'appel de la fonction rendue. */
function holdCycle() {
  const { answer, arrive } = hold(undefined);
  const other = navigator.locks.request(`frigolo-${ana.id}-sync`, {}, () => answer);
  return () => {
    arrive();
    return other;
  };
}

test('double le délai à chaque échec, jusqu’à une minute', async () => {
  const { retryDelay } = await openApp();

  expect([1, 2, 3, 4, 5, 6, 7, 50].map(retryDelay)).toEqual([
    1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000,
  ]);
});

describe('ce qui lance un cycle', () => {
  test('le démarrage : ce qui attendait part, une seule fois', async () => {
    const app = await openApp();
    await app.create();

    app.start();

    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
    await settled();
    expect(server.routes).toEqual(['push', 'pull']);
    expect(server.pushes[0]?.accountId).toBe(ana.id);
    expect(await app.database().outbox.count()).toBe(0);
  });

  test.each([
    { trigger: 'le retour du réseau', act: comeOnline, routes: ['pull'] },
    { trigger: 'la perte du réseau, pour le dire', act: goOffline, routes: ['pull'] },
    { trigger: 'le retour au premier plan', act: () => show('visible'), routes: ['pull'] },
    { trigger: 'une écriture', act: (app: App) => app.create(), routes: ['push', 'pull'] },
    { trigger: 'l’ouverture du flux', act: () => stream().open(), routes: ['pull'] },
    {
      trigger: 'l’annonce d’une liste inconnue',
      act: () => stream().announce(JSON.stringify({ id: listId, version: 1 })),
      routes: ['pull'],
    },
    {
      trigger: 'une annonce illisible',
      act: () => stream().announce('<h1>'),
      routes: ['pull'],
    },
  ])('$trigger', async ({ act, routes }) => {
    const app = await openStarted();

    await act(app);

    await vi.waitFor(() => expect(server.routes).toEqual(routes));
    await settled();
    expect(server.routes).toEqual(routes);
  });

  test('l’annonce d’une autre version, mais pas celle déjà connue', async () => {
    const app = await openStarted();
    await app.database().lists.add({ ...list, version: 4 });

    stream().announce(JSON.stringify({ id: listId, version: 4 }));
    await settled();
    expect(server.routes).toEqual([]);

    stream().announce(JSON.stringify({ id: listId, version: 5 }));
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
    expect(server.pulls[0]?.lists).toEqual({ [listId]: 4 });
  });

  test('l’annonce de son propre envoi, reçue pendant le cycle, n’en lance pas un autre', async () => {
    const app = await openStarted();
    const received = hold({
      lists: [{ version: 1, complete: true, list, items: [] }],
      removed: [],
    });
    vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
    await app.create(listId);
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));

    stream().announce(JSON.stringify({ id: listId, version: 1 }));
    await settled();
    received.arrive();
    await settled();

    expect(server.routes).toEqual(['push', 'pull']);
  });

  test('plusieurs déclencheurs pendant un cycle : un seul de plus, après', async () => {
    const app = await openStarted();
    const received = hold({ lists: [], removed: [] });
    vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
    comeOnline();
    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));

    comeOnline();
    show('visible');
    await app.create();
    await settled();
    expect(server.routes).toEqual(['pull']);
    received.arrive();

    await vi.waitFor(() => expect(server.routes).toEqual(['pull', 'push', 'pull']));
    await settled();
    expect(server.routes).toEqual(['pull', 'push', 'pull']);
  });
});

describe('la file change', () => {
  test('un groupe de modifications part d’un coup, un groupe vide ne lance rien', async () => {
    const app = await openStarted();
    const items = ['Lait', 'Farine', 'Œufs'].map((name) => ({
      table: 'items' as const,
      rowId: crypto.randomUUID(),
      op: 'create' as const,
      fields: { listId, name, quantity: '', createdAt },
    }));

    await app.recordChanges([]);
    await settled();
    expect(server.routes).toEqual([]);

    await app.recordChanges([
      { table: 'lists', rowId: listId, op: 'create', fields: { name: 'Courses', createdAt } },
      ...items,
    ]);
    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
    await settled();
    expect(server.routes).toEqual(['push', 'pull']);
    expect(server.pushes[0]?.entries).toHaveLength(4);
  });

  test('ce qui la quitte n’est pas une écriture : 150 modifications, une seule réception', async () => {
    const app = await openApp();
    await fillOutbox(app, 150);

    app.start();
    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'push', 'pull']));
    await settled();

    expect(server.routes).toEqual(['push', 'push', 'pull']);
  });

  test('le deuxième lot échoue : l’essai suivant attend sa seconde', async () => {
    const app = await openApp();
    await fillOutbox(app, 150);
    const { onPush } = server;
    vi.spyOn(server, 'onPush')
      .mockImplementationOnce(onPush)
      .mockImplementation(() => failWith(502));
    useFakeTimers();

    app.start();
    await advance(0);
    await advance(999);
    expect(server.routes).toEqual(['push', 'push']);
    await advance(1);

    expect(server.routes).toEqual(['push', 'push', 'push']);
  });

  test('la base renaît vide, ses numéros repartent de 1 : la nouvelle écriture part', async () => {
    const app = await openStarted();
    await app.create();
    await app.create();
    await vi.waitFor(async () => expect(await app.database().outbox.count()).toBe(0));
    await settled();
    forgetRequests();

    // Les données du site sont effacées. Dexie rouvrira la même instance à la prochaine lecture.
    app.database().close({ disableAutoOpen: false });
    await Dexie.delete(app.database().name);
    await app.create(listId);

    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    expect(server.pushes[0]?.entries).toMatchObject([{ seq: 1, rowId: listId }]);
  });
});

test('deux onglets visibles : une modification ne part qu’une fois', async () => {
  const app = await openStarted();
  app.start();
  await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
  await settled();
  forgetRequests();

  await app.create();

  await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull', 'pull']));
  expect(server.pushes[0]?.entries).toHaveLength(1);
});

describe('un onglet en arrière-plan', () => {
  test('ne lance rien, ferme le flux, et reprend au premier plan', async () => {
    const app = await openStarted();
    const opened = stream();

    show('hidden');
    expect(opened.readyState).toBe(FakeEventSource.CLOSED);
    comeOnline();
    await app.create();
    await settled();
    expect(server.routes).toEqual([]);

    show('visible');
    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
    await vi.waitFor(() => expect(stream()).not.toBe(opened));
  });

  test('ouvert en arrière-plan, attend d’être vu', async () => {
    visibility = 'hidden';
    const app = await openApp();
    app.start();
    await settled();
    expect(server.routes).toEqual([]);
    expect(FakeEventSource.opened).toEqual([]);

    show('visible');
    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
  });

  test('caché pendant un cycle : le flux reste fermé', async () => {
    const app = await openApp();
    const received = hold({ lists: [], removed: [] });
    vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
    app.start();
    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));

    show('hidden');
    received.arrive();
    await settled();

    expect(FakeEventSource.opened).toEqual([]);
    // Le cycle déjà commencé est allé au bout.
    expect(await linkOf(app)).toBe('idle');
  });

  test('caché pendant qu’il attend le cycle d’un autre onglet : il laisse son tour', async () => {
    const app = await openStarted();
    const finishCycle = holdCycle();
    await app.create();
    await settled();

    show('hidden');
    await finishCycle();
    await settled();
    expect(server.routes).toEqual([]);

    show('visible');
    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
  });

  test('caché puis revu pendant cette attente : un seul cycle part ensuite', async () => {
    const app = await openStarted();
    const finishCycle = holdCycle();
    await app.create();
    await settled();

    show('hidden');
    show('visible');
    await settled();
    expect(server.routes).toEqual([]);
    await finishCycle();

    await vi.waitFor(() => expect(server.routes).toEqual(['push', 'pull']));
    await settled();
    expect(server.routes).toEqual(['push', 'pull']);
  });
});

describe('le flux d’annonces', () => {
  test('s’ouvre après un cycle réussi, une seule fois', async () => {
    await openStarted();
    expect(FakeEventSource.opened.map(({ url }) => url)).toEqual(['/api/sync/events']);

    stream().open();
    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
    // Une coupure passagère : le navigateur se reconnecte seul.
    stream().fail({ isFinal: false });
    comeOnline();
    await vi.waitFor(() => expect(server.routes).toEqual(['pull', 'pull']));
    await settled();

    expect(FakeEventSource.opened).toHaveLength(1);
  });

  test('fermé pour de bon, il se rouvre après le cycle suivant', async () => {
    await openStarted();
    stream().fail({ isFinal: true });

    comeOnline();

    await vi.waitFor(() => expect(FakeEventSource.opened).toHaveLength(2));
  });

  test('fermé pour de bon sans autre déclencheur, un cycle le rouvre après une minute', async () => {
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);
    stream().fail({ isFinal: true });

    await advance(59_999);
    expect(server.routes).toEqual(['pull']);
    await advance(1);
    expect(server.routes).toEqual(['pull', 'pull']);
    expect(FakeEventSource.opened).toHaveLength(2);

    // Il remplace celui qui était prévu 5 minutes après le premier.
    await advance(299_999);
    expect(server.routes).toEqual(['pull', 'pull']);
  });
});

function useFakeTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

/** Avance l'horloge, puis laisse finir les lectures de la base, qui n'en dépendent pas. */
async function advance(delay: number) {
  await vi.advanceTimersByTimeAsync(delay);
  for (let turn = 0; turn < 60; turn += 1) {
    await new Promise((resolve) => realSetTimeout(resolve, 0));
  }
}

describe('sans autre déclencheur', () => {
  test('un cycle réussi prévoit le suivant 5 minutes plus tard : le flux peut mourir sans erreur', async () => {
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);
    expect(server.routes).toEqual(['pull']);

    await advance(299_999);
    expect(server.routes).toEqual(['pull']);
    await advance(1);
    expect(server.routes).toEqual(['pull', 'pull']);
    await advance(300_000);
    expect(server.routes).toEqual(['pull', 'pull', 'pull']);
  });

  test('401, puis une session impossible à relire : nouvel essai après une minute', async () => {
    vi.spyOn(server, 'onSession').mockReturnValue(failWith(502));
    vi.spyOn(server, 'onPull').mockImplementationOnce(() => failWith(401));
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);

    await advance(59_999);
    expect(server.routes).toEqual(['pull', 'get-session']);
    await advance(1);

    expect(server.routes).toEqual(['pull', 'get-session', 'pull']);
    expect(await linkOf(app)).toBe('idle');
  });

  test('401, et la session a bien expiré : plus aucun essai', async () => {
    vi.spyOn(server, 'onPull').mockImplementation(() => failWith(401));
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);

    await advance(600_000);

    expect(server.routes).toEqual(['pull', 'get-session']);
  });

  test.each([
    { after: 'un cycle réussi', status: undefined },
    { after: 'un échec', status: 502 },
    { after: 'une session refusée', status: 401 },
  ])('ce qui est prévu est oublié en arrière-plan, après $after', async ({ status }) => {
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
    if (status) vi.spyOn(server, 'onPull').mockImplementation(() => failWith(status));
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);
    // Dexie a aussi les siens.
    const timers = vi.getTimerCount();

    show('hidden');

    expect(vi.getTimerCount()).toBe(timers - 1);
  });

  test('un cycle qui finit en arrière-plan ne prévoit rien', async () => {
    const received = hold({ lists: [], removed: [] });
    vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
    const app = await openApp();
    useFakeTimers();
    app.start();
    await advance(0);

    show('hidden');
    received.arrive();
    await advance(0);
    expect(await linkOf(app)).toBe('idle');

    // Les minuteurs de Dexie durent 3 s.
    await advance(5_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('après un échec', () => {
  test.each([
    { answer: 'injoignable', status: 502, link: 'unreachable' },
    { answer: 'en panne', status: 500, link: 'failed' },
  ])(
    'serveur $answer : essais après 1 s, 2 s, 4 s, puis à zéro au retour du réseau',
    async ({ status, link }) => {
      const app = await openApp();
      await app.create();
      vi.spyOn(server, 'onPush').mockImplementation(() => failWith(status));
      useFakeTimers();
      app.start();
      await advance(0);
      expect(server.routes).toHaveLength(1);
      expect(await linkOf(app)).toBe(link);

      for (const [index, delay] of [1_000, 2_000, 4_000].entries()) {
        await advance(delay - 1);
        expect(server.routes).toHaveLength(index + 1);
        await advance(1);
        expect(server.routes).toHaveLength(index + 2);
      }

      comeOnline();
      await advance(0);
      expect(server.routes).toHaveLength(5);
      await advance(1_000);
      expect(server.routes).toHaveLength(6);

      vi.mocked(server.onPush).mockRestore();
      await advance(2_000);
      expect(await app.database().outbox.count()).toBe(0);
      expect(await linkOf(app)).toBe('idle');
      await advance(120_000);
      expect(server.routes).toHaveLength(8);
    },
  );

  test('une nouvelle écriture remet aussi le délai à zéro', async () => {
    const app = await openApp();
    await app.create();
    vi.spyOn(server, 'onPush').mockImplementation(() => failWith(502));
    useFakeTimers();
    app.start();
    await advance(0);
    for (const delay of [1_000, 2_000, 4_000]) await advance(delay);
    expect(server.routes).toHaveLength(4);

    await app.create();
    await advance(0);
    expect(server.routes).toHaveLength(5);
    await advance(999);
    expect(server.routes).toHaveLength(5);
    await advance(1);

    expect(server.routes).toHaveLength(6);
  });

  test('le réseau revient avant le nouvel essai : celui-ci n’a plus lieu', async () => {
    const app = await openApp();
    vi.spyOn(server, 'onPull').mockImplementationOnce(() => failWith(502));
    useFakeTimers();
    app.start();
    await advance(0);
    expect(server.routes).toEqual(['pull']);

    comeOnline();
    await advance(120_000);

    expect(server.routes).toEqual(['pull', 'pull']);
  });

  test('le flux se ferme avec le serveur : l’essai prévu n’est pas repoussé', async () => {
    await openStarted();
    vi.spyOn(server, 'onPull').mockImplementationOnce(() => failWith(502));
    useFakeTimers();
    comeOnline();
    await advance(0);
    expect(server.routes).toEqual(['pull']);

    stream().fail({ isFinal: true });
    await advance(1_000);

    expect(server.routes).toEqual(['pull', 'pull']);
    expect(FakeEventSource.opened).toHaveLength(2);
  });

  test('session refusée : ce qui a été demandé pendant le cycle ne la redemande pas', async () => {
    await openStarted();
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
    const refused = hold(failWith(401));
    vi.spyOn(server, 'onPull').mockReturnValueOnce(refused.answer);
    comeOnline();
    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));

    comeOnline();
    refused.arrive();
    await settled();

    expect(server.routes).toEqual(['pull', 'get-session']);
  });

  test.each([401, 409])(
    '%s alors que la session est active : une relecture et un essai par minute',
    async (status) => {
      vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
      vi.spyOn(server, 'onPull').mockImplementation(() => failWith(status));
      const app = await openApp();
      useFakeTimers();
      app.start();
      await advance(0);

      await advance(59_999);
      expect(server.routes).toEqual(['pull', 'get-session']);
      expect(await linkOf(app)).toBe('signed-out');
      await advance(1);

      expect(server.routes).toEqual(['pull', 'get-session', 'pull', 'get-session']);
    },
  );

  test('session expirée : tout s’arrête, puis reprend quand elle est de nouveau active', async () => {
    const app = await openStarted();
    const opened = stream();
    vi.spyOn(server, 'onPush').mockImplementationOnce(() => failWith(401));
    await app.create();
    await vi.waitFor(() =>
      expect(app.getAccountState()).toMatchObject({ session: 'expired', account: ana }),
    );
    expect(opened.readyState).toBe(FakeEventSource.CLOSED);
    forgetRequests();

    comeOnline();
    show('visible');
    await app.create();
    await settled();
    expect(server.routes).toEqual([]);
    expect(await app.database().outbox.count()).toBe(2);

    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
    await app.refreshAccount();
    await vi.waitFor(() => expect(server.routes).toEqual(['get-session', 'push', 'pull']));
    expect(await app.database().outbox.count()).toBe(0);
  });

  test('session déjà expirée avant le premier cycle : l’état le dit', async () => {
    const app = await openApp();
    await app.refreshAccount();
    expect(app.getAccountState()).toMatchObject({ session: 'expired' });

    app.start();

    await vi.waitFor(async () => expect(await linkOf(app)).toBe('signed-out'));
    expect(server.routes).toEqual(['get-session']);
  });

  test('mise à jour nécessaire : la file est gardée, plus aucun essai, une version est cherchée', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      locks: navigator.locks,
      serviceWorker: { getRegistration: async () => ({ update }) },
    });
    const app = await openApp();
    await app.create();
    vi.spyOn(server, 'onPush').mockImplementation(() => failWith(426));
    useFakeTimers();
    app.start();
    await advance(0);
    expect(update).toHaveBeenCalledOnce();

    comeOnline();
    show('visible');
    await app.create();
    // Même un autre état du compte ne relance rien avant le rechargement.
    await app.refreshAccount();
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
    await app.refreshAccount();
    await advance(120_000);

    expect(server.routes).toEqual(['push', 'get-session', 'get-session']);
    expect(await app.database().outbox.count()).toBe(2);
    expect(await linkOf(app)).toBe('update-required');
    expect(FakeEventSource.opened).toEqual([]);
  });

  test('mise à jour impossible à chercher : nouvel essai au retour du réseau et au premier plan', async () => {
    const update = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('navigator', {
      locks: navigator.locks,
      serviceWorker: { getRegistration: async () => ({ update }) },
    });
    const app = await openApp();
    vi.spyOn(server, 'onPull').mockImplementation(() => failWith(426));
    const stop = app.start();
    comeOnline();
    await vi.waitFor(async () => expect(await linkOf(app)).toBe('update-required'));
    await settled();
    // Rien à chercher tant que le serveur accepte cette version.
    expect(update).toHaveBeenCalledTimes(1);

    comeOnline();
    await settled();
    expect(update).toHaveBeenCalledTimes(2);

    show('hidden');
    await settled();
    expect(update).toHaveBeenCalledTimes(2);
    show('visible');
    await settled();
    expect(update).toHaveBeenCalledTimes(3);

    stop();
    comeOnline();
    goOffline();
    show('visible');
    await settled();
    expect(update).toHaveBeenCalledTimes(3);
    expect(server.routes).toEqual(['pull']);
  });

  test('un échec imprévu d’une annonce n’arrête pas les suivantes', async () => {
    const app = await openStarted();
    vi.spyOn(app.database().lists, 'get').mockImplementationOnce(() =>
      Dexie.Promise.reject(new Error('illisible')),
    );

    stream().announce(JSON.stringify({ id: listId, version: 1 }));

    await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
  });
});

describe('le compte change', () => {
  test('déconnecté dans un autre onglet : plus rien ne part', async () => {
    const app = await openStarted();
    const opened = stream();

    changeInOtherTab(null);
    comeOnline();
    show('visible');
    opened.announce(JSON.stringify({ id: listId, version: 1 }));
    await settled();

    expect(app.getAccountState()).toEqual({ status: 'signed-out' });
    expect(opened.readyState).toBe(FakeEventSource.CLOSED);
    expect(server.routes).toEqual([]);
  });

  test('un autre compte est connecté, la file d’Ana n’est pas vide : rien ne part en attendant le choix', async () => {
    const app = await openStarted();
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ben));
    vi.spyOn(server, 'onPush').mockImplementationOnce(() => failWith(409));
    await app.create();
    await vi.waitFor(() =>
      expect(app.getAccountState()).toMatchObject({ status: 'switching', pendingCount: 1 }),
    );
    forgetRequests();

    comeOnline();
    show('visible');
    await settled();
    expect(server.routes).toEqual([]);

    // Ana revient : sa file part.
    vi.mocked(server.onSession).mockReturnValue(sessionOf(ana));
    await app.refreshAccount();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    expect(server.pushes[0]).toMatchObject({ accountId: ana.id });
  });

  test('pendant qu’un cycle attend celui d’un autre onglet : il ne part jamais', async () => {
    const app = await openStarted();
    const finishCycle = holdCycle();
    await app.create();
    await settled();

    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ben));
    await app.refreshAccount();
    expect(app.getAccountState()).toMatchObject({ status: 'switching', pendingCount: 1 });
    await finishCycle();
    await settled();

    expect(server.routes).toEqual(['get-session']);
  });

  test('passé à Ben : ses modifications partent de sa base, sous son nom', async () => {
    const app = await openStarted();
    const anaStream = stream();
    changeInOtherTab(ben);
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ben));
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));

    await app.create(listId);

    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    expect(server.pushes[0]).toMatchObject({ accountId: ben.id, entries: [{ rowId: listId }] });
    for (const { accountId } of server.pulls) expect(accountId).toBe(ben.id);
    expect(anaStream.readyState).toBe(FakeEventSource.CLOSED);
  });

  test('Ben arrive pendant un envoi d’Ana : la réponse ne touche pas sa base', async () => {
    const app = await openStarted();
    const answer = hold({ lastSeq: 1, refused: [] });
    vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
    await app.create();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    visibility = 'hidden'; // la file de Ben reste en attente
    changeInOtherTab(ben);
    await app.create();

    answer.arrive();
    await settled();

    expect(server.pushes).toHaveLength(1);
    expect(app.database().name).toBe(`frigolo-${ben.id}`);
    expect(await app.database().outbox.toCollection().primaryKeys()).toEqual([1]);
  });

  test('la base du même compte est effacée puis rouverte : le moteur suit la nouvelle, sans message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = await openStarted();
    const former = app.database();
    const received = hold({
      lists: [{ version: 1, complete: true, list, items: [] }],
      removed: [],
    });
    vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
    comeOnline();
    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));

    // Un autre onglet se déconnecte, puis Ana se reconnecte.
    await Dexie.delete(former.name);
    received.arrive();
    await settled();
    expect(await Dexie.getDatabaseNames()).toEqual([]);
    forgetRequests();
    vi.spyOn(server, 'onSession').mockReturnValue(sessionOf(ana));
    await app.refreshAccount();

    await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
    expect(app.database()).not.toBe(former);
    expect(server.pulls[0]?.lists).toEqual({});
    await app.create();
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
    expect(log).not.toHaveBeenCalled();
  });

  test('arrêter le moteur retire tout', async () => {
    const app = await openApp();
    vi.spyOn(server, 'onPull').mockImplementation(() => failWith(502));
    useFakeTimers();
    const stop = app.start();
    await advance(0);
    expect(server.routes).toEqual(['pull']);

    stop();
    comeOnline();
    show('visible');
    await app.create();
    changeInOtherTab(ben);
    await advance(120_000);

    expect(server.routes.filter((route) => route !== 'get-session')).toEqual(['pull']);
  });
});

test.each([
  { answer: 'réussi', response: { lists: [], removed: [] } },
  { answer: 'en échec', response: failWith(502) },
  { answer: 'refusé', response: failWith(401) },
])('arrêté pendant un cycle : une fois $answer, il ne lance plus rien', async ({ response }) => {
  const received = hold(response);
  vi.spyOn(server, 'onPull').mockReturnValueOnce(received.answer);
  const app = await openApp();
  useFakeTimers();
  const stop = app.start();
  await advance(0);
  expect(server.routes).toEqual(['pull']);

  stop();
  received.arrive();
  await advance(0);
  await advance(600_000);

  expect(server.routes).toEqual(['pull']);
  expect(FakeEventSource.opened).toEqual([]);
});

test('sans verrous dans le navigateur, rien ne part', async () => {
  const app = await openApp();
  vi.stubGlobal('navigator', {});

  app.start();
  await settled();
  comeOnline();
  await settled();

  expect(server.routes).toEqual([]);
});

test('demande au navigateur de garder la base, sans attendre la réponse', async () => {
  const persist = vi.fn(() => new Promise<boolean>(() => {}));
  vi.stubGlobal('navigator', { locks: navigator.locks, storage: { persist } });
  const app = await openApp();

  app.start();

  expect(persist).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(server.routes).toEqual(['pull']));
});

test('`link` suit chaque changement, dans la base que lisent tous les onglets', async () => {
  const app = await openApp();
  const links: (SyncLink | undefined)[] = [];
  app.database().device.hook('updating', (changes) => {
    if ('link' in changes) links.push(changes.link as SyncLink);
  });
  const { onPull } = server;
  vi.spyOn(server, 'onPull')
    .mockImplementationOnce(() => failWith(502))
    .mockImplementationOnce(onPull)
    .mockImplementationOnce(() => failWith(500));

  app.start();
  // La base naît « syncing » : le premier cycle ne change que ce qui le suit.
  await vi.waitFor(() => expect(links).toEqual(['unreachable']));
  comeOnline();
  await vi.waitFor(() => expect(links.slice(1)).toEqual(['syncing', 'idle']));
  comeOnline();
  await vi.waitFor(() => expect(links.slice(3)).toEqual(['syncing', 'failed']));
});

describe('le dernier envoi avant de se déconnecter', () => {
  test('rien en attente : 0, sans demande', async () => {
    const app = await openApp();

    const onSending = vi.fn();
    expect(await app.settlePendingChanges(onSending)).toBe(0);
    expect(server.routes).toEqual([]);
    expect(onSending).not.toHaveBeenCalled();
  });

  test('envoie tout, sans rien recevoir', async () => {
    const app = await openApp();
    await app.create();
    await app.create();
    const onSending = vi.fn(() => expect(server.routes).toEqual([]));

    expect(await app.settlePendingChanges(onSending)).toBe(0);
    expect(server.routes).toEqual(['push']);
    // Prévenu avant l'envoi, pour que l'écran dise ce qu'on attend.
    expect(onSending).toHaveBeenCalledOnce();
  });

  test('compte aussi une écriture faite pendant l’envoi', async () => {
    const app = await openApp();
    await app.create();
    const answer = hold({ lastSeq: 1, refused: [] });
    vi.spyOn(server, 'onPush')
      .mockReturnValueOnce(answer.answer)
      .mockImplementation(() => failWith(502));
    const settling = app.settlePendingChanges(() => {});
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));

    await app.create();
    answer.arrive();

    expect(await settling).toBe(1);
  });

  describe('un refus arrive', () => {
    const refuseList = (seq: number): PushResponse => ({
      lastSeq: seq,
      refused: [{ seq, table: 'lists', rowId: listId, reason: 'invalid', row: null }],
    });

    test('pendant l’envoi : le dit une fois, pas au suivant', async () => {
      const app = await openApp();
      await app.create(listId);
      vi.spyOn(server, 'onPush').mockReturnValueOnce(refuseList(1));

      expect(await app.settlePendingChanges(() => {})).toBe('refused');
      expect(await app.database().refused.count()).toBe(1);

      expect(await app.settlePendingChanges(() => {})).toBe(0);
      await app.create();
      expect(await app.settlePendingChanges(() => {})).toBe(0);
    });

    test('mais des modifications attendent encore : rend leur nombre', async () => {
      const app = await openApp();
      await app.create(listId);
      const answer = hold(refuseList(1));
      vi.spyOn(server, 'onPush')
        .mockReturnValueOnce(answer.answer)
        .mockImplementation(() => failWith(502));
      const settling = app.settlePendingChanges(() => {});
      await vi.waitFor(() => expect(server.pushes).toHaveLength(1));

      await app.create();
      answer.arrive();

      expect(await settling).toBe(1);
      expect(await app.database().refused.count()).toBe(1);
    });

    test('par le cycle déjà commencé, juste avant le comptage : le dit aussi', async () => {
      const app = await openApp();
      await app.create(listId);
      const answer = hold(refuseList(1));
      vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
      app.start();
      await vi.waitFor(() => expect(server.pushes).toHaveLength(1));
      const { outbox, refused } = app.database();
      vi.spyOn(outbox, 'count').mockImplementationOnce(
        () =>
          new Dexie.Promise<number>((resolve) => {
            answer.arrive();
            const isRefused = async () => expect(await refused.count()).toBe(1);
            void vi.waitFor(isRefused).then(() => resolve(0));
          }) as ReturnType<typeof outbox.count>,
      );

      expect(await app.settlePendingChanges(() => {})).toBe('refused');
    });

    test('refus illisibles : nombre inconnu', async () => {
      const app = await openApp();
      vi.spyOn(app.database().refused, 'toCollection').mockImplementation(() => {
        throw new Error('illisible');
      });

      expect(await app.settlePendingChanges(() => {})).toBeNull();
    });
  });

  test.each([401, 409, 426, 500, 502])('refusé (%s) : rend ce qui reste', async (status) => {
    const app = await openApp();
    await app.create();
    vi.spyOn(server, 'onPush').mockImplementation(() => failWith(status));

    expect(await app.settlePendingChanges(() => {})).toBe(1);
  });

  test('n’attend pas plus de 10 secondes un serveur muet', async () => {
    const app = await openApp();
    await app.create();
    vi.spyOn(server, 'onPush').mockReturnValue(new Promise(() => {}));
    useFakeTimers();
    const onSettled = vi.fn();
    const settling = app.settlePendingChanges(() => {}).then(onSettled);
    await advance(0);
    expect(server.pushes).toHaveLength(1);

    await advance(9_999);
    expect(onSettled).not.toHaveBeenCalled();
    await advance(1);
    await settling;

    expect(onSettled).toHaveBeenCalledExactlyOnceWith(1);
  });

  test('attend le cycle d’un autre onglet, 10 secondes au plus, puis renonce à envoyer', async () => {
    const app = await openApp();
    await app.create();
    const finishCycle = holdCycle();
    useFakeTimers();
    const settling = app.settlePendingChanges(() => {});
    await advance(10_000);

    expect(await settling).toBe(1);
    await finishCycle();
    await advance(0);
    expect(server.routes).toEqual([]);
  });

  test('file illisible : nombre inconnu, jamais 0', async () => {
    const app = await openApp();
    const { outbox } = app.database();
    vi.spyOn(outbox, 'count').mockImplementation(
      () => Dexie.Promise.reject(new Error('illisible')) as ReturnType<typeof outbox.count>,
    );

    expect(await app.settlePendingChanges(() => {})).toBeNull();
    expect(server.routes).toEqual([]);
  });

  test('le compte change pendant l’envoi : nombre inconnu, rien ne part pour Ben', async () => {
    const app = await openApp();
    await app.create();
    const answer = hold({ lastSeq: 1, refused: [] });
    vi.spyOn(server, 'onPush').mockReturnValueOnce(answer.answer);
    const settling = app.settlePendingChanges(() => {});
    await vi.waitFor(() => expect(server.pushes).toHaveLength(1));

    changeInOtherTab(ben);
    answer.arrive();

    expect(await settling).toBeNull();
    expect(server.pushes.map(({ accountId }) => accountId)).toEqual([ana.id]);
  });
});
