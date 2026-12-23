import { type DBAdapter, WASQLiteVFS, type WebDBAdapter } from '@powersync/web';
import { db } from './db';
import type { Database } from './schema';

const OPEN_COUNT_ID = 'open_count';

type OpenCountRow = Pick<Database['app_meta'], 'value'>;

export interface LocalDatabaseCheck {
  /** Nombre d'ouvertures de l'app sur cet appareil, celle-ci comprise. */
  openCount: number;
  /** Faux si le navigateur n'offre qu'une base en mémoire, perdue à la fermeture. */
  persistent: boolean;
}

/** Vérifie la base locale par une vraie écriture, puis une vraie lecture. */
export async function checkLocalDatabase(): Promise<LocalDatabaseCheck> {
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

  const { value } = await db.get<OpenCountRow>('SELECT value FROM app_meta WHERE id = ?', [
    OPEN_COUNT_ID,
  ]);

  return { openCount: Number(value), persistent: isPersistent() };
}

/** `vfs: 'auto'` bascule sans erreur sur une base en mémoire quand OPFS manque. */
function isPersistent(): boolean {
  const adapter = db.database;
  return isWebAdapter(adapter) && adapter.getConfiguration().vfs !== WASQLiteVFS.InMemoryVfs;
}

function isWebAdapter(adapter: DBAdapter): adapter is WebDBAdapter {
  return 'getConfiguration' in adapter;
}
