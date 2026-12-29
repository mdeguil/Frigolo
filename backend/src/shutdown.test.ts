import { serve } from '@hono/node-server';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { stopServer } from './shutdown.ts';
import { createHub } from './sync/index.ts';

afterEach(() => {
  vi.useRealTimers();
});

async function listen(fetchHandler: () => Response | Promise<Response>) {
  let server: ReturnType<typeof serve> | undefined;
  const port = await new Promise<number>((resolve) => {
    server = serve({ fetch: fetchHandler, port: 0 }, (info) => resolve(info.port));
  });
  if (!server) throw new Error('Serveur absent');
  return { server, url: `http://localhost:${port}` };
}

describe('stopServer', () => {
  test('ferme le hub avant le serveur', async () => {
    const { server } = await listen(() => new Response('ok'));
    const hub = createHub();
    const hubClosed = vi.fn();
    hub.onClose(() => hubClosed({ listening: server.listening }));

    await new Promise<void>((resolve) => stopServer(server, hub, resolve));

    expect(hubClosed.mock.calls).toEqual([[{ listening: true }]]);
    expect(server.listening).toBe(false);
  });

  test('coupe après 5 secondes les connexions qui restent', async () => {
    const arrived = vi.fn();
    const { server, url } = await listen(() => {
      arrived();
      return new Promise<Response>(() => {});
    });
    const request = fetch(url).then(
      () => 'répondu',
      () => 'coupé',
    );
    await vi.waitFor(() => expect(arrived).toHaveBeenCalled());
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const closed = vi.fn();

    const done = new Promise<void>((resolve) =>
      stopServer(server, createHub(), () => {
        closed();
        resolve();
      }),
    );
    await vi.advanceTimersByTimeAsync(4999);
    expect(closed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await done;

    expect(await request).toBe('coupé');
  });
});
