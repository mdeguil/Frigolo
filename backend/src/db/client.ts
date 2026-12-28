import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export type Database = NodePgDatabase;

export function createDatabase(url: string): { db: Database; close: () => Promise<void> } {
  // Sans délai, une base qui ne répond pas bloquerait les requêtes indéfiniment.
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 5000 });
  // Sans écouteur, la coupure d'une connexion au repos arrêterait le serveur.
  pool.on('error', (error) => console.error('Connexion à PostgreSQL perdue :', error.message));
  return { db: drizzle(pool), close: () => pool.end() };
}
