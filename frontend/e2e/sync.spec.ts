import type { PushRequest } from '@frigolo/shared';
import { expect, test } from './support/fixtures';
import { createList, deleteList, listRow, renameList } from './support/lists';
import { readTable } from './support/local-database';

test('une liste créée hors ligne part au retour du réseau, et un autre appareil la reçoit', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  await page.goto('/');
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();

  // Un second navigateur, avec une autre session du même compte. Il n'attend que les annonces du serveur.
  const otherContext = await browser.newContext({ baseURL: baseURL ?? '' });
  await signIn(otherContext, user);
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
  await expect.poll(() => readTable(other, 'outbox')).toEqual([]);
  // La file se vide dès l'envoi ; la version n'arrive qu'à la réception qui suit.
  await expect
    .poll(() => readTable(other, 'lists'))
    .toMatchObject([{ name: 'Courses', version: 1 }]);
});

test('un autre appareil suit les changements, l’en-tête les dit, un autre compte ne voit rien', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  const otherContext = await browser.newContext({ baseURL: baseURL ?? '' });
  const strangerContext = await browser.newContext({ baseURL: baseURL ?? '' });
  await signIn(otherContext, user);
  await signIn(strangerContext);
  const other = await otherContext.newPage();
  const stranger = await strangerContext.newPage();
  const status = page.getByRole('banner').getByRole('status');
  const listening = other.waitForResponse('**/api/sync/events');
  await other.goto('/');
  await listening;
  await stranger.goto('/');
  await page.goto('/');
  await expect(status).toHaveText('À jour');

  await createList(page, 'Courses');
  await expect(listRow(other, 'Courses')).toBeVisible({ timeout: 5_000 });
  await stranger.reload();
  // `pulledAt` s'écrit avec les listes reçues. Celui que la nouvelle page écrit contient donc tout ce
  // que le serveur lui donne.
  const reloadedAt = await stranger.evaluate(() => new Date(performance.timeOrigin).toISOString());
  await expect
    .poll(async () => {
      const [device] = (await readTable(stranger, 'device')) as { pulledAt: string | null }[];
      return (device?.pulledAt ?? '') > reloadedAt;
    })
    .toBe(true);
  expect(await readTable(stranger, 'lists')).toEqual([]);

  await context.setOffline(true);
  // Sans rien écrire : l'en-tête le dit déjà.
  await expect(status).toHaveText('Hors ligne');
  await renameList(page, 'Courses', 'Marché');
  await expect(status).toHaveText('Hors ligne · 1 modification en attente');
  await context.setOffline(false);
  await expect(listRow(other, 'Marché')).toBeVisible();
  await expect(status).toHaveText('À jour');

  await deleteList(page, 'Marché');
  await expect(other.getByRole('listitem')).toHaveCount(0);
  await otherContext.close();
  await strangerContext.close();
});

test('une app trop ancienne garde sa file, et l’envoie une fois rechargée à jour', async ({
  page,
  context,
  browser,
  baseURL,
  signIn,
}) => {
  const user = await signIn(context);
  // Le serveur parle la même version que l'app : ses réponses sont remplacées.
  for (const url of ['**/api/sync/push', '**/api/sync/pull']) {
    await context.route(url, (route) => route.fulfill({ status: 426 }));
  }
  await page.goto('/');
  const status = page.getByRole('banner').getByRole('status');
  await expect(status).toHaveText('Mise à jour nécessaire');
  await createList(page, 'Courses');
  // Rechargée sans mise à jour, elle tente l'envoi, et le serveur le refuse encore.
  const refused = page.waitForResponse('**/api/sync/push');
  await page.reload();
  expect((await refused).status()).toBe(426);
  await expect(status).toHaveText('Mise à jour nécessaire · 1 modification en attente');
  expect(await readTable(page, 'outbox')).toHaveLength(1);

  await context.unrouteAll();
  await page.reload();

  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  await expect(status).toHaveText('À jour');
  const otherContext = await browser.newContext({ baseURL: baseURL ?? '' });
  await signIn(otherContext, user);
  const other = await otherContext.newPage();
  await other.goto('/');
  await expect(listRow(other, 'Courses')).toBeVisible();
  await otherContext.close();
});

test('une modification refusée s’affiche sur les deux pages, jusqu’à « J’ai compris »', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  // Le serveur ne refuse pas sur commande : sa réponse est remplacée.
  await page.route('**/api/sync/push', (route) => {
    const { entries } = route.request().postDataJSON() as PushRequest;
    const refused = entries.map(({ seq, table, rowId }) => ({
      seq,
      table,
      rowId,
      reason: 'not-found',
      row: null,
    }));
    return route.fulfill({ json: { lastSeq: entries.at(-1)?.seq, refused } });
  });
  await page.goto('/');
  const field = page.getByRole('textbox', { name: 'Nouvelle liste' });
  await field.fill('Courses');
  await field.press('Enter');
  const message = page.getByText("n'existe plus, ou tu n'y as plus accès");

  await expect(message).toContainText('Courses');
  await page.getByRole('link', { name: 'Mon compte' }).click();
  await expect(message).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: "J'ai compris" }).click();

  await expect(message).toBeHidden();
  await expect(page.getByRole('link', { name: 'Mes listes' })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  await expect(message).toBeHidden();
  expect(await readTable(page, 'refused')).toEqual([]);
});
