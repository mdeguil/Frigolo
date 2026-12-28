import { expect, test } from './support/fixtures';

test('la page s’ouvre et la base locale répond', async ({ page, context, signIn }) => {
  await signIn(context);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Frigolo' })).toBeVisible();
  await expect(page.getByText('Base locale prête')).toBeVisible();
  await expect(page.getByText('Ouvertures sur cet appareil : 1')).toBeVisible();
});
