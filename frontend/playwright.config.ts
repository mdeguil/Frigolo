import { defineConfig, devices } from '@playwright/test';
import { e2eUrl, serverEnv } from './e2e/support/environment';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: e2eUrl, trace: 'retain-on-failure' },
  // Les tests portent sur le build de production, servi par le vrai serveur : c'est ce build qui a
  // un service worker. PostgreSQL doit être lancé.
  webServer: {
    command:
      'npm run build && node ../backend/test/reset-database.ts && node ../backend/src/server.ts',
    env: serverEnv,
    url: `${e2eUrl}/api/health`,
    // Réutiliser un serveur déjà lancé testerait un ancien build, sur une autre base.
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit',
      // Dès qu'un service worker contrôle la page, `route` n'y voit plus les envois : les parcours qui
      // bloquent la synchro ne bloqueraient rien. `service-worker.spec.ts` le garde.
      use: { ...devices['Desktop Safari'], serviceWorkers: 'block' },
      // Playwright ne sait piloter les service workers que dans Chromium.
      testIgnore: ['offline.spec.ts', 'server.spec.ts'],
    },
  ],
});
