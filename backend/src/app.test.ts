import { afterAll, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../test/global-setup.ts';
import { createApp } from './app.ts';
import { createDatabase } from './db/client.ts';
import { createAuth } from './features/auth/index.ts';

const online = createDatabase(testDatabaseUrl);
const offline = createDatabase('postgres://postgres@127.0.0.1:1/absente');
const config = {
  appUrl: 'http://localhost:5173',
  authSecret: 'un-secret-de-test-de-32-caracteres',
  googleClientId: 'identifiant',
  googleClientSecret: 'secret',
};
const app = createApp({ db: online.db, auth: createAuth(config, online.db) });
const offlineApp = createApp({ db: offline.db, auth: createAuth(config, offline.db) });

afterAll(async () => {
  await Promise.all([online.close(), offline.close()]);
});

describe('createApp', () => {
  test('répond quand la base est joignable', async () => {
    const response = await app.request('/api/health');
    expect([response.status, await response.json()]).toEqual([200, { status: 'ok' }]);
  });

  test('répond 503 quand la base est injoignable', async () => {
    expect((await offlineApp.request('/api/health')).status).toBe(503);
  });

  test('confie les demandes de compte à Better Auth', async () => {
    const read = await app.request('/api/auth/get-session');
    expect([read.status, await read.json()]).toEqual([200, null]);

    const write = await app.request('/api/auth/sign-out', {
      method: 'POST',
      headers: { origin: config.appUrl, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(write.status).toBe(200);
  });

  test("une route d'API inconnue répond en JSON", async () => {
    const response = await app.request('/api/nope');
    expect([response.status, await response.json()]).toEqual([404, { error: 'not-found' }]);
  });
});
