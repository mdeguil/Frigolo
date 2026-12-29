import type { BrowserContext } from '@playwright/test';
import { accountExists, expect, test } from './support/fixtures';
import { createList, listRow } from './support/lists';

/** La session que le serveur reconnaît avec ces cookies, même effacés du navigateur depuis. */
async function serverSession(
  context: BrowserContext,
  cookies: Awaited<ReturnType<BrowserContext['cookies']>>,
) {
  await context.addCookies(cookies);
  const response = await context.request.get('/api/auth/get-session');
  return response.json();
}

test('sans compte, on arrive sur la connexion', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL('/login');
});

test('le bouton envoie vers Google', async ({ page }) => {
  // Remplace seulement la page de Google : rien ne part vers l'extérieur
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Google' }));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
});

test('la connexion annulée est expliquée', async ({ page }) => {
  await page.goto('/login?error=access_denied');
  await expect(page.getByText('Connexion annulée.')).toBeVisible();
});

test('une reconnexion annulée reste expliquée et laisse revenir à l’accueil', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  const checked = page.waitForResponse('**/api/auth/get-session');
  await page.goto('/login?error=access_denied');
  await checked;

  // Le lien n'apparaît qu'une fois le compte connu : la réponse du serveur est alors prise en compte.
  await expect(page.getByRole('link', { name: "Retour à l'accueil" })).toBeVisible();
  await expect(page.getByText('Connexion annulée.')).toBeVisible();
  await expect(page).toHaveURL('/login?error=access_denied');

  await page.getByRole('link', { name: "Retour à l'accueil" }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText("Tu n'as pas encore de liste.")).toBeVisible();
});

test('se déconnecter ferme la session', async ({ page, context, signIn }) => {
  const { email } = await signIn(context);
  await page.goto('/account');
  await expect(page.getByText(email)).toBeVisible();
  const cookies = await context.cookies();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL('/login');
  expect(await serverSession(context, cookies)).toBeNull();
});

test('se déconnecter dans un onglet déconnecte aussi les autres', async ({
  page,
  context,
  signIn,
}) => {
  const { email } = await signIn(context);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    await tab.goto('/account');
    await expect(tab.getByText(email)).toBeVisible();
  }

  await page.getByRole('button', { name: 'Se déconnecter' }).click();

  await expect(other).toHaveURL('/login');
});

test('supprimer son compte le fait disparaître', async ({ page, context, signIn }) => {
  const { email } = await signIn(context);
  await page.goto('/account');
  await expect(page.getByText(email)).toBeVisible();
  expect(await accountExists(email)).toBe(true);
  const cookies = await context.cookies();
  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page).toHaveURL('/login');
  expect(await serverSession(context, cookies)).toBeNull();
  expect(await accountExists(email)).toBe(false);
});

test('une session expirée laisse l’écran visible et propose de se reconnecter', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await createList(page, 'Courses');

  await context.clearCookies();
  await page.reload();

  await expect(page.getByText('Reconnecte-toi pour synchroniser.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Se reconnecter' })).toBeVisible();
  // Toujours sur les listes, et non sur la connexion.
  await expect(listRow(page, 'Courses')).toBeVisible();
});
