import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Database } from './db/client.ts';
import type { Auth } from './features/auth/index.ts';

export function createApp({ db, auth }: { db: Database; auth: Auth }): Hono {
  const app = new Hono();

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

  return app;
}
