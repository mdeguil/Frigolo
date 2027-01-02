import { randomUUID } from 'node:crypto';
import { SYNC_PROTOCOL } from '@frigolo/shared';
import { serve } from '@hono/node-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import {
  createSignedInUser,
  createTestAuth,
  testAppUrl,
  testAuthConfig,
} from '../../test/signed-in-user.ts';
import { createApp } from '../app.ts';
import { createDatabase } from '../db/client.ts';
import { createAuth } from '../features/auth/index.ts';
import { listsSync } from '../features/lists/index.ts';
import { createHub, type Hub } from './hub.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const testAuth = createTestAuth(db);
const auth = createAuth(testAuthConfig, db);

type User = Awaited<ReturnType<typeof createSignedInUser>>;
let ana: User;
let ben: User;

beforeAll(async () => {
  ana = await createSignedInUser(testAuth, 'Ana');
  ben = await createSignedInUser(testAuth, 'Ben');
});

afterAll(async () => {
  await database.close();
});

/** Le hub, et le nombre d'appareils qu'il a retirés. */
function watchedHub() {
  const hub = createHub();
  const left = vi.fn();
  const watched: Hub = {
    ...hub,
    subscribe(userId, send) {
      const leave = hub.subscribe(userId, send);
      return () => {
        leave();
        left();
      };
    },
  };
  return { hub: watched, left };
}

let hub: Hub;
let left: ReturnType<typeof watchedHub>['left'];
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  ({ hub, left } = watchedHub());
  app = createApp({ db, auth, appUrl: testAppUrl, hub });
});

/** Lit un flux bloc par bloc : un événement ou un commentaire. `undefined` : le flux est fini. */
function blocks(response: Response) {
  if (!response.body) throw new Error('Réponse sans corps');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return async function next(): Promise<string | undefined> {
    while (!buffer.includes('\n\n')) {
      const { done, value } = await reader.read();
      if (done) return undefined;
      buffer += value;
    }
    const end = buffer.indexOf('\n\n');
    const block = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    return block;
  };
}

const announced = (id: string, version: number) =>
  `event: list\ndata: ${JSON.stringify({ id, version })}`;

function createEntry(seq: number, name: string) {
  return {
    seq,
    table: 'lists',
    rowId: randomUUID(),
    op: 'create',
    fields: { name, createdAt: new Date().toISOString() },
  };
}

async function push(sender: User, ...entries: ReturnType<typeof createEntry>[]) {
  const headers = new Headers(sender.headers);
  headers.set('content-type', 'application/json');
  headers.set('origin', testAppUrl);
  return app.request('/api/sync/push', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      protocol: SYNC_PROTOCOL,
      accountId: sender.user.id,
      clientId: randomUUID(),
      entries,
    }),
  });
}

