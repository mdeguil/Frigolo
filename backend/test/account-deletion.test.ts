import { randomUUID } from 'node:crypto';
import { EXPECTED_ACCOUNT_HEADER } from '@frigolo/shared';
import { count, eq } from 'drizzle-orm';
import { afterAll, expect, test } from 'vitest';
import { createDatabase } from '../src/db/client.ts';
import { listMembers, lists, listsSync } from '../src/features/lists/index.ts';
import { syncClients } from '../src/sync/schema.ts';
import { testDatabaseUrl } from './global-setup.ts';
import { createSignedInUser, createTestAuth, testAppUrl } from './signed-in-user.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);

afterAll(async () => {
  await database.close();
});

/** Une personne avec une liste et un appareil qui a synchronisé. */
async function createUserWithData(name: string) {
  const signedIn = await createSignedInUser(auth, name);
  const { id } = signedIn.user;
  await db.transaction((tx) =>
    listsSync.apply(tx, id, {
      seq: 1,
      table: 'lists',
      rowId: randomUUID(),
      op: 'create',
      fields: { name: 'Courses', createdAt: new Date().toISOString() },
    }),
  );
  await db.insert(syncClients).values({ clientId: randomUUID(), userId: id });
  return signedIn;
}

async function countRows(userId: string) {
  const [owned] = await db.select({ n: count() }).from(lists).where(eq(lists.ownerId, userId));
  const [memberships] = await db
    .select({ n: count() })
    .from(listMembers)
    .where(eq(listMembers.userId, userId));
  const [clients] = await db
    .select({ n: count() })
    .from(syncClients)
    .where(eq(syncClients.userId, userId));
  return { lists: owned?.n, listMembers: memberships?.n, syncClients: clients?.n };
}

test('supprimer le compte efface ses listes et ses appareils', async () => {
  const ana = await createUserWithData('Ana');
  const ben = await createUserWithData('Ben');
  expect(await countRows(ana.user.id)).toEqual({ lists: 1, listMembers: 1, syncClients: 1 });

  const headers = new Headers(ana.headers);
  headers.set('origin', testAppUrl);
  headers.set('content-type', 'application/json');
  headers.set(EXPECTED_ACCOUNT_HEADER, ana.user.id);
  const response = await auth.handler(
    new Request(`${testAppUrl}/api/auth/delete-user`, { method: 'POST', headers, body: '{}' }),
  );

  expect(response.status).toBe(200);
  expect(await countRows(ana.user.id)).toEqual({ lists: 0, listMembers: 0, syncClients: 0 });
  expect(await countRows(ben.user.id)).toEqual({ lists: 1, listMembers: 1, syncClients: 1 });
});
