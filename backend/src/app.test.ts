import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../test/global-setup.ts';
import { createApp } from './app.ts';
import { createDatabase } from './db/client.ts';
import { createAuth } from './features/auth/index.ts';
import { createHub } from './sync/index.ts';

const online = createDatabase(testDatabaseUrl);
const offline = createDatabase('postgres://postgres@127.0.0.1:1/absente');
const config = {
  appUrl: 'http://localhost:5173',
  authSecret: 'un-secret-de-test-de-32-caracteres',
  googleClientId: 'identifiant',
  googleClientSecret: 'secret',
};
const app = createApp({
  db: online.db,
  auth: createAuth(config, online.db),
  appUrl: config.appUrl,
  hub: createHub(),
});
const offlineApp = createApp({
  db: offline.db,
  auth: createAuth(config, offline.db),
  appUrl: config.appUrl,
  hub: createHub(),
});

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

  test.each(['sign-in', 'sign-up'])('refuse %s par mot de passe', async (action) => {
    // Better Auth signale ces refus attendus : ils ne doivent pas remplir la sortie des tests.
    const silenced = vi.spyOn(console, 'error').mockImplementation(() => {});
    const email = `${action}@frigolo.test`;

    const response = await app.request(`/api/auth/${action}/email`, {
      method: 'POST',
      headers: { origin: config.appUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ana', email, password: 'un-mot-de-passe-solide' }),
    });

    silenced.mockRestore();
    expect(response.status).toBe(400);
    const { rows } = await online.db.execute(sql`select id from "user" where email = ${email}`);
    expect(rows).toEqual([]);
  });

  test("une route d'API inconnue répond en JSON", async () => {
    const response = await app.request('/api/nope');
    expect([response.status, await response.json()]).toEqual([404, { error: 'not-found' }]);
  });

  describe('taille des requêtes', () => {
    // Un vrai serveur : c'est lui qui voit la différence entre une taille annoncée et des morceaux.
    let server: ReturnType<typeof serve>;
    let signInUrl: string;

    beforeAll(async () => {
      const port = await new Promise<number>((resolve) => {
        server = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
      });
      signInUrl = `http://localhost:${port}/api/auth/sign-in/social`;
    });

    afterAll(async () => {
      await new Promise((resolve) => server.close(resolve));
    });

    describe.each([
      ['une taille annoncée', (text: string) => text],
      // Un flux n'a pas de taille connue : il part par morceaux, sans `Content-Length`.
      ['un envoi par morceaux', (text: string) => new Blob([text]).stream()],
    ])('avec %s', (_, toBody) => {
      const signIn = (callbackURL: string) =>
        fetch(signInUrl, {
          method: 'POST',
          headers: { origin: config.appUrl, 'content-type': 'application/json' },
          body: toBody(JSON.stringify({ provider: 'google', callbackURL })),
          duplex: 'half',
        });

      test('refuse plus de 64 Ko', async () => {
        const response = await signIn(`/${'a'.repeat(64 * 1024)}`);
        expect([response.status, await response.json()]).toEqual([
          413,
          { error: 'payload-too-large' },
        ]);
      });

      test('laisse passer une connexion normale', async () => {
        const response = await signIn('/account');
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ redirect: true });
      });
    });
  });

  test("avec l'app construite, sert l'app et garde l'API", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), 'frigolo-app-'));
    await writeFile(join(appRoot, 'index.html'), '<title>Frigolo</title>');
    const served = createApp({
      db: online.db,
      auth: createAuth(config, online.db),
      appUrl: config.appUrl,
      appRoot,
      hub: createHub(),
    });

    const page = await served.request('/account');
    expect(await page.text()).toBe('<title>Frigolo</title>');
    const unknown = await served.request('/api/nope');
    expect([unknown.status, await unknown.json()]).toEqual([404, { error: 'not-found' }]);

    await rm(appRoot, { recursive: true, force: true });
  });
});
