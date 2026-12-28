import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string('valeur manquante').min(1, 'valeur manquante'),
  APP_URL: z
    .url({
      protocol: /^https?$/,
      error: (issue) => (issue.input ? 'adresse http ou https attendue' : 'valeur manquante'),
    })
    // L'app est servie à la racine : seule l'origine compte, sans « / » final.
    .transform((value, context) => {
      const url = new URL(value);
      if (url.pathname !== '/' || url.search || url.hash) {
        context.addIssue('adresse sans chemin, paramètre ni ancre attendue');
      }
      return url.origin;
    }),
  BETTER_AUTH_SECRET: z.string('valeur manquante').min(32, 'au moins 32 caractères attendus'),
  GOOGLE_CLIENT_ID: z.string('valeur manquante').min(1, 'valeur manquante'),
  GOOGLE_CLIENT_SECRET: z.string('valeur manquante').min(1, 'valeur manquante'),
  PORT: z.coerce.number('nombre attendu').int().min(1).max(65535).default(3000),
});

export interface Config {
  databaseUrl: string;
  appUrl: string;
  authSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  port: number;
}

/** Lit les variables d'environnement. Toutes les erreurs sont signalées d'un coup. */
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `- ${issue.path[0]?.toString()} : ${issue.message}`,
    );
    throw new Error(`Configuration invalide :\n${problems.join('\n')}\nVoir backend/.env.example.`);
  }

  const values = result.data;
  return {
    databaseUrl: values.DATABASE_URL,
    appUrl: values.APP_URL,
    authSecret: values.BETTER_AUTH_SECRET,
    googleClientId: values.GOOGLE_CLIENT_ID,
    googleClientSecret: values.GOOGLE_CLIENT_SECRET,
    port: values.PORT,
  };
}
