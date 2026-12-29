import { expect, test } from './support/fixtures';
import { addToOutbox, readTable } from './support/local-database';

test('une liste créée hors ligne part au retour du réseau, et un autre appareil la reçoit', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();

  // Un second navigateur, avec la session du même compte. Il n'attend que les annonces du serveur.
  const otherContext = await browser.newContext({ baseURL: baseURL ?? '' });
  await otherContext.addCookies(await context.cookies());
  const other = await otherContext.newPage();
  const listening = other.waitForResponse('**/api/sync/events');
  await other.goto('/account');
  await listening;

  await context.setOffline(true);
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await addToOutbox(page, [
    { rowId: id, op: 'create', fields: { name: 'Courses', createdAt } },
    { rowId: id, op: 'update', fields: { name: 'Marché' } },
  ]);
  await context.setOffline(false);

  const received = [{ id, name: 'Marché', createdAt, deletedAt: null, version: 2 }];
  await expect.poll(() => readTable(other, 'lists')).toEqual(received);
  await expect.poll(() => readTable(page, 'lists')).toEqual(received);
  expect(await readTable(page, 'outbox')).toEqual([]);
  await otherContext.close();
});
