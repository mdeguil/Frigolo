# Frigolo

Web app de listes de courses partagées, installable (PWA) et utilisable hors ligne. Web uniquement.
Feuille de route : liste partagée (V1), recettes qui remplissent la liste (V2), import de recettes
par IA, puis stock simplifié. État actuel : socle technique, sans fonctionnalité métier.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | App sur `http://localhost:5173`, sans Docker |
| `npm run check` | Lint, typecheck, tests unitaires et build |
| `npm run lint:fix` | Corrige le lint et le formatage |
| `npm run e2e` | Parcours Playwright sur le build de production |
| `npm run db:start` / `db:stop` | PostgreSQL local (Docker), Studio sur `http://localhost:54323` |
| `npm run db:test` | Tests pgTAP, base locale démarrée |
| `npm run db:migration -- --name <nom>` | Génère la migration depuis `backend/supabase/schemas/` et l'applique |
| `npm run db:reset` | Recrée la base locale : efface ses données |

## Architecture

Deux espaces de travail npm, chacun avec son `package.json`. Les commandes se lancent à la racine.

`frontend/`, l'app React :

- `src/app` : point d'entrée, routes, providers
- `src/features/<nom>` : une fonctionnalité, avec `components/`, `hooks/`, `queries.ts` (lectures),
  `mutations.ts` (écritures) et `index.ts` (seule porte d'entrée)
- `src/data` : base locale et schéma
- `src/ui` : composants visuels sans métier
- `src/lib` : fonctions pures
- `e2e` : parcours Playwright

`backend/`, la base serveur Supabase. Il n'y a pas de serveur Node :

- `supabase/schemas/<nom>` : tables, RLS et fonctions SQL d'une feature
- `supabase/tests/<nom>` : ses tests pgTAP ; à la racine de `tests/`, ceux qui valent pour toutes
- `supabase/migrations` : généré depuis `schemas/` par `npm run db:migration -- --name <nom>`

Une feature porte le même nom des deux côtés. Un dossier n'est créé que s'il contient un vrai fichier.
Détails : `docs/architecture.md`. Décisions : `docs/adr/`.

Dépendances du front, vérifiées par Biome (`noRestrictedImports` dans `frontend/biome.json`) :

- `app` importe `features`, qui importent `data`, `ui` et `lib`. Jamais dans l'autre sens.
- Une feature s'importe seulement par `@/features/<nom>`. À l'intérieur, imports relatifs.
- `@powersync/web` et `@supabase/supabase-js` ne s'importent que dans `src/data`.

React : un composant par fichier, du même nom ; le chargement de données vit dans un hook, jamais dans
un composant d'affichage.

## Règles hors ligne (non négociables)
- Un écran lit et écrit uniquement dans la base locale. Jamais d'appel réseau direct depuis une feature.
- Exceptions, dans `src/data`, quand le serveur existera : connexion, création et acceptation d'une invitation. L'interface dit clairement qu'il faut du réseau.
- Identifiants : UUID générés sur l'appareil.
- Suppression douce (`deleted_at`), jamais de suppression physique depuis l'app.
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
- Changement de schéma, de règle d'accès ou d'écriture : appeler l'agent `revue-synchro`.

## Terminé, c'est

- `npm run check` et `npm run e2e` passent, et `npm run db:test` si `backend/` a changé.
- Le changement marche hors ligne, ou n'a pas d'effet sur le hors ligne.
- Un comportement nouveau a son test.
- La documentation touchée par le changement est à jour.

Aucune vérification n'est affaiblie ni désactivée pour passer. Pas de nouvelle dépendance sans accord.
