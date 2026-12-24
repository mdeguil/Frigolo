import { db } from '@/data/db';
import { OPEN_COUNT_ID, type OpenCountRow } from './queries';

/** Compte une ouverture de plus de l'app sur cet appareil. */
export async function recordOpening(): Promise<void> {
  await db.writeTransaction(async (tx) => {
    const previous = await tx.getOptional<OpenCountRow>('SELECT value FROM app_meta WHERE id = ?', [
      OPEN_COUNT_ID,
    ]);

    if (previous) {
      await tx.execute('UPDATE app_meta SET value = ? WHERE id = ?', [
        String(Number(previous.value) + 1),
        OPEN_COUNT_ID,
      ]);
    } else {
      await tx.execute('INSERT INTO app_meta (id, value) VALUES (?, ?)', [OPEN_COUNT_ID, '1']);
    }
  });
}
