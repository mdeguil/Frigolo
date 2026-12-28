import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { createDatabase } from './db/client.ts';

const config = readConfig(process.env);
const { db, close } = createDatabase(config.databaseUrl);

const server = serve({ fetch: createApp({ db }).fetch, port: config.port }, ({ port }) => {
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
