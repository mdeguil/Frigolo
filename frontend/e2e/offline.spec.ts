import { expect, test } from './support/fixtures';

test('l’app et ses données restent disponibles hors ligne', async ({ page, context, signIn }) => {
  await signIn(context);
  await page.goto('/');
  await expect(page.getByText('Ouvertures sur cet appareil : 1')).toBeVisible();
  // Une base en mémoire pourrait survivre à un simple rechargement : on exige une base persistante.
  await expect(page.getByText(/ne garde pas les données/)).toHaveCount(0);

  // `ready` attend un service worker actif, donc un précache complet.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();

  await expect(page.getByRole('heading', { name: 'Frigolo' })).toBeVisible();
  await expect(page.getByText('Base locale prête')).toBeVisible();
  // 2 prouve que l'ouverture enregistrée avant la coupure a bien été relue.
  await expect(page.getByText('Ouvertures sur cet appareil : 2')).toBeVisible();
});
