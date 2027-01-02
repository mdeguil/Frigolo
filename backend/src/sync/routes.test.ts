import { randomUUID } from 'node:crypto';
import { pullResponseSchema, pushResponseSchema, SYNC_PROTOCOL } from '@frigolo/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import {
  createSignedInUser,
  createTestAuth,
  testAppUrl,
  testAuthConfig,
} from '../../test/signed-in-user.ts';
import { backendPid, deferred, waitUntilBlocking } from '../../test/wait-until-blocked.ts';
import { createApp } from '../app.ts';
import { createDatabase } from '../db/client.ts';
import { createAuth } from '../features/auth/index.ts';
import { lists } from '../features/lists/index.ts';
import { createHub } from './hub.ts';
import { syncClients } from './schema.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const testAuth = createTestAuth(db);
const app = createApp({
  db,
  auth: createAuth(testAuthConfig, db),
  appUrl: testAppUrl,
  hub: createHub(),
});

let ana: Awaited<ReturnType<typeof createSignedInUser>>;
let ben: Awaited<ReturnType<typeof createSignedInUser>>;

beforeAll(async () => {
  ana = await createSignedInUser(testAuth, 'Ana');
  ben = await createSignedInUser(testAuth, 'Ben');
});

afterAll(async () => {
  await database.close();
});

const messages = {
  push: () => ({
    protocol: SYNC_PROTOCOL,
    accountId: ana.user.id,
    clientId: randomUUID(),
    entries: [createEntry(1, 'Courses')],
  }),
  pull: () => ({ protocol: SYNC_PROTOCOL, accountId: ana.user.id, lists: {} }),
};

function createEntry(seq: number, name: string) {
  return {
    seq,
    table: 'lists',
    rowId: randomUUID(),
    op: 'create',
    fields: { name, createdAt: new Date().toISOString() },
  };
}

interface Sender {
  headers?: Headers;
  /** `null` : sans en-tête `Origin`. */
  origin?: string | null;
}

async function send(route: string, body: unknown, sender: Sender = {}) {
  const { origin = testAppUrl } = sender;
  const headers = new Headers(sender.headers ?? ana.headers);
  headers.set('content-type', 'application/json');
  if (origin !== null) headers.set('origin', origin);
  const response = await app.request(`/api/sync/${route}`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

/** Ce qu'un envoi d'Ana ou de Ben aurait pu écrire. */
async function stored() {
  const owned = (userId: string) => db.select().from(lists).where(eq(lists.ownerId, userId));
  const clients = (userId: string) =>
    db.select().from(syncClients).where(eq(syncClients.userId, userId));
  return [
    await owned(ana.user.id),
    await owned(ben.user.id),
    await clients(ana.user.id),
    await clients(ben.user.id),
  ];
}

describe.each(['push', 'pull'] as const)('POST /api/sync/%s', (route) => {
  test('répond à un message valide', async () => {
    const response = await send(route, messages[route]());

    expect(response.status).toBe(200);
    const schema = route === 'push' ? pushResponseSchema : pullResponseSchema;
    expect(schema.safeParse(response.body).success).toBe(true);
  });

  test('refuse plus de 256 Ko', async () => {
    const response = await send(route, { ...messages[route](), padding: 'a'.repeat(256 * 1024) });

    expect([response.status, response.body]).toEqual([413, { error: 'payload-too-large' }]);
  });

  test.each([
    ['absente', null],
    ['différente', 'https://pirate.example'],
  ])('refuse une origine %s', async (_case, origin) => {
    const before = await stored();

    const response = await send(route, messages[route](), { origin });

    expect([response.status, response.body]).toEqual([403, { error: 'bad-origin' }]);
    expect(await stored()).toEqual(before);
  });

  test('refuse une personne sans session', async () => {
    const before = await stored();

    const response = await send(route, messages[route](), { headers: new Headers() });

    expect([response.status, response.body]).toEqual([401, { error: 'signed-out' }]);
    expect(await stored()).toEqual(before);
  });

  test.each([SYNC_PROTOCOL - 1, SYNC_PROTOCOL + 1])(
    'demande la mise à jour du protocole %i, avant de lire le reste',
    async (protocol) => {
      const response = await send(route, { protocol, quoi: 'un format inconnu' });

      expect([response.status, response.body]).toEqual([426, { error: 'update-required' }]);
    },
  );

  test.each([
    ['qui n’est pas du JSON', '{'],
    ['qui n’est pas un objet', 'null'],
    ['incomplet', { protocol: SYNC_PROTOCOL }],
  ])('refuse un message %s', async (_case, body) => {
    const response = await send(route, body);

    expect([response.status, response.body]).toEqual([400, { error: 'invalid-message' }]);
  });

  test('refuse le message d’un autre compte que celui de la session', async () => {
    const before = await stored();

    const response = await send(route, messages[route](), { headers: ben.headers });

    expect([response.status, response.body]).toEqual([409, { error: 'account-changed' }]);
    expect(await stored()).toEqual(before);
  });
});

test('refuse l’appareil d’un autre compte', async () => {
  const message = messages.push();
  await send('push', message);
  const before = await stored();

  const response = await send(
    'push',
    { ...message, accountId: ben.user.id, entries: [createEntry(2, 'Pirate')] },
    { headers: ben.headers },
  );

  expect([response.status, response.body]).toEqual([409, { error: 'account-changed' }]);
  expect(await stored()).toEqual(before);
});

test('répond 401 quand le compte est supprimé pendant l’envoi', async () => {
  const dora = await createSignedInUser(testAuth, 'Dora');
  const locked = deferred<number>();
  const commit = deferred<void>();
  // La suppression n'est pas encore validée quand la session est lue.
  const deleting = db.transaction(async (tx) => {
    await tx.execute(sql`delete from "user" where id = ${dora.user.id}`);
    locked.resolve(await backendPid(tx));
    await commit.promise;
  });
  const pid = await locked.promise;

  const sending = send(
    'push',
    { ...messages.push(), accountId: dora.user.id },
    { headers: dora.headers },
  );
  await waitUntilBlocking(db, pid);
  commit.resolve();
  await deleting;

  const response = await sending;
  expect([response.status, response.body]).toEqual([401, { error: 'signed-out' }]);
});

test('accepte le plus lourd des envois permis', async () => {
  // Chaque caractère `\u0001` prend six octets en JSON.
  const entries = Array.from({ length: 100 }, (_, index) =>
    createEntry(index + 1, '\u0001'.repeat(200)),
  );

  const response = await send('push', { ...messages.push(), entries });

  expect([response.status, response.body]).toEqual([200, { lastSeq: 100, refused: [] }]);
});

test('une synchro prolonge la session, et le cookie avec', async () => {
  const cleo = await createSignedInUser(testAuth, 'Cléo');
  const soon = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await db.execute(
    sql`update "session" set expires_at = ${soon.toISOString()} where user_id = ${cleo.user.id}`,
  );

  const response = await send(
    'pull',
    { protocol: SYNC_PROTOCOL, accountId: cleo.user.id, lists: {} },
    { headers: cleo.headers },
  );

  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toContain('session_token');
});
