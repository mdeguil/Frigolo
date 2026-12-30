import { expect, test } from './support/fixtures';
import {
  createList,
  deleteList,
  listRow,
  listTitle,
  openList,
  renameList,
  showLists,
} from './support/lists';

test('les listes s’écrivent et se relisent hors ligne, puis partent', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();
  // `ready` attend un service worker actif, donc un précache complet.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);

  await createList(page, 'Courses');
  await createList(page, 'Jardin');
  await createList(page, 'Bricolage');
  await renameList(page, 'Jardin', 'Marché');
  await deleteList(page, 'Bricolage');
  await openList(page, 'Marché');
  // Hors ligne, le service worker sert aussi l'adresse d'une liste.
  await page.reload();
  await expect(listTitle(page, 'Marché')).toBeVisible();
  await showLists(page);
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Mes listes' })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveText([/Courses/, /Marché/]);
  await expect(listRow(page, 'Courses')).toContainText('Pas encore envoyée');
  await expect(listRow(page, 'Marché')).toContainText('Pas encore envoyée');

  await context.setOffline(false);

  await expect(page.getByText('Pas encore envoyée')).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveText([/Courses/, /Marché/]);
});
