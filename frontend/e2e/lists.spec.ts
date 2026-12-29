import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import { createList, deleteList, listRow, renameList } from './support/lists';

const sizes = [
  { device: 'téléphone', viewport: { width: 390, height: 844 } },
  { device: 'PC', viewport: { width: 1280, height: 800 } },
];

function overflows(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

for (const { device, viewport } of sizes) {
  test.describe(device, () => {
    test.use({ viewport });

    test('créer, renommer, supprimer, puis relire après rechargement', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await page.goto('/');
      await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();

      await createList(page, 'Courses');
      await expect(page.getByRole('textbox', { name: 'Nouvelle liste' })).toBeFocused();
      await expect(page.getByRole('textbox', { name: 'Nouvelle liste' })).toHaveValue('');
      await createList(page, 'Jardin');
      await renameList(page, 'Courses', 'Marché');
      await expect(listRow(page, 'Marché').getByRole('button', { name: 'Renommer' })).toBeFocused();
      await deleteList(page, 'Jardin');
      await expect(page.getByRole('heading', { name: 'Mes listes' })).toBeFocused();
      await expect(page.getByText('Pas encore envoyée')).toHaveCount(0);
      await page.reload();

      await expect(page.getByRole('listitem')).toHaveText([/Marché/]);
    });

    test('un nom de 200 caractères sans espace tient dans l’écran', async ({
      page,
      context,
      signIn,
    }) => {
      const name = 'a'.repeat(200);
      await signIn(context);
      await page.goto('/');

      await createList(page, name);
      expect(await overflows(page)).toBe(false);
      await listRow(page, name).getByRole('button', { name: 'Supprimer' }).click();
      expect(await overflows(page)).toBe(false);
      await listRow(page, name).getByRole('button', { name: 'Annuler' }).click();
      await listRow(page, name).getByRole('button', { name: 'Renommer' }).click();
      expect(await overflows(page)).toBe(false);
    });
  });
}

test('une synchro pendant la saisie ne ferme pas le champ et ne l’écrase pas', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await createList(page, 'Courses');
  const other = await context.newPage();
  await other.goto('/');
  await listRow(page, 'Courses').getByRole('button', { name: 'Renommer' }).click();
  const field = page.getByRole('textbox', { name: 'Nom de la liste' });
  await field.fill('Marché');

  await renameList(other, 'Courses', 'Drive');
  await createList(other, 'Jardin');
  const checked = page.waitForResponse('**/api/auth/get-session');
  // Sans fenêtre, Playwright garde tous les onglets visibles : seul l'événement est simulé.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await checked;
  await expect(listRow(page, 'Jardin')).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(2);

  await expect(field).toHaveValue('Marché');
  await expect(field).toBeFocused();
  await field.press('Enter');
  await expect(listRow(other, 'Marché')).toBeVisible();
});

test('une base pleine : l’écran le dit et garde la saisie', async ({ page, context, signIn }) => {
  await signIn(context);
  await page.goto('/');
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('plein', 'QuotaExceededError');
    };
  });
  const field = page.getByRole('textbox', { name: 'Nouvelle liste' });

  await field.fill('Courses');
  await field.press('Enter');

  await expect(page.getByRole('alert')).toHaveText("La liste n'a pas été enregistrée.");
  await expect(field).toHaveValue('Courses');
});

test('une base impossible à ouvrir : l’écran le dit et propose de recharger', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.addInitScript(() => {
    indexedDB.open = () => {
      throw new DOMException('refus', 'UnknownError');
    };
  });

  await page.goto('/');

  await expect(page.getByRole('alert')).toHaveText("Tes listes ne s'ouvrent pas sur cet appareil.");
  await expect(page.getByRole('button', { name: 'Recharger' })).toBeVisible();
});
