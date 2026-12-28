import { expect, test } from '@playwright/test';

test("le service worker laisse passer l'API", async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto('/api/health');
  await expect(page.locator('body')).toContainText('"status":"ok"');
});
