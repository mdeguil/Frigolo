import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export type Database = NodePgDatabase;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export function createDatabase(url: string): { db: Database; close: () => Promise<void> } {
  // Sans délai, une base qui ne répond pas bloquerait les requêtes indéfiniment.
  const pool = new pg.Pool({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    // Une transaction bloquée ou abandonnée ne garde pas ses verrous indéfiniment.
    lock_timeout: 5000,
    idle_in_transaction_session_timeout: 10_000,
  });
  // Une erreur sans écouteur arrête Node, et le pool retire le sien d'une connexion qu'il prête.
  pool.on('connect', (client) => {
    // Une coupure peut donner deux erreurs : une seule est signalée.
    client.once('error', (error) =>
      console.error('Connexion à PostgreSQL perdue :', error.message),
    );
    client.on('error', () => {});
  });
  // Le pool répète l'erreur d'une connexion au repos, déjà signalée.
  pool.on('error', () => {});
  return { db: drizzle(pool), close: () => pool.end() };
}
