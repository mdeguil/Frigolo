import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from './support/fixtures';
import { createList, listRow } from './support/lists';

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
    for (const opening of ['first', 'second']) {
      const context = await playwright[browserName].launchPersistentContext(profile, { baseURL });
      try {
        // Rien n'atteint le serveur : à la réouverture, la liste ne peut venir que de l'appareil.
        await context.route('**/api/sync/**', (route) => route.abort());
        // La connexion, elle aussi, doit survivre à la fermeture.
        if (opening === 'first') await signIn(context);
        const page = await context.newPage();
        await page.goto('/');
        if (opening === 'first') await createList(page, 'Courses');

        await expect(listRow(page, 'Courses')).toContainText('Pas encore envoyée');
      } finally {
        await context.close();
      }
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});
