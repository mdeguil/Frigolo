import { sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { createDatabase } from './client.ts';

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
