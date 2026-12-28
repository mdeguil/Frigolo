import { createDatabase } from '../src/db/client.ts';
import { migrateDatabase } from '../src/db/migrate.ts';
import { resetDatabase } from './reset-database.ts';

export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/frigolo_test';

/** Chaque exécution de Vitest part d'une base vide, avec les tables à jour. */
export default async function setup(): Promise<void> {
  await resetDatabase(testDatabaseUrl);
  const { db, close } = createDatabase(testDatabaseUrl);
  try {
    await migrateDatabase(db);
  } finally {
    await close();
  }
}
