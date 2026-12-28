# Frigolo

Listes de courses partagées, installables sur le téléphone et utilisables hors ligne. Web uniquement :
pas d'App Store ni de Play Store.

Le dépôt contient pour l'instant le socle technique : une page d'accueil provisoire, la base locale
et la PWA. Les couleurs et l'icône sont provisoires.

## Organisation

- `frontend/` : l'app React, rangée par feature
- `backend/` : la base PostgreSQL et ses règles d'accès, avec Supabase

Toutes les commandes se lancent à la racine.

## Prérequis

- Node 24 à partir de 24.15 (version de `.nvmrc`), 26 ou plus, ou 22 à partir de 22.22.2
- Docker, seulement pour la base serveur (`npm run db:*`)

## Installation

```bash
npm install
npx playwright install chromium webkit
npm run dev
```

L'app s'ouvre sur `http://localhost:5173`. Elle marche sans Docker : ses données sont dans le
navigateur.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm run dev` | Lance l'app en développement (sans service worker) |
| `npm run build` puis `npm run preview` | Construit puis sert la version de production, hors ligne compris |
| `npm run check` | Lint, typecheck, tests unitaires et build |
| `npm run lint:fix` | Corrige le lint et le formatage |
| `npm run test:watch` | Tests unitaires en continu |
| `npm run e2e` | Parcours Playwright, sur Chromium et WebKit |
| `npm run db:start` / `npm run db:stop` | Démarre ou arrête PostgreSQL dans Docker |
| `npm run db:test` | Teste la base (pgTAP) |
| `npm run db:migration -- --name <nom>` | Génère la migration depuis `backend/supabase/schemas/` et l'applique en local |
| `npm run db:reset` | Recrée la base locale et efface ses données |

Une fois la base démarrée, Studio est sur `http://localhost:54323`.

## Documentation

- [Architecture](docs/architecture.md)
- [Décisions](docs/adr)
- [Conventions](CLAUDE.md)
