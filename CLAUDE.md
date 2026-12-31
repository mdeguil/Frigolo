# Frigolo

Web app de listes de courses partagées, installable (PWA) et utilisable hors ligne. Web uniquement.
Feuille de route : liste partagée (V1), recettes qui remplissent la liste (V2), import de recettes
par IA, puis stock simplifié. État actuel : comptes Google et listes personnelles (créer, renommer,
supprimer) avec leurs articles (ajouter, cocher, modifier, supprimer, vider le panier), synchronisées
entre appareils. Le partage viendra ensuite.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | Lance tout : `backend/.env` complété, base, serveur (port 3000), app (`http://localhost:5173`). Demande Docker |
| `npm start` | Construit l'app et la sert avec l'API sur `http://localhost:3000` |
| `npm run check` | Lint, typecheck, tests unitaires du front et build, sans base |
| `npm run lint:fix` | Corrige le lint et le formatage |
| `npm run e2e` | Parcours Playwright sur le build de production, base démarrée |
| `npm run db:start` / `db:stop` | PostgreSQL local (Docker, port 54322) |
| `npm run db:test` | Tests du serveur, base locale démarrée |
| `npm run db:migration -- --name <nom>` | Génère la migration depuis les `schema.ts` et l'applique |
| `npm run db:migrate` | Applique les migrations qui manquent |
| `npm run db:reset` | Recrée la base locale : efface ses données |

## Architecture

Trois espaces de travail npm, chacun avec son `package.json`. Les commandes se lancent à la racine.

`frontend/`, l'app React :

- `src/app` : point d'entrée, routes, providers
- `src/features/<nom>` : une fonctionnalité, avec `components/`, `hooks/`, `queries.ts` (lectures),
  `mutations.ts` (écritures) et `index.ts` (seule porte d'entrée)
- `src/data` : base locale, schéma, compte de l'appareil et tout le réseau
- `src/ui` : composants visuels sans métier
- `src/lib` : fonctions pures
- `e2e` : parcours Playwright

`backend/`, le serveur Node (Hono, Better Auth, Drizzle, PostgreSQL). Node exécute son TypeScript sans
build : imports relatifs avec `.ts`, pas d'`enum` ni de propriétés de constructeur.

- `src/features/<nom>` : tables (`schema.ts`), droits, règles et tests d'une feature ; `index.ts` est
  sa seule porte d'entrée
- `src/sync` : routes de synchro (envoi, réception, annonces)
- `src/db` : connexion et migrations ; `src/app.ts` : routes ; `src/server.ts` : démarrage
- `test` : préparation des bases de test
- `migrations` : généré depuis les `schema.ts` par `npm run db:migration -- --name <nom>`

`shared/` : le format des messages de synchro (Zod), commun au front et au serveur, dans `src/index.ts`.

Une feature porte le même nom des deux côtés. Un dossier n'est créé que s'il contient un vrai fichier.
Détails : `docs/architecture.md`. Décisions : `docs/adr/`.

Dépendances du front, vérifiées par Biome (`noRestrictedImports` dans `frontend/biome.json`) :

- `app` importe `features`, qui importent `data`, `ui` et `lib`. Jamais dans l'autre sens.
- Une feature s'importe seulement par `@/features/<nom>`. À l'intérieur, imports relatifs.
- `dexie` et `better-auth` ne s'importent que dans `src/data`.

Un hook lit la base avec `useLocalQuery` (`@/data/use-local-query`).

React : un composant par fichier, du même nom ; le chargement de données vit dans un hook, jamais dans
un composant d'affichage.

## Règles hors ligne (non négociables)
- Un écran lit et écrit uniquement dans la base locale. Jamais d'appel réseau direct depuis une feature.
- Exceptions, dans `src/data` : connexion, déconnexion, suppression du compte, création et acceptation d'une invitation. L'interface dit clairement qu'il faut du réseau. La session se vérifie aussi au démarrage, au retour du réseau et au retour au premier plan, sans jamais retarder l'affichage d'un compte connu.
- Identifiants : UUID générés sur l'appareil.
- Suppression douce (`deleted_at`), jamais de suppression physique depuis l'app, sauf la suppression du compte, qui efface réellement ses données.
- Une modification n'envoie que les champs changés, pour que deux personnes puissent modifier le même article.
- Toute donnée affichée peut ne pas être encore synchronisée : l'interface le montre.

## Langue

Code, noms de fichiers et identifiants en anglais. Interface, commits, PR et documentation en français.

## Commits et PR

- Conventional Commits en français, première ligne de 72 caractères maximum, vérifiée par commitlint.
  Exemple : `feat(lists): ajouter une liste`.
- Portée facultative : `auth`, `lists`, `items`, `sharing`, `db`, `sync`, `pwa`, `ui`, `deps`,
  `claude`, `repo`.
- `main` ne reçoit que des PR, fusionnées en squash : le titre de la PR devient le commit.
- Description de PR : `.github/pull_request_template.md`.
- Changement de schéma, de règle d'accès, de route du serveur ou d'écriture : appeler l'agent `revue-synchro`.

## Terminé, c'est

- `npm run check` et `npm run e2e` passent, et `npm run db:test` si `backend/` ou `shared/` a changé.
- Le changement marche hors ligne, ou n'a pas d'effet sur le hors ligne.
- Un comportement nouveau a son test.
- La documentation touchée par le changement est à jour.

Aucune vérification n'est affaiblie ni désactivée pour passer. Pas de nouvelle dépendance sans accord.
