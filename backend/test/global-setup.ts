import { resetDatabase } from './reset-database.ts';

export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/frigolo_test';

/** Chaque exécution de Vitest part d'une base vide. */
export default async function setup(): Promise<void> {
  await resetDatabase(testDatabaseUrl);
}
