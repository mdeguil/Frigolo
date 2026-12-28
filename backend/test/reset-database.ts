import { fileURLToPath } from 'node:url';
import pg from 'pg';

/**
 * Supprime puis recrée la base nommée dans l'URL, en passant par la base `postgres` du même serveur.
 * Seules les bases de test sont acceptées : leurs données sont perdues.
 */
export async function resetDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (!/_(test|e2e)$/.test(name)) {
    throw new Error(`Base « ${name} » refusée : son nom doit finir par _test ou _e2e.`);
  }

  target.pathname = '/postgres';
  const client = new pg.Client({ connectionString: target.href });
  await client.connect();
  try {
    const database = pg.escapeIdentifier(name);
    await client.query(`drop database if exists ${database} with (force)`);
    await client.query(`create database ${database}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL manque.');
  await resetDatabase(url);
}
