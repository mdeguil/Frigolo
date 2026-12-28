import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Database } from './db/client.ts';

export function createApp({ db }: { db: Database }): Hono {
  const app = new Hono();

  app.get('/api/health', async (context) => {
    try {
      await db.execute(sql`select 1`);
    } catch {
      return context.json({ status: 'unavailable' }, 503);
    }
    return context.json({ status: 'ok' });
  });

  app.all('/api/*', (context) => context.json({ error: 'not-found' }, 404));

  return app;
}
