import { getLocalDatabase, type RefusedChange, type SyncLink } from '@/data/local-database';

/** Le dernier cycle de synchro, et le nombre de modifications qui attendent d'être envoyées. */
export function getSyncStatus(): Promise<{ link: SyncLink; pending: number }> {
  const db = getLocalDatabase();

  return db.transaction('r', db.outbox, db.device, async () => ({
    link: (await db.device.get('device'))?.link ?? 'idle',
    pending: await db.outbox.count(),
  }));
}

export function getRefusedChanges(): Promise<RefusedChange[]> {
  return getLocalDatabase().refused.toArray();
}
