import { type DBAdapter, WASQLiteVFS, type WebDBAdapter } from '@powersync/web';
import { db } from './db';

/**
 * Faux si le navigateur n'offre qu'une base en mémoire, perdue à la fermeture :
 * `vfs: 'auto'` y bascule sans erreur quand OPFS manque.
 */
export function isDatabasePersistent(): boolean {
  const adapter = db.database;
  return isWebAdapter(adapter) && adapter.getConfiguration().vfs !== WASQLiteVFS.InMemoryVfs;
}

function isWebAdapter(adapter: DBAdapter): adapter is WebDBAdapter {
  return 'getConfiguration' in adapter;
}
