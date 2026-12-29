import type { ServerType } from '@hono/node-server';
import type { Hub } from './sync/index.ts';

const FORCE_CLOSE_MS = 5000;

/** Arrête d'écouter, sans attendre indéfiniment les connexions encore ouvertes. */
export function stopServer(server: ServerType, hub: Hub, onClosed: () => void): void {
  hub.close();
  server.close(onClosed);
  // Sans `unref`, ce délai retiendrait à lui seul un processus qui n'a plus rien à faire.
  setTimeout(() => {
    if ('closeAllConnections' in server) server.closeAllConnections();
  }, FORCE_CLOSE_MS).unref();
}
