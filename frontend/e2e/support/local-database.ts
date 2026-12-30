/** La base du navigateur, lue directement : les écrans ne montrent pas tout ce qu'elle garde. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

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

/** Tout le contenu d'une table. */
export async function readTable(
  page: Page,
  table: 'lists' | 'items' | 'outbox' | 'refused' | 'device',
): Promise<unknown[]> {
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
