import { expect, test } from './support/fixtures';
import { createList, listRow, renameList } from './support/lists';
import { readTable } from './support/local-database';

test('une liste créée hors ligne part au retour du réseau, et un autre appareil la reçoit', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();

  // Un second navigateur, avec la session du même compte. Il n'attend que les annonces du serveur.
  const otherContext = await browser.newContext({ baseURL: baseURL ?? '' });
  await otherContext.addCookies(await context.cookies());
  const other = await otherContext.newPage();
  const listening = other.waitForResponse('**/api/sync/events');
  await other.goto('/');
  await listening;

  await context.setOffline(true);
  await createList(page, 'Courses');
  await renameList(page, 'Courses', 'Marché');
  await context.setOffline(false);

  // Sans recharger.
  await expect(listRow(other, 'Marché')).toBeVisible();
  const received = [
    {
      id: expect.any(String),
      name: 'Marché',
      createdAt: expect.any(String),
      deletedAt: null,
      version: 2,
    },
  ];
  await expect.poll(() => readTable(page, 'lists')).toEqual(received);
  await expect.poll(() => readTable(other, 'lists')).toEqual(await readTable(page, 'lists'));
  expect(await readTable(page, 'outbox')).toEqual([]);
  await otherContext.close();
});

test('une liste créée dans un onglet apparaît dans l’autre et part, même si le premier se ferme', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByText("Tu n'as pas encore de liste.")).toBeVisible();
  // L'onglet qui écrit ne peut rien envoyer lui-même.
  await page.route('**/api/sync/push', (route) => route.abort());
  await page.goto('/');

  await createList(page, 'Courses');
  await page.close();

  await expect(listRow(other, 'Courses')).toBeVisible();
  await expect(other.getByText('Pas encore envoyée')).toBeHidden();
  expect(await readTable(other, 'outbox')).toEqual([]);
  expect(await readTable(other, 'lists')).toMatchObject([{ name: 'Courses', version: 1 }]);
});
