import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
import { dismissRefusedChange } from './mutations';
import { getRefusedChanges, getSyncStatus } from './queries';

beforeEach(async () => {
  const db = openLocalDatabase('ana');
  await db.open();
});

afterEach(async () => {
  await eraseLocalDatabase('ana', NO_LIMIT);
});

test('lit l’état de la synchro et compte ce qui attend', async () => {
  const db = openLocalDatabase('ana');
  expect(await getSyncStatus()).toEqual({ link: 'syncing', pending: 0 });

  const entry = { clientId: 'c', table: 'lists', rowId: '1', op: 'update', fields: {} } as const;
  await db.outbox.bulkAdd([entry, entry] as never);
  await db.device.update('device', { link: 'unreachable' });

  expect(await getSyncStatus()).toEqual({ link: 'unreachable', pending: 2 });
});

test('efface seulement le refus demandé', async () => {
  const db = openLocalDatabase('ana');
  const first = await db.refused.add({ label: 'Courses', reason: 'not-found' });
  await db.refused.add({ label: 'Marché', reason: 'invalid' });

  await dismissRefusedChange(first as number);

  expect(await getRefusedChanges()).toMatchObject([{ label: 'Marché' }]);
  expect(await db.outbox.count()).toBe(0);
});
