// Environnement des parcours : le vrai serveur, sur sa propre base, effacée à chaque lancement.
const port = '4173';

export const e2eUrl = `http://localhost:${port}`;

/** Variables du serveur lancé par Playwright. Aucune ne vient de backend/.env. */
export const serverEnv: Record<string, string> = {
  DATABASE_URL:
    process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/frigolo_e2e',
  APP_URL: e2eUrl,
  BETTER_AUTH_SECRET: 'un-secret-reserve-aux-parcours-e2e',
  // Faux identifiants : les parcours ne contactent jamais Google.
  GOOGLE_CLIENT_ID: 'faux-identifiant-e2e',
  GOOGLE_CLIENT_SECRET: 'faux-secret-e2e',
  PORT: port,
};
