import { createAuthClient } from 'better-auth/react';

/** Le serveur des comptes est à la même adresse que l'app, sous /api/auth. */
export const authClient = createAuthClient({
  // Sans délai maximal, un réseau qui ne répond jamais laisserait l'app en attente.
  fetchOptions: { timeout: 10_000 },
});
