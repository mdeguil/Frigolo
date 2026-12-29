// Prépare tout ce que `npm run dev` demande : backend/.env, puis la base dans Docker.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { completeEnv, GOOGLE_PLACEHOLDER } from './dev-env.ts';

const backend = fileURLToPath(new URL('..', import.meta.url));

prepareEnv();
startDatabase();

function prepareEnv(): void {
  const envFile = new URL('../.env', import.meta.url);
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  const current = existsSync(envFile) ? readFileSync(envFile, 'utf8') : example;
  const { text, added } = completeEnv(current, example);

  if (added.length > 0) {
    writeFileSync(envFile, text);
    // Les noms seulement : une valeur peut être un secret.
    console.log(`backend/.env complété : ${added.join(', ')}.`);
  }
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = parseEnv(text);
  if ([GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET].includes(GOOGLE_PLACEHOLDER)) {
    console.log('Connexion Google pas encore configurée : suis docs/google-login.md.');
  }
}

function startDatabase(): void {
  const docker = spawnSync('docker', ['info'], { stdio: 'ignore' });
  if (docker.error)
    fail("Docker est introuvable. Installe-le, ouvre-le, puis relance 'npm run dev'.");
  if (docker.status !== 0) {
    fail("Docker ne répond pas. Ouvre-le, attends qu'il soit prêt, puis relance 'npm run dev'.");
  }

  const database = spawnSync('docker', ['compose', 'up', '-d', '--wait'], {
    cwd: backend,
    stdio: 'inherit',
  });
  if (database.status !== 0) {
    fail(
      "La base n'a pas démarré : la raison est juste au-dessus. Si le port 54322 est déjà pris, arrête " +
        "dans Docker l'ancienne base Supabase, puis relance 'npm run dev'.",
    );
  }
}

function fail(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}
