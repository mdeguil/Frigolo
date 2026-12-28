import { afterAll, describe, expect, test } from 'vitest';
import { testDatabaseUrl } from '../test/global-setup.ts';
import { createApp } from './app.ts';
import { createDatabase } from './db/client.ts';

const online = createDatabase(testDatabaseUrl);
const offline = createDatabase('postgres://postgres@127.0.0.1:1/absente');
const app = createApp({ db: online.db });
const offlineApp = createApp({ db: offline.db });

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

  test("une route d'API inconnue répond en JSON", async () => {
    const response = await app.request('/api/nope');
    expect([response.status, await response.json()]).toEqual([404, { error: 'not-found' }]);
  });
});
