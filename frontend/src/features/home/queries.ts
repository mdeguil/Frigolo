import { db } from '@/data/db';
import type { Database } from '@/data/schema';

export const OPEN_COUNT_ID = 'open_count';

export type OpenCountRow = Pick<Database['app_meta'], 'value'>;

/** Nombre d'ouvertures de l'app sur cet appareil. */
export async function getOpenCount(): Promise<number> {
  const { value } = await db.get<OpenCountRow>('SELECT value FROM app_meta WHERE id = ?', [
    OPEN_COUNT_ID,
  ]);

  return Number(value);
}
