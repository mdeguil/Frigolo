import { EXPECTED_ACCOUNT_HEADER } from '@frigolo/shared';
import type { BetterAuthOptions } from 'better-auth';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import type { Config } from '../../config.ts';
import type { Database } from '../../db/client.ts';
import * as schema from './schema.ts';

export type AuthConfig = Pick<
  Config,
  'appUrl' | 'authSecret' | 'googleClientId' | 'googleClientSecret'
>;

/** Les onglets partagent la session : la page d'Ana ne supprime pas le compte de Ben. */
async function checkExpectedAccount(user: { id: string }, request?: Request): Promise<void> {
  if (request?.headers.get(EXPECTED_ACCOUNT_HEADER) === user.id) return;
  throw new APIError('CONFLICT', {
    code: 'ACCOUNT_CHANGED',
    message: 'Le compte connecté a changé.',
  });
}

/** Réglages des comptes. Les tests les reprennent, avec en plus le plugin qui crée des sessions. */
export function authOptions(config: AuthConfig, db: Database) {
  return {
    baseURL: config.appUrl,
    secret: config.authSecret,
    // En une transaction : un compte est supprimé en entier, ou pas du tout.
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    socialProviders: {
      google: { clientId: config.googleClientId, clientSecret: config.googleClientSecret },
    },
    // 90 jours, prolongée au plus une fois par jour.
    session: { expiresIn: 7_776_000, updateAge: 86_400 },
    user: { deleteUser: { enabled: true, beforeDelete: checkExpectedAccount } },
    advanced: {
      database: { generateId: 'uuid' },
      // Better Auth saute ce contrôle quand NODE_ENV vaut « test » : les tests vérifient le vrai.
      disableOriginCheck: false,
    },
    // Sans cela, une erreur au retour de Google affiche la page d'erreur anglaise de Better Auth.
    onAPIError: { errorURL: `${config.appUrl}/login` },
  } satisfies BetterAuthOptions;
}

export function createAuth(config: AuthConfig, db: Database) {
  return betterAuth(authOptions(config, db));
}

export type Auth = ReturnType<typeof createAuth>;
