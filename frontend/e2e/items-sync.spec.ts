/** Les articles entre deux appareils du même compte. */
import type { Page } from '@playwright/test';
import { openDevice, waitForFullPull } from './support/devices';
import { expect, test } from './support/fixtures';
import { addItem, inCart, itemBox, itemRow, openForm, openNewList, tapItem } from './support/items';
import { deleteList, letSettle, listRow, openList } from './support/lists';
import { accountDatabases, readTable } from './support/local-database';

/** Le temps laissé à un changement pour arriver sur l'autre appareil. */
const soon = { timeout: 5_000 };

const notFound = (page: Page) =>
  page.getByRole('heading', { name: "Cette liste n'existe plus.", exact: true });

test('un article ajouté, coché, modifié puis supprimé suit sur l’autre appareil', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await openNewList(page, []);
  await openList(other, 'Courses');

  await addItem(page, 'Lait');
  await expect(itemBox(other, 'Lait')).toBeVisible(soon);

  await letSettle(page);
  await tapItem(page, 'Lait');
  await expect(itemBox(other, 'Lait')).toBeChecked(soon);

  await expect(inCart(page)).toHaveCount(1);
  await letSettle(page);
  const form = await openForm(page, 'Lait');
  await form.getByRole('textbox', { name: 'Article' }).fill('Lait entier');
  await form.getByRole('textbox', { name: 'Quantité' }).fill('2 L');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(itemRow(other, 'Lait entier')).toContainText('2 L', soon);
  await expect(itemBox(other, 'Lait entier')).toBeChecked();

  await letSettle(page);
  await (await openForm(page, 'Lait entier'))
    .getByRole('button', { name: 'Supprimer', exact: true })
    .click();
  await expect(other.getByRole('main').getByRole('checkbox')).toHaveCount(0, soon);
  await expect.poll(() => readTable(other, 'items')).toEqual([]);
  await other.context().close();
});

test('hors ligne, une quantité changée ici et une coche posée là sont gardées toutes les deux', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await openNewList(page, ['Lait']);
  await openList(other, 'Courses');
  await expect(itemBox(other, 'Lait')).toBeVisible(soon);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);

  // Les deux avant le premier changement : aucun ne voit celui de l'autre.
  await context.setOffline(true);
  await other.context().setOffline(true);
  const form = await openForm(page, 'Lait');
  await form.getByRole('textbox', { name: 'Quantité' }).fill('2 L');
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(itemRow(page, 'Lait')).toContainText('2 L');
  await letSettle(other);
  await tapItem(other, 'Lait');
  await expect.poll(() => readTable(page, 'outbox')).toHaveLength(1);
  await expect.poll(() => readTable(other, 'outbox')).toHaveLength(1);

  await context.setOffline(false);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  await other.context().setOffline(false);

  for (const device of [page, other]) {
    await expect(itemRow(device, 'Lait')).toContainText('2 L');
    await expect(itemBox(device, 'Lait')).toBeChecked();
    await expect
      .poll(() => readTable(device, 'items'))
      .toMatchObject([{ name: 'Lait', quantity: '2 L', inCart: true }]);
    await expect.poll(() => readTable(device, 'outbox')).toEqual([]);
    expect(await readTable(device, 'refused')).toEqual([]);
  }
  await other.context().close();
});

test('des articles ajoutés hors ligne à une liste supprimée ailleurs sont nommés, et la file se vide', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await openNewList(page, []);
  await expect(listRow(other, 'Courses')).toBeVisible(soon);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);

  await context.setOffline(true);
  await addItem(page, 'Lait');
  await addItem(page, 'Pain');
  await deleteList(other, 'Courses');
  await expect.poll(() => readTable(other, 'outbox')).toEqual([]);
  await context.setOffline(false);

  const message = page.getByRole('alert');
  await expect(message).toHaveText(
    '«\u00a0Courses\u00a0» a été supprimée. Articles non gardés\u00a0: Lait, Pain.',
  );
  await expect(notFound(page)).toBeVisible();
  await expect.poll(() => readTable(page, 'items')).toEqual([]);
  expect(await readTable(page, 'lists')).toEqual([]);
  expect(await readTable(page, 'outbox')).toEqual([]);
  await letSettle(page);
  await page.getByRole('button', { name: "J'ai compris" }).click();
  await expect(message).toHaveCount(0);
  expect(await readTable(page, 'refused')).toEqual([]);
  await page.getByRole('main').getByRole('link', { name: 'Mes listes' }).click();
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();
  await other.context().close();
});

test('la liste ouverte, supprimée ailleurs, le dit', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const listening = page.waitForResponse('**/api/sync/events');
  await openNewList(page, ['Lait']);
  await listening;
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await expect(listRow(other, 'Courses')).toBeVisible();
  // Un article encore à envoyer serait refusé, et dit perdu : ce n'est pas le sujet.
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);

  await deleteList(other, 'Courses');

  await expect(notFound(page)).toBeVisible(soon);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect.poll(() => readTable(page, 'items')).toEqual([]);
  await other.context().close();
});

test('un autre compte ne voit rien, même à l’adresse de la liste', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait']);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);

  const address = new URL(page.url()).pathname;
  const stranger = await openDevice({ browser, baseURL, signIn }, undefined, address);
  await waitForFullPull(stranger);

  await expect(notFound(stranger)).toBeVisible();
  await expect(stranger.getByText('Lait')).toHaveCount(0);
  expect(await readTable(stranger, 'lists')).toEqual([]);
  expect(await readTable(stranger, 'items')).toEqual([]);
  await stranger.context().close();
});

test('un refus reçu pendant le dernier envoi arrête la déconnexion, le temps de le lire', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const other = await openDevice({ browser, baseURL, signIn }, user);
  await openNewList(page, []);
  await expect(listRow(other, 'Courses')).toBeVisible(soon);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);

  // Un réseau lent : l'envoi ne part que quand le parcours le laisse passer.
  let send = () => {};
  const isSending = new Promise<void>((resolve) => {
    send = resolve;
  });
  await page.route('**/api/sync/push', async (route) => {
    await isSending;
    await route.continue();
  });
  await addItem(page, 'Lait');
  await deleteList(other, 'Courses');
  await expect.poll(() => readTable(other, 'outbox')).toEqual([]);
  await page.getByRole('link', { name: 'Mon compte' }).click();
  const signOut = page.getByRole('button', { name: 'Se déconnecter', exact: true });
  await signOut.click();
  await expect(page.getByText('Envoi de tes modifications…')).toBeVisible();
  send();

  await expect(
    page.getByText(
      "Une modification n'a pas pu être enregistrée. Lis le message en haut de l'écran, puis déconnecte-toi.",
    ),
  ).toBeVisible();
  const message = page.getByText(
    '«\u00a0Courses\u00a0» a été supprimée. Articles non gardés\u00a0: Lait.',
  );
  await expect(message).toBeVisible();
  await expect(page).toHaveURL('/account');
  await expect(page.getByText(user.email)).toBeVisible();
  expect(await accountDatabases(page)).toHaveLength(1);

  await letSettle(page);
  await page.getByRole('button', { name: "J'ai compris" }).click();
  await expect(message).toHaveCount(0);
  await signOut.click();

  await expect(page).toHaveURL('/login');
  expect(await accountDatabases(page)).toEqual([]);
  await other.context().close();
});
