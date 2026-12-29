/** La base du navigateur, lue et remplie directement : aucun écran ne le fait encore. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

interface PendingEntry {
  rowId: string;
  op: 'create' | 'update';
  fields: Record<string, unknown>;
}

/** Les bases de comptes présentes dans ce navigateur. */
export function accountDatabases(page: Page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(({ name }) => name ?? '');
    return names.filter((name) => name.startsWith('frigolo-'));
  });
}

/** Attend la base du compte affiché. */
async function accountDatabase(page: Page): Promise<string> {
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  const [name = ''] = await accountDatabases(page);
  return name;
}

/** Ajoute à la file, sans que le moteur de synchro le voie : il ne suit que les écritures de l'app. */
export async function addToOutbox(page: Page, entries: PendingEntry[]): Promise<string> {
  const name = await accountDatabase(page);
  const clientId = crypto.randomUUID();
  await page.evaluate(
    async ({ name, clientId, entries }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction('outbox', 'readwrite');
      for (const entry of entries) {
        transaction.objectStore('outbox').add({ clientId, table: 'lists', ...entry });
      }
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = reject;
      });
      db.close();
    },
    { name, clientId, entries },
  );
  return name;
}

/** Tout le contenu d'une table. */
export async function readTable(page: Page, table: 'lists' | 'outbox'): Promise<unknown[]> {
  const name = await accountDatabase(page);
  return page.evaluate(
    ({ name, table }) =>
      new Promise<unknown[]>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const reading = db.transaction(table).objectStore(table).getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            db.close();
            resolve(reading.result);
          };
        };
      }),
    { name, table },
  );
}
