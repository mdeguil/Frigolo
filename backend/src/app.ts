import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Database } from './db/client.ts';
import type { Auth } from './features/auth/index.ts';
import { serveApp } from './static.ts';

const MAX_BODY_SIZE = 64 * 1024;

interface AppOptions {
  db: Database;
  auth: Auth;
  /** Dossier de l'app construite. Sans lui, le serveur ne sert que l'API. */
  appRoot?: string;
}

export function createApp({ db, auth, appRoot }: AppOptions): Hono {
  const app = new Hono();

  // Avant les routes : sans limite, une seule requête anonyme peut remplir la mémoire et le journal.
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_SIZE,
      onError: (context) => context.json({ error: 'payload-too-large' }, 413),
    }),
  );

  app.get('/api/health', async (context) => {
    try {
      await db.execute(sql`select 1`);
    } catch {
      return context.json({ status: 'unavailable' }, 503);
    }
    return context.json({ status: 'ok' });
  });

  app.on(['GET', 'POST'], '/api/auth/*', (context) => auth.handler(context.req.raw));

  app.all('/api/*', (context) => context.json({ error: 'not-found' }, 404));

  // Après l'API : une route d'API inconnue ne rend jamais l'app.
  if (appRoot) app.route('/', serveApp(appRoot));

  return app;
}
