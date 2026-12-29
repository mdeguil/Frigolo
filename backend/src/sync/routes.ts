import { pullRequestSchema, pushRequestSchema, SYNC_PROTOCOL } from '@frigolo/shared';
import { type Context, Hono } from 'hono';
import type { Database } from '../db/client.ts';
import type { Auth } from '../features/auth/index.ts';
import { readPull } from './pull.ts';
import { applyPush } from './push.ts';

interface SyncOptions {
  db: Database;
  auth: Auth;
  appUrl: string;
}

interface MessageSchema<Message> {
  safeParse(body: unknown): { success: true; data: Message } | { success: false };
}

export function syncRoutes({ db, auth, appUrl }: SyncOptions): Hono {
  const app = new Hono();

  /** Contrôle l'origine, la session puis le message. Rend la réponse d'erreur au premier refus. */
  async function receive<Message extends { accountId: string }>(
    context: Context,
    schema: MessageSchema<Message>,
  ) {
    // Le cookie part aussi avec une requête lancée par un autre site.
    if (context.req.header('origin') !== appUrl) {
      return context.json({ error: 'bad-origin' }, 403);
    }

    const { headers, response: session } = await auth.api.getSession({
      headers: context.req.raw.headers,
      returnHeaders: true,
    });
    if (!session) return context.json({ error: 'signed-out' }, 401);
    // La lecture peut prolonger la session : le cookie doit suivre.
    for (const cookie of headers.getSetCookie()) {
      context.header('set-cookie', cookie, { append: true });
    }

    const body: unknown = await context.req.json().catch(() => undefined);
    if (typeof body !== 'object' || body === null) {
      return context.json({ error: 'invalid-message' }, 400);
    }
    // Avant le format : un autre protocole peut avoir une tout autre forme.
    if (!('protocol' in body) || body.protocol !== SYNC_PROTOCOL) {
      return context.json({ error: 'update-required' }, 426);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return context.json({ error: 'invalid-message' }, 400);

    // Les onglets partagent la session : la base d'un compte ne part pas avec celle d'un autre.
    if (parsed.data.accountId !== session.user.id) {
      return context.json({ error: 'account-changed' }, 409);
    }
    return { userId: session.user.id, message: parsed.data };
  }

  app.post('/push', async (context) => {
    const received = await receive(context, pushRequestSchema);
    if (received instanceof Response) return received;

    const result = await applyPush(db, received.userId, received.message);
    if (result === 'signed-out') return context.json({ error: 'signed-out' }, 401);
    if (result === 'account-changed') return context.json({ error: 'account-changed' }, 409);
    return context.json(result.response);
  });

  app.post('/pull', async (context) => {
    const received = await receive(context, pullRequestSchema);
    if (received instanceof Response) return received;

    return context.json(await readPull(db, received.userId, received.message));
  });

  return app;
}
