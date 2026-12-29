import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Database } from './db/client.ts';
import type { Auth } from './features/auth/index.ts';
import { serveApp } from './static.ts';
import { type Hub, syncRoutes } from './sync/index.ts';

const MAX_BODY_SIZE = 64 * 1024;
/** Un envoi de la synchro porte jusqu'à 100 entrées. */
const MAX_SYNC_BODY_SIZE = 256 * 1024;

function limitBody(maxSize: number) {
  return bodyLimit({
    maxSize,
    onError: (context) => context.json({ error: 'payload-too-large' }, 413),
  });
}

interface AppOptions {
  db: Database;
  auth: Auth;
  /** Seule origine dont la synchro accepte les messages. */
  appUrl: string;
  /** Prévient les appareils ouverts. */
  hub: Hub;
  /** Dossier de l'app construite. Sans lui, le serveur ne sert que l'API. */
  appRoot?: string;
}

export function createApp({ db, auth, appUrl, hub, appRoot }: AppOptions): Hono {
  const app = new Hono();

  // Avant les routes : sans limite, une seule requête anonyme peut remplir la mémoire et le journal.
  const limit = limitBody(MAX_BODY_SIZE);
  const syncLimit = limitBody(MAX_SYNC_BODY_SIZE);
  app.use('/api/*', (context, next) =>
    (context.req.path.startsWith('/api/sync/') ? syncLimit : limit)(context, next),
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

  app.route('/api/sync', syncRoutes({ db, auth, appUrl, hub }));

  app.all('/api/*', (context) => context.json({ error: 'not-found' }, 404));

  // Après l'API : une route d'API inconnue ne rend jamais l'app.
  if (appRoot) app.route('/', serveApp(appRoot));

  return app;
}
