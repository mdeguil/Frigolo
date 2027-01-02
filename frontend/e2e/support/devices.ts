/** D'autres navigateurs, à côté de celui du parcours : ceux du même compte ou d'un autre. */
import type { Browser, Page } from '@playwright/test';
import { expect, type SignedInUser, type SignIn } from './fixtures';
import { readTable } from './local-database';

/**
 * Ouvre l'app dans un navigateur neuf : avec `user`, une autre session de ce compte, sinon un autre compte.
 * Rend la main une fois le flux d'annonces ouvert : sans recharger, la page suivra les changements. Fermer
 * le navigateur avec `page.context().close()`.
 */
export async function openDevice(
  { browser, baseURL, signIn }: { browser: Browser; baseURL: string | undefined; signIn: SignIn },
  user?: SignedInUser,
  path = '/',
): Promise<Page> {
  const context = await browser.newContext({ baseURL: baseURL ?? '' });
  await signIn(context, user);
  const page = await context.newPage();
  const listening = page.waitForResponse('**/api/sync/events');
  await page.goto(path);
  await listening;
  return page;
}

/**
 * Attend que cette page ait reçu tout ce que le serveur lui donne. `pulledAt` s'écrit avec ce qui est reçu :
 * écrit depuis son ouverture, il le contient.
 */
export async function waitForFullPull(page: Page) {
  const openedAt = await page.evaluate(() => new Date(performance.timeOrigin).toISOString());
  await expect
    .poll(async () => {
      const [device] = (await readTable(page, 'device')) as { pulledAt: string | null }[];
      return (device?.pulledAt ?? '') > openedAt;
    })
    .toBe(true);
}
