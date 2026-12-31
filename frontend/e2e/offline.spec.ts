import type { Page } from '@playwright/test';
import { openDevice } from './support/devices';
import { expect, test } from './support/fixtures';
import {
  addItem,
  inCart,
  itemBox,
  itemRow,
  letSettle,
  openNewList,
  tapItem,
  toTake,
} from './support/items';
import {
  chooseOption,
  createList,
  deleteList,
  listRow,
  listTitle,
  openList,
  optionsButton,
  renameList,
  showLists,
} from './support/lists';
import { readTable } from './support/local-database';

/** Où commence chaque article dans l'écran, de haut en bas. */
const rowTops = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('checkbox')
    .evaluateAll((boxes) => boxes.map((box) => box.closest('li')?.getBoundingClientRect().top));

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

for (const { device, viewport } of [
  { device: 'téléphone', viewport: { width: 390, height: 844 } },
  { device: 'PC', viewport: { width: 1280, height: 800 } },
]) {
  test(`les articles s’ajoutent, se cochent et se relisent hors ligne, puis partent (${device})`, async ({
    page,
    context,
    signIn,
  }) => {
    await page.setViewportSize(viewport);
    await signIn(context);
    await page.goto('/');
    await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    const mark = page.getByText('Pas encore envoyé', { exact: true });

    await createList(page, 'Courses');
    await openList(page, 'Courses');
    await addItem(page, 'Farine', '500 g');
    await addItem(page, 'Lait');
    await addItem(page, 'Pain');
    await tapItem(page, 'Lait');
    await tapItem(page, 'Pain');
    await expect(inCart(page)).toHaveCount(2);
    await letSettle(page);
    await tapItem(page, 'Pain');
    await expect(inCart(page)).toHaveCount(1);
    await page.reload();

    await expect(toTake(page)).toHaveCount(2);
    await expect(itemRow(page, 'Farine')).toContainText('500 g');
    await expect(inCart(page)).toHaveAccessibleName(/Lait/);
    await expect(inCart(page)).toBeChecked();
    await expect(mark).toHaveCount(3);
    const listMark = page.locator('main header').getByText('Pas encore envoyée', { exact: true });
    await expect(listMark).toBeVisible();
    const rows = await rowTops(page);

    await context.setOffline(false);

    await expect(mark).toHaveCount(0);
    await expect(inCart(page)).toHaveAccessibleName(/Lait/);
    // Le repère de la liste part sans déplacer les articles.
    await expect(listMark).toHaveCount(0);
    expect(await rowTops(page)).toEqual(rows);

    // Il arrive de même, sous un nom de plusieurs lignes, sans rien recouvrir.
    await context.setOffline(true);
    const longName = 'Courses du samedi pour le grand repas de famille chez Paul';
    await chooseOption(page, 'Renommer');
    await page.getByRole('textbox', { name: 'Nom de la liste' }).fill(longName);
    await page.keyboard.press('Enter');
    await expect(listTitle(page, longName)).toBeVisible();
    await expect(optionsButton(page)).toBeFocused();
    const rowsBefore = await rowTops(page);
    await expect(listMark).toBeVisible();
    expect(await rowTops(page)).toEqual(rowsBefore);
    const title = await listTitle(page, longName).boundingBox();
    const listMarkBox = await listMark.boundingBox();
    if (!title || !listMarkBox) throw new Error('Titre ou repère invisible.');
    expect(title.height).toBeGreaterThan(60);
    expect(listMarkBox.y).toBeGreaterThanOrEqual(title.y + title.height);
    expect(listMarkBox.y + listMarkBox.height).toBeLessThanOrEqual(rowsBefore[0] ?? 0);
  });
}

test('hors ligne, une page neuve s’ouvre à l’adresse d’une liste reçue d’ailleurs, et la coche reste', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // La liste vient d'un autre appareil : celui-ci ne l'a jamais ouverte.
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await openNewList(other, ['Lait', 'Pain']);
  await expect.poll(() => readTable(page, 'items')).toHaveLength(2);
  const address = new URL(other.url()).pathname;
  await other.context().close();
  await page.close();
  await context.setOffline(true);

  const opened = await context.newPage();
  await opened.goto(address);
  await expect(listTitle(opened, 'Courses')).toBeVisible();
  await tapItem(opened, 'Lait');
  await expect(inCart(opened)).toHaveCount(1);
  await opened.reload();

  await expect(itemBox(opened, 'Lait')).toBeChecked();
  await expect(itemBox(opened, 'Pain')).not.toBeChecked();
  await expect(inCart(opened)).toHaveAccessibleName(/Lait/);
});
