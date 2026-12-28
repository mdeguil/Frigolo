// Démarrage en développement. Sous Node 22, `--watch` avec `--env-file-if-exists` plante quand
// backend/.env n'existe pas : le fichier est donc chargé ici, s'il existe.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
// Les variables déjà présentes dans l'environnement l'emportent sur celles du fichier.
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Import différé : le serveur lit sa configuration dès son chargement.
await import('./server.ts');
