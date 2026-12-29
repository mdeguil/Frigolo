import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { migrateDatabase } from './db/migrate.ts';
import { createAuth } from './features/auth/index.ts';
import { stopServer } from './shutdown.ts';
import { createHub } from './sync/index.ts';

const config = readConfig(process.env);
const { db, close } = createDatabase(config.databaseUrl);

// La base est à jour avant la première requête.
await migrateDatabase(db);
// En développement, Vite sert l'app : elle n'est pas forcément construite.
const appRoot = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
const isBuilt = existsSync(appRoot);
if (!isBuilt) console.log("L'app n'est pas construite : seule l'API est servie.");
const hub = createHub();
const app = createApp({
  db,
  auth: createAuth(config, db),
  appUrl: config.appUrl,
  hub,
  ...(isBuilt && { appRoot }),
});

const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  console.log(`Frigolo écoute sur le port ${port}`);
});

// Les requêtes en cours se terminent avant la fermeture de la base ; le processus s'arrête ensuite.
let isStopping = false;
function stop(): void {
  if (isStopping) return;
  isStopping = true;
  stopServer(server, hub, () => close());
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