describe('GET /api/sync/events', () => {
  let server: ReturnType<typeof serve>;
  let url: string;
  let devices: AbortController[];

  beforeEach(async () => {
    devices = [];
    const port = await new Promise<number>((resolve) => {
      server = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
    });
    url = `http://localhost:${port}/api/sync/events`;
  });

  afterEach(async () => {
    for (const device of devices) device.abort();
    if ('closeAllConnections' in server) server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });

  async function open(user: User) {
    const device = new AbortController();
    devices.push(device);
    const response = await fetch(url, { headers: user.headers, signal: device.signal });
    const next = blocks(response);
    // Le bloc d'ouverture doit arriver tout de suite, pas avec le premier signal des 25 s.
    const opening = await Promise.race([next(), delay(1000).then(() => 'rien')]);
    return { response, opening, next, leave: () => device.abort() };
  }

  test('livre un premier bloc dès l’ouverture, sans aucune annonce', async () => {
    const { opening } = await open(ana);

    expect(opening).toBe(': ouvert');
  });

  test('prévient tous les appareils d’un compte, sans nom ni contenu', async () => {
    const phone = await open(ana);
    const laptop = await open(ana);
    expect(phone.response.status).toBe(200);
    expect(phone.response.headers.get('content-type')).toBe('text/event-stream');
    const entry = createEntry(1, 'Courses');

    expect((await push(ana, entry)).status).toBe(200);

    expect(await phone.next()).toBe(announced(entry.rowId, 1));
    expect(await laptop.next()).toBe(announced(entry.rowId, 1));
  });

  test('ne prévient pas un autre compte', async () => {
    const other = await open(ben);
    const forAna = createEntry(1, 'Courses');
    const forBen = createEntry(1, 'Bricolage');

    await push(ana, forAna);
    await push(ben, forBen);

    // La première annonce reçue est la sienne : celle d'Ana n'est pas partie vers lui.
    expect(await other.next()).toBe(announced(forBen.rowId, 1));
  });

  test('refuse une personne sans session', async () => {
    const response = await fetch(url);

    expect([response.status, await response.json()]).toEqual([401, { error: 'signed-out' }]);
  });

  test('retire un appareil parti, et prévient encore les autres', async () => {
    const gone = await open(ana);
    const staying = await open(ana);

    gone.leave();
    await vi.waitFor(() => expect(left).toHaveBeenCalledOnce());
    const entry = createEntry(1, 'Courses');

    expect((await push(ana, entry)).status).toBe(200);
    expect(await staying.next()).toBe(announced(entry.rowId, 1));
  });

  test('annonce à un appareil parti mais pas encore retiré, sans dommage', async () => {
    const gone = await open(ana);
    const staying = await open(ana);

    gone.leave();
    // Aussitôt : le serveur n'a pas encore vu le départ.
    hub.announce([{ id: 'liste', version: 1, memberIds: [ana.user.id] }]);
    expect(left).not.toHaveBeenCalled();
    const entry = createEntry(1, 'Courses');

    expect((await push(ana, entry)).status).toBe(200);
    expect(await staying.next()).toBe(announced('liste', 1));
    expect(await staying.next()).toBe(announced(entry.rowId, 1));
    expect((await fetch(new URL('/api/health', url))).status).toBe(200);
    // Le test dure jusqu'au retrait : une erreur venue avec le départ le fait échouer.
    await vi.waitFor(() => expect(left).toHaveBeenCalledOnce());
  });

  test('termine les flux à la fermeture du hub, et le serveur s’arrête aussitôt', async () => {
    const phone = await open(ana);

    hub.close();
    const closed = new Promise((resolve) => server.close(resolve));

    expect(await phone.next()).toBeUndefined();
    // Bien avant les 5 s après lesquelles Node ferme de lui-même une connexion au repos.
    await expect(
      Promise.race([closed.then(() => 'arrêté'), delay(1000).then(() => 'encore ouvert')]),
    ).resolves.toBe('arrêté');
  });

  test('termine aussitôt un flux ouvert après la fermeture du hub', async () => {
    hub.close();

    const late = await open(ana);

    expect(await late.next()).toBeUndefined();
    await vi.waitFor(() => expect(left).toHaveBeenCalledOnce());
  });

  test('n’annonce rien quand l’envoi est annulé par une erreur', async () => {
    const phone = await open(ana);
    const apply = listsSync.apply;
    const failing = vi
      .spyOn(listsSync, 'apply')
      .mockImplementationOnce(apply)
      .mockRejectedValueOnce(new Error('panne'));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const failed = await push(ana, createEntry(1, 'Annulée'), createEntry(2, 'Panne'));

    failing.mockRestore();
    logged.mockRestore();
    expect(failed.status).toBe(500);
    const entry = createEntry(1, 'Courses');
    await push(ana, entry);
    expect(await phone.next()).toBe(announced(entry.rowId, 1));
  });
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('durée d’un flux', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function open() {
    const response = await app.request('/api/sync/events', { headers: ana.headers });
    return blocks(response);
  }

  test('envoie un commentaire toutes les 25 secondes', async () => {
    const next = await open();
    expect(await next()).toBe(': ouvert');
    const first = next();
    const received = vi.fn();
    void first.then(received);

    await vi.advanceTimersByTimeAsync(24_999);
    expect(received).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBe(': ouvert');
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await next()).toBe(': ouvert');
    hub.close();
  });

  test('est fermé par le serveur après 15 minutes', async () => {
    const next = await open();
    let comments = 0;
    const reading = (async () => {
      while ((await next()) !== undefined) comments += 1;
    })();

    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
    expect(left).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await reading;

    expect(left).toHaveBeenCalledOnce();
    // Un à l'ouverture, puis un toutes les 25 s.
    expect(comments).toBe(36);
    expect(vi.getTimerCount()).toBe(0);
  });
});
