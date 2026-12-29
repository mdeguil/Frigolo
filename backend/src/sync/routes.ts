import { pullRequestSchema, pushRequestSchema, SYNC_PROTOCOL } from '@frigolo/shared';
import { type Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Database } from '../db/client.ts';
import type { Auth } from '../features/auth/index.ts';
import type { Hub } from './hub.ts';
import { readPull } from './pull.ts';
import { applyPush } from './push.ts';

interface SyncOptions {
  db: Database;
  auth: Auth;
  appUrl: string;
  hub: Hub;
}

/** Un signal régulier : un intermédiaire coupe une connexion muette. */
const KEEP_ALIVE_MS = 25_000;
/** Le navigateur se reconnecte ensuite, et la session est revérifiée. */
const MAX_STREAM_MS = 15 * 60_000;
/** Une ligne qui commence par « : » est ignorée par le navigateur. */
const COMMENT = ': ouvert\n\n';

interface MessageSchema<Message> {
  safeParse(body: unknown): { success: true; data: Message } | { success: false };
}

export function syncRoutes({ db, auth, appUrl, hub }: SyncOptions): Hono {
  const app = new Hono();

  async function readSession(context: Context) {
    const { headers, response: session } = await auth.api.getSession({
      headers: context.req.raw.headers,
      returnHeaders: true,
    });
    if (!session) return null;
    // La lecture peut prolonger la session : le cookie doit suivre.
    for (const cookie of headers.getSetCookie()) {
      context.header('set-cookie', cookie, { append: true });
    }
    return session;
  }

  /** Contrôle l'origine, la session puis le message. Rend la réponse d'erreur au premier refus. */
  async function receive<Message extends { accountId: string }>(
    context: Context,
    schema: MessageSchema<Message>,
  ) {
    // Le cookie part aussi avec une requête lancée par un autre site.
    if (context.req.header('origin') !== appUrl) {
      return context.json({ error: 'bad-origin' }, 403);
    }

    const session = await readSession(context);
    if (!session) return context.json({ error: 'signed-out' }, 401);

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
    // La transaction est validée : un appareil prévenu lit bien la nouvelle version.
    hub.announce(result.changes);
    return context.json(result.response);
  });

  app.post('/pull', async (context) => {
    const received = await receive(context, pullRequestSchema);
    if (received instanceof Response) return received;

    return context.json(await readPull(db, received.userId, received.message));
  });

  // Sans contrôle d'origine : le navigateur n'en envoie pas ici, et un autre site ne peut pas lire
  // la réponse.
  app.get('/events', async (context) => {
    const session = await readSession(context);
    if (!session) return context.json({ error: 'signed-out' }, 401);

    const response = streamSSE(context, async (stream) => {
      let end = () => {};
      const ended = new Promise<void>((resolve) => {
        end = resolve;
      });
      // Ces écritures n'échouent pas quand l'appareil est parti : Hono les ignore.
      const unsubscribe = hub.subscribe(session.user.id, (announcement) => {
        void stream.writeSSE({ event: 'list', data: JSON.stringify(announcement) });
      });
      // Après l'abonnement, pour ne perdre aucune annonce. Ce premier octet ouvre le flux côté
      // navigateur : le proxy de Vite retient les en-têtes jusqu'à lui.
      void stream.write(COMMENT);
      const keepAlive = setInterval(() => void stream.write(COMMENT), KEEP_ALIVE_MS);
      const expiry = setTimeout(end, MAX_STREAM_MS);
      stream.onAbort(end);
      const stopWatching = hub.onClose(end);

      await ended;

      clearInterval(keepAlive);
      clearTimeout(expiry);
      stopWatching();
      unsubscribe();
    });
    // La connexion se ferme avec le flux : restée au repos, elle retarderait l'arrêt du serveur.
    response.headers.set('connection', 'close');
    return response;
  });

  return app;
}
