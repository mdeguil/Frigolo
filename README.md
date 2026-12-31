# Frigolo

Listes de courses partagées, installables sur le téléphone et utilisables hors ligne. Web uniquement :
pas d'App Store ni de Play Store.

On peut pour l'instant se connecter avec Google, gérer son compte, et créer, renommer et supprimer ses
listes. Dans une liste, on ajoute des articles avec leur quantité, on les coche (ils passent « Dans le
panier »), on les modifie, on les supprime et on vide le panier. Les listes et les articles s'utilisent avec
ou sans réseau, et se synchronisent entre les appareils. Une liste ne se partage pas encore. Les couleurs et
l'icône sont provisoires.

## Organisation

- `frontend/` : l'app React, rangée par feature
- `backend/` : le serveur Node et sa base PostgreSQL
- `shared/` : le format des messages échangés entre les deux

Toutes les commandes se lancent à la racine.

## Prérequis

- Node 24 à partir de 24.15 (version de `.nvmrc`), 26 ou plus, ou 22 à partir de 22.22.2
- Docker, lancé, pour la base PostgreSQL
- Un client OAuth Google, pour se connecter : voir [la marche à suivre](docs/google-login.md)

## Installation

Une seule fois :

```bash
npm install
```

Puis, avec Docker ouvert, une seule commande lance tout :

```bash
npm run dev
```

Elle crée `backend/.env` ou remplit ses valeurs vides, démarre la base, puis l'app et le serveur. Elle ne
change jamais une valeur déjà remplie. La base reste allumée après `Ctrl+C` : `npm run db:stop` l'arrête.

Si tu as déjà lancé l'ancienne version, arrête d'abord sa base Supabase dans Docker : elle utilise aussi
le port 54322.

L'app s'ouvre sur `http://localhost:5173`, le serveur écoute sur le port 3000. Ouvre exactement cette
adresse (pas `127.0.0.1`), celle de `APP_URL`. La page de connexion s'affiche, mais la connexion
n'aboutit qu'avec de vrais identifiants : suis [le guide Google](docs/google-login.md).

Après une modification de `backend/.env`, relance `npm run dev`.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | Lance tout en développement : base, serveur et app (sans service worker) |
| `npm run dev -w frontend -- --host` | Montre l'app aux autres appareils du réseau local, pour voir l'affichage sur un téléphone. Sans serveur : pas de connexion |
| `npm start` | Construit l'app, puis le serveur la sert avec l'API sur `http://localhost:3000` |
| `npm run build` | Construit l'app dans `frontend/dist` |
| `npm run check` | Lint, typecheck, tests unitaires du front et build, sans base |
| `npm run lint:fix` | Corrige le lint et le formatage |
| `npm run test:watch` | Tests unitaires du front en continu |
| `npm run e2e` | Parcours Playwright, sur Chromium et WebKit |
| `npm run db:start` / `npm run db:stop` | Démarre ou arrête PostgreSQL dans Docker |
| `npm run db:test` | Tests du serveur, sur une base de test |
| `npm run db:migration -- --name <nom>` | Génère une migration depuis les `schema.ts` et l'applique |
| `npm run db:migrate` | Applique les migrations qui manquent |
| `npm run db:reset` | Recrée la base locale et efface ses données |

`db:migrate`, `db:migration` et `db:reset` lisent `DATABASE_URL` dans `backend/.env`.

Pour se connecter après `npm start`, mets `APP_URL=http://localhost:3000` dans `backend/.env` et ajoute
l'adresse de retour correspondante chez Google. Pour revenir à `npm run dev`, remets
`APP_URL=http://localhost:5173`.

Avant le premier `npm run e2e`, installe les navigateurs avec
`npx playwright install chromium webkit` (sous Linux, ajoute `--with-deps`). `db:test` et `e2e`
demandent `npm run db:start`.

## Documentation

- [Architecture](docs/architecture.md)
- [Connexion Google et essai sur iPhone](docs/google-login.md)
- [Décisions](docs/adr)
- [Conventions](CLAUDE.md)
