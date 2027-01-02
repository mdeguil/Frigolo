import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import {
  chooseOption,
  createList,
  deleteList,
  letSettle,
  listRow,
  listTitle,
  openList,
  optionsButton,
  renameList,
  showLists,
} from './support/lists';
import { readTable } from './support/local-database';

const sizes = [
  { device: 'téléphone', viewport: { width: 390, height: 844 } },
  { device: 'PC', viewport: { width: 1280, height: 800 } },
];

function overflows(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

async function boundingBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Élément invisible.');
  return box;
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
      await openList(page, 'Courses');
      await chooseOption(page, 'Renommer');
      const field = page.getByRole('textbox', { name: 'Nom de la liste' });
      await field.fill('Marché');
      await field.press('Enter');
      await expect(listTitle(page, 'Marché')).toBeVisible();
      await expect(optionsButton(page)).toBeFocused();
      await showLists(page);
      await deleteList(page, 'Jardin');
      await expect(page.getByRole('heading', { name: 'Mes listes' })).toBeFocused();
      await expect(page.getByText('Pas encore envoyée')).toHaveCount(0);
      await page.reload();

      await expect(page.getByRole('listitem')).toHaveText([/Marché/]);
    });

    test('ouvrir une liste, recharger à son adresse, revenir par « Mes listes »', async ({
      page,
      context,
      signIn,
    }) => {
      const panelTitle = page.getByRole('heading', { name: 'Mes listes' });
      const invitation = page.getByText('Choisis une liste pour voir ses articles.');
      const isWide = viewport.width > 390;
      await signIn(context);
      await page.goto('/');
      await createList(page, 'Courses');
      await createList(page, 'Jardin');
      await expect(invitation).toBeVisible({ visible: isWide });

      await openList(page, 'Courses');
      await expect(page).toHaveURL(/\/lists\/[0-9a-f-]{36}$/);
      const address = page.url();
      await page.reload();

      await expect(page).toHaveURL(address);
      await expect(listTitle(page, 'Courses')).toBeFocused();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      // `getByRole` ignore ce qui est caché aux lecteurs d'écran.
      await expect(panelTitle).toHaveCount(isWide ? 1 : 0);
      if (isWide) {
        await expect(listRow(page, 'Courses').getByRole('link')).toHaveAttribute(
          'aria-current',
          'page',
        );
        await expect(listRow(page, 'Jardin').getByRole('link')).not.toHaveAttribute('aria-current');
        const panel = await boundingBox(panelTitle);
        const open = await boundingBox(listTitle(page, 'Courses'));
        expect(panel.x + panel.width).toBeLessThanOrEqual(open.x);
        await openList(page, 'Jardin');
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      }

      await showLists(page);
      await expect(page).toHaveURL('/');
      await expect(page.getByRole('heading', { level: 1, name: 'Mes listes' })).toBeVisible();
      await expect(invitation).toBeVisible({ visible: isWide });
    });

    test('le menu ⋯ se ferme avec Échap et par un appui ailleurs', async ({
      page,
      context,
      signIn,
    }) => {
      const rename = page.getByRole('button', { name: 'Renommer' });
      await signIn(context);
      await page.goto('/');
      await createList(page, 'Courses');
      await openList(page, 'Courses');

      await optionsButton(page).click();
      await page.keyboard.press('Escape');
      await expect(rename).toHaveCount(0);
      await expect(optionsButton(page)).toBeFocused();

      // Au-delà du délai où un second appui au même endroit est ignoré.
      await page.waitForTimeout(500);
      await optionsButton(page).click();
      await expect(rename).toBeVisible();
      await page.mouse.click(20, viewport.height - 20);
      await expect(rename).toHaveCount(0);
      await expect(optionsButton(page)).toBeFocused();
    });

    test('un double appui sur « Supprimer la liste » ne supprime rien', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await page.goto('/');
      const names = ['Courses', 'a'.repeat(200)];
      for (const name of names) await createList(page, name);
      await expect(page.getByText('Pas encore envoyée')).toHaveCount(0);
      const kept = () =>
        readTable(page, 'lists').then((lists) =>
          (lists as { deletedAt: string | null }[]).filter((list) => list.deletedAt === null),
        );
      const question = page.getByText("C'est définitif.");
      const item = page.getByRole('button', { name: 'Supprimer la liste' });

      for (const isPending of [false, true]) {
        if (isPending) {
          await context.route('**/api/sync/push', (route) => route.abort());
          for (const name of names) await renameList(page, name, `${name.slice(1)}b`);
          names.splice(0, 2, ...names.map((name) => `${name.slice(1)}b`));
          await expect(page.getByText('Pas encore envoyée')).toHaveCount(2);
        }
        for (const name of names) {
          await openList(page, name);
          for (const height of [0.1, 0.5, 0.9]) {
            await optionsButton(page).click();
            const touched = await boundingBox(item);
            await page.mouse.dblclick(
              touched.x + touched.width / 2,
              touched.y + touched.height * height,
            );
            await expect(question).toBeVisible();
            expect(await kept()).toHaveLength(2);
            // Les deux boutons ne partagent aucune colonne : aucune hauteur ne les superpose.
            const confirm = await boundingBox(
              page.getByRole('button', { name: 'Supprimer', exact: true }),
            );
            expect(confirm.x + confirm.width).toBeLessThanOrEqual(touched.x);
            await page.getByRole('button', { name: 'Annuler' }).click();
          }
          await showLists(page);
        }
      }
    });

    test('un double appui sur ⋯ ne choisit rien', async ({ page, context, signIn }) => {
      await signIn(context);
      await page.goto('/');
      await createList(page, 'Courses');
      await openList(page, 'Courses');

      for (const height of [0.1, 0.5, 0.9]) {
        const trigger = await boundingBox(optionsButton(page));
        await page.mouse.dblclick(
          trigger.x + trigger.width / 2,
          trigger.y + trigger.height * height,
        );

        await expect(page.getByRole('button', { name: 'Supprimer la liste' })).toBeVisible();
        await expect(page.getByText("C'est définitif.")).toHaveCount(0);
        await page.keyboard.press('Escape');
        // Au-delà du délai où un second appui au même endroit est ignoré.
        await page.waitForTimeout(500);
      }
    });

    test('un appui sur « Supprimer » à peine arrivé sous le doigt ne supprime rien', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await page.goto('/');
      await createList(page, 'Courses');
      await openList(page, 'Courses');
      await chooseOption(page, 'Supprimer la liste');
      const confirm = page.getByRole('button', { name: 'Supprimer', exact: true });
      const { x, y, width, height } = await boundingBox(confirm);
      await page.getByRole('button', { name: 'Annuler' }).click();
      await letSettle(page);
      const tap = () => page.mouse.click(x + width / 2, y + height / 2);

      // La question revient à la même place, et le doigt visait ce qui y était.
      await chooseOption(page, 'Supprimer la liste');
      await tap();
      // Rien n'arrive : il faut laisser le temps à une suppression de trop.
      await letSettle(page);
      await expect(confirm).toBeVisible();
      expect(await readTable(page, 'lists')).toMatchObject([{ deletedAt: null }]);

      await tap();
      await expect(page).toHaveURL('/');
      await expect(listRow(page, 'Courses')).toHaveCount(0);
    });

    test('un double appui qui supprime n’ouvre pas la liste apparue dessous', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await page.goto('/');
      const names = Array.from({ length: 8 }, (_, index) => `Liste ${index}`);
      for (const name of names) await createList(page, name);
      await openList(page, 'Liste 0');
      await chooseOption(page, 'Supprimer la liste');
      const confirm = await boundingBox(
        page.getByRole('button', { name: 'Supprimer', exact: true }),
      );
      const x = confirm.x + confirm.width / 2;
      const y = confirm.y + confirm.height / 2;
      await letSettle(page);

      await page.mouse.click(x, y);
      // La seconde moitié du double appui arrive sur l'écran suivant.
      await expect(page).toHaveURL('/');
      await page.mouse.click(x, y);
      await expect(page.getByRole('heading', { level: 1, name: 'Mes listes' })).toBeVisible();
      await expect(page).toHaveURL('/');
    });

    test('une adresse inconnue le dit et ramène à « Mes listes »', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await page.goto('/lists/inconnue');

      await expect(listTitle(page, "Cette liste n'existe plus.")).toBeFocused();
      await page.getByRole('main').getByRole('link', { name: 'Mes listes' }).click();

      await expect(page).toHaveURL('/');
      await expect(page.getByRole('heading', { level: 1, name: 'Mes listes' })).toBeFocused();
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
      await openList(page, name);
      expect(await overflows(page)).toBe(false);
      const trigger = await boundingBox(optionsButton(page));
      expect(trigger.x + trigger.width).toBeLessThanOrEqual(viewport.width);
      await chooseOption(page, 'Supprimer la liste');
      expect(await overflows(page)).toBe(false);
      await page.getByRole('button', { name: 'Annuler' }).click();
      await chooseOption(page, 'Renommer');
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
  await openList(page, 'Courses');
  await chooseOption(page, 'Renommer');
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
  await expect(listTitle(page, 'Marché')).toBeVisible();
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
