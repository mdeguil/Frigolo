import { sql } from 'drizzle-orm';
import { afterEach, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { backendPid } from '../../test/wait-until-blocked.ts';
import { createDatabase, type Database } from './client.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

test('limite l’attente d’un verrou et les transactions abandonnées', async () => {
  const { db, close } = createDatabase(testDatabaseUrl);
  try {
    const { rows } = await db.execute(sql`
      select current_setting('lock_timeout') as lock,
             current_setting('idle_in_transaction_session_timeout') as idle
    `);
    expect(rows).toEqual([{ lock: '5s', idle: '10s' }]);
  } finally {
    await close();
  }
});

/** Ce que fait un redémarrage de PostgreSQL, puis le temps que la coupure soit reçue. */
async function cut(other: Database, pid: number) {
  await other.execute(sql`select pg_terminate_backend(${pid}, 1000)`);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

test.each(['pendant une transaction', 'au repos'])(
  'survit à une connexion coupée %s, et la signale une fois',
  async (moment) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const database = createDatabase(testDatabaseUrl);
    const other = createDatabase(testDatabaseUrl);
    const { db } = database;
    try {
      if (moment === 'au repos') {
        await cut(other.db, await db.transaction(backendPid));
      } else {
        const transaction = db.transaction(async (tx) => {
          await cut(other.db, await backendPid(tx));
          await tx.execute(sql`select 1`);
        });
        await expect(transaction).rejects.toThrow();
      }

      await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
      expect(logged).toHaveBeenCalledTimes(1);
    } finally {
      await Promise.all([database.close(), other.close()]);
    }
  },
);
