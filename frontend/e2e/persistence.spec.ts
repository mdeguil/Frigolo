import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from './support/fixtures';

// Le contexte habituel de Playwright équivaut à la navigation privée : WebKit y refuse OPFS et la base
// reste en mémoire. Un vrai profil sur disque est donc nécessaire pour tester la persistance.
test('les données survivent à la fermeture du navigateur', async ({
  playwright,
  browserName,
  baseURL,
  signIn,
}) => {
  // Pas `testInfo.outputPath` : il contient les accents du titre, que WebKit refuse hors UTF-8.
  const profile = await mkdtemp(join(tmpdir(), 'frigolo-'));

  try {
    for (const openCount of [1, 2]) {
      const context = await playwright[browserName].launchPersistentContext(profile, { baseURL });
      try {
        // La connexion, elle aussi, doit survivre à la fermeture.
        if (openCount === 1) await signIn(context);
        const page = await context.newPage();
        await page.goto('/');

        await expect(page.getByText(`Ouvertures sur cet appareil : ${openCount}`)).toBeVisible();
        await expect(page.getByText(/ne garde pas les données/)).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
