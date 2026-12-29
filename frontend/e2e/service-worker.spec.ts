import { expect, test } from './support/fixtures';
import { createList, listRow } from './support/lists';
import { readTable } from './support/local-database';

// WebKit les bloque dans les autres parcours. Celui-ci ne bloque aucune route.
test.use({ serviceWorkers: 'allow' });

test('une page servie par le service worker garde les listes et les envoie', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await createList(page, 'Courses');
  await page.evaluate(() => navigator.serviceWorker.ready);

  await page.reload();

  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await expect(listRow(page, 'Courses')).toBeVisible();
  await createList(page, 'Marché');
  // La version vient du serveur : la liste l'a atteint.
  await expect
    .poll(() => readTable(page, 'lists'))
    .toContainEqual(expect.objectContaining({ name: 'Marché', version: 1 }));
  expect(await readTable(page, 'outbox')).toEqual([]);
});
