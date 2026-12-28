import { createAuthClient } from 'better-auth/react';

/** Le serveur des comptes est à la même adresse que l'app, sous /api/auth. */
export const authClient = createAuthClient();
