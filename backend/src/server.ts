import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { migrateDatabase } from './db/migrate.ts';
import { createAuth } from './features/auth/index.ts';

const config = readConfig(process.env);
const { db, close } = createDatabase(config.databaseUrl);

// La base est à jour avant la première requête.
await migrateDatabase(db);
const app = createApp({ db, auth: createAuth(config, db) });

const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  console.log(`Frigolo écoute sur le port ${port}`);
});

// Les requêtes en cours se terminent avant la fermeture de la base ; le processus s'arrête ensuite.
let isStopping = false;
function stop(): void {
  if (isStopping) return;
  isStopping = true;
  server.close(() => close());
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
