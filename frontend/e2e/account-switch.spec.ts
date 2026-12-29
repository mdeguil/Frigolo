import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

/** Les bases de comptes présentes dans ce navigateur. */
function accountDatabases(page: Page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(({ name }) => name ?? '');
    return names.filter((name) => name.startsWith('frigolo-'));
  });
}

/** Aucun écran n'écrit encore dans la file : les modifications y sont mises directement. */
async function addPendingChanges(page: Page, listNames = ['Courses', 'Marché']) {
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  const [name = ''] = await accountDatabases(page);
  await page.evaluate(
    async ({ name, listNames }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const transaction = db.transaction('outbox', 'readwrite');
      for (const listName of listNames) {
        transaction.objectStore('outbox').add({
          table: 'lists',
          rowId: crypto.randomUUID(),
          op: 'update',
          fields: { name: listName },
        });
      }
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve;
        transaction.onerror = reject;
      });
      db.close();
    },
    { name, listNames },
  );
  return name;
}

/** Prend le verrou d'une écriture en cours, comme `recordChange`. */
function holdWriteLock(page: Page, database: string) {
  return page.evaluateHandle(
    (name) =>
      new Promise<{ release: () => void }>((resolve) => {
        void navigator.locks.request(
          name,
          { mode: 'shared' },
          () => new Promise<void>((release) => resolve({ release })),
        );
      }),
    database,
  );
}

/** L'effacement attend la fin des écritures en cours. */
function isErasureWaiting(page: Page, database: string) {
  return page.evaluate(async (name) => {
    const { pending = [] } = await navigator.locks.query();
    return pending.some((lock) => lock.name === name && lock.mode === 'exclusive');
  }, database);
}

test('se déconnecter efface la base du compte, même ouverte dans deux onglets', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto('/account');
    await expect(tab.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  }
  await addPendingChanges(page);

  await page.getByRole('button', { name: 'Se déconnecter' }).click();

  await expect(page).toHaveURL('/login');
  await expect(other).toHaveURL('/login');
  expect(await accountDatabases(page)).toEqual([]);
});

test('changer de compte sans rien à envoyer remplace la base', async ({
  page,
  context,
  signIn,
}) => {
  const first = await signIn(context);
  await page.goto('/account');
  await expect(page.getByText(first.email)).toBeVisible();
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  const before = await accountDatabases(page);

  const second = await signIn(context);
  await page.reload();

  await expect(page.getByText(second.email)).toBeVisible();
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  expect(await accountDatabases(page)).not.toEqual(before);
});

test('changer de compte avec des modifications en attente demande quoi en faire', async ({
  page,
  context,
  signIn,
}) => {
  // Remplace seulement la page de Google : rien ne part vers l'extérieur
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Google' }));
  const first = await signIn(context);
  await page.goto('/account');
  await expect(page.getByText(first.email)).toBeVisible();
  const database = await addPendingChanges(page);

  const second = await signIn(context);
  await page.reload();
  const message = page.getByText("2 modifications d'Ana Exemple n'ont pas été envoyées.");
  await expect(message).toBeVisible();
  await page.reload();
  await expect(message).toBeVisible();
  expect(await accountDatabases(page)).toEqual([database]);

  await page.getByRole('button', { name: "Revenir au compte d'Ana Exemple" }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
  expect(new URL(page.url()).searchParams.get('login_hint')).toBe(first.email);

  await page.goto('/account');
  await page.getByRole('button', { name: 'Les abandonner et continuer avec Ana Exemple' }).click();
  await expect(page.getByText(second.email)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  expect(await accountDatabases(page)).not.toEqual([database]);
});

test("une modification ajoutée ailleurs pendant l'abandon n'est pas perdue", async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/account');
  const database = await addPendingChanges(page);
  const second = await signIn(context);
  await page.reload();
  const other = await context.newPage();
  await other.goto('/account');
  const abandon = page.getByRole('button', {
    name: 'Les abandonner et continuer avec Ana Exemple',
  });
  await expect(page.getByText(/^2 modifications/)).toBeVisible();
  await expect(other.getByText(/^2 modifications/)).toBeVisible();

  const writing = await holdWriteLock(other, database);
  await abandon.click();
  await expect.poll(() => isErasureWaiting(page, database)).toBe(true);
  await addPendingChanges(other, ['Pharmacie']);
  await writing.evaluate(({ release }) => release());

  await expect(page.getByText(/^3 modifications/)).toBeVisible();
  expect(await accountDatabases(page)).toEqual([database]);

  await abandon.click();
  for (const tab of [page, other]) await expect(tab.getByText(second.email)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  await expect.poll(() => accountDatabases(page)).toHaveLength(1);
  expect(await accountDatabases(page)).not.toEqual([database]);
});

test('une reconnexion dans un autre onglet retire le bandeau au retour au premier plan', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
  const cookies = await context.cookies();
  await context.clearCookies();
  await page.reload();
  const banner = page.getByText('Reconnecte-toi pour synchroniser.');
  await expect(banner).toBeVisible();

  await context.addCookies(cookies);
  // Sans fenêtre, Playwright garde tous les onglets visibles : seul l'événement est simulé.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  await expect(banner).toBeHidden();
});
