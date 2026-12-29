/** Comptes et sessions de test, sans passer par Google. */
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import type { Database } from '../src/db/client.ts';
import { authOptions } from '../src/features/auth/index.ts';

export const testAppUrl = 'http://localhost:5173';

export const testAuthConfig = {
  appUrl: testAppUrl,
  authSecret: 'un-secret-de-test-de-32-caracteres',
  googleClientId: 'identifiant',
  googleClientSecret: 'secret',
};

/** Les réglages du serveur, plus le plugin qui crée des sessions sans passer par Google. */
export function createTestAuth(db: Database, url: string = testAppUrl) {
  const config = { ...testAuthConfig, appUrl: url };
  return betterAuth({
    ...authOptions(config, db),
    plugins: [testUtils()],
    // Les refus attendus ne doivent pas remplir la sortie des tests.
    logger: { disabled: true },
  });
}

/** Une personne connectée avec Google, et les en-têtes de son navigateur. */
export async function createSignedInUser(auth: ReturnType<typeof createTestAuth>, name: string) {
  const { test: helpers, internalAdapter } = await auth.$context;
  const user = await helpers.saveUser(helpers.createUser({ name }));
  await internalAdapter.createAccount({
    userId: user.id,
    providerId: 'google',
    accountId: user.id,
  });
  return { user, headers: await helpers.getAuthHeaders({ userId: user.id }) };
}
