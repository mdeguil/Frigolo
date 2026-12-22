import { expect, test } from '@playwright/test';

test('la page s’ouvre et la base locale répond', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Frigolo' })).toBeVisible();
  await expect(page.getByText('Base locale prête')).toBeVisible();
  await expect(page.getByText('Ouvertures sur cet appareil : 1')).toBeVisible();
});
