/**
 * Pour les parcours Playwright, lancé avec les variables du serveur :
 * - sans argument, crée un compte et sa session, et écrit `{ user, cookies }` en JSON ;
 * - avec `find <email>`, écrit `{ exists }`.
 * Le serveur, lui, n'a aucune route pour se connecter sans Google.
 */
import { randomUUID } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import { readConfig } from '../src/config.ts';
import { createDatabase } from '../src/db/client.ts';
import { authOptions } from '../src/features/auth/index.ts';

const config = readConfig(process.env);
const { db, close } = createDatabase(config.databaseUrl);

try {
  const auth = betterAuth({ ...authOptions(config, db), plugins: [testUtils()] });
  const { test, internalAdapter } = await auth.$context;
  const [command, email] = process.argv.slice(2);

  if (command === 'find' && email) {
    const found = await internalAdapter.findUserByEmail(email);
    console.log(JSON.stringify({ exists: found !== null }));
  } else {
    const user = await test.saveUser(
      test.createUser({ name: 'Ana Exemple', email: `ana-${randomUUID()}@example.com` }),
    );
    const cookies = await test.getCookies({
      userId: user.id,
      domain: new URL(config.appUrl).hostname,
    });
    console.log(JSON.stringify({ user: { name: user.name, email: user.email }, cookies }));
  }
} finally {
  await close();
}
