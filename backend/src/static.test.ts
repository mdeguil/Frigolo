import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serveApp } from './static.ts';

let folder: string;
let app: ReturnType<typeof serveApp>;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'frigolo-static-'));
  const root = join(folder, 'dist');
  await mkdir(join(root, 'assets'), { recursive: true });
  await Promise.all([
    writeFile(join(root, 'index.html'), '<title>Frigolo</title>'),
    writeFile(join(root, 'sw.js'), '// service worker'),
    writeFile(join(root, 'assets', 'a-1234.js'), '// app'),
    // Hors du dossier servi.
    writeFile(join(folder, 'secret.txt'), 'secret'),
  ]);
  app = serveApp(root);
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('serveApp', () => {
  test.each([
    ['/', 200, 'no-cache'],
    ['/account', 200, 'no-cache'], // route de l'app : rend index.html
    ['/sw.js', 200, 'no-cache'],
    ['/assets/a-1234.js', 200, 'public, max-age=31536000, immutable'],
    ['/assets/', 200, 'no-cache'], // rend index.html, qui ne doit pas rester en cache
  ])('%s répond %i avec le cache %s', async (path, status, cache) => {
    const response = await app.request(path);
    expect([response.status, response.headers.get('cache-control')]).toEqual([status, cache]);
  });

  test("une route de l'app rend la page d'accueil", async () => {
    const response = await app.request('/account');
    expect(await response.text()).toBe('<title>Frigolo</title>');
    expect(response.headers.get('content-type')).toContain('text/html');
  });

  test.each(['/assets/ancien.js', '/workbox-ancien.js'])(
    "%s, fichier d'une ancienne version, répond 404 et pas la page d'accueil",
    async (path) => {
      expect((await app.request(path)).status).toBe(404);
    },
  );

  test.each([
    ['GET', '/..%2fsecret.txt'],
    ['GET', '/assets/%2e%2e%2f%2e%2e%2fsecret.txt'],
    ['POST', '/sw.js'],
  ])('%s %s ne livre aucun fichier', async (method, path) => {
    const response = await app.request(path, { method });
    expect(response.status).toBe(404);
  });
});
