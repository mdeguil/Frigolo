---
paths:
  - "backend/**"
  - "shared/**"
  - "frontend/src/data/**"
  - "frontend/src/features/**/queries.ts"
  - "frontend/src/features/**/mutations.ts"
---

# Base de données

## Serveur

- Les tables d'une feature se décrivent dans `backend/src/features/<feature>/schema.ts` (Drizzle), celles
  de la synchro dans `backend/src/sync/schema.ts`, puis
  `npm run db:migration -- --name <nom>` génère la migration. Relire le fichier généré avant de le
  commiter, surtout s'il supprime quelque chose.
- Une migration déjà fusionnée dans `main` ne se modifie jamais : on en génère une nouvelle.
- PostgreSQL ne contrôle pas les droits : le serveur le fait, sur chaque route qui lit ou écrit des
  données. Un test sur un vrai PostgreSQL prouve qu'un non-membre ne lit et ne modifie rien.
- Supprimer son compte efface réellement ses données : c'est la seule suppression physique. Toute table
  liée à un compte doit être couverte, avec un test.
- Les tests du serveur se lancent avec `npm run db:test`, pas avec `npm run check`.

## Base locale (Dexie)

- Chaque compte a sa base, décrite dans `frontend/src/data/local-database.ts`. Le type d'une ligne
  synchronisée part de celui de `shared/` (`ListRecord extends ListRow`), jamais recopié à la main.
- Une modification à envoyer s'écrit par `recordChange` (`src/data/record-change.ts`), ou `recordChanges`
  pour plusieurs lignes en tout ou rien : les lignes et la file changent dans la même transaction, avec les
  seuls champs changés. Ce qui ne part jamais au serveur, comme effacer un refus, s'écrit directement. Seule
  la synchro retire une ligne.
- Un écran lit par `useLocalQuery` ou `useScreenQuery`, avec une fonction de `queries.ts`. Ce qu'elle reçoit
  (`listId`) ne change pas tant que l'écran est monté : une autre valeur ne relancerait pas la lecture. Pour
  en changer, remonter l'écran avec `key`, comme `ListPage.tsx`.
- Une version du schéma Dexie déjà fusionnée dans `main` (`db.version(1)`) ne se modifie jamais : on ajoute
  la suivante.

## Messages de synchro

- Un champ ou une table s'ajoute partout : `schema.ts` et migration ; déclaration à la synchro (un
  `SyncedTable`, voir `backend/src/db/synced-table.ts`, inscrit dans `synced` de `backend/src/sync/push.ts`,
  et la lecture dans `backend/src/sync/pull.ts`) ; `shared/` ; schéma Dexie (`local-database.ts`) ;
  `record-change.ts` et `src/data/sync/` (`apply.ts`), qui traitent `lists` et `items` chacune à sa façon.
- Durcir une règle de validation ou changer un message demande d'augmenter `SYNC_PROTOCOL` (`shared/`).
  La file d'un appareil survit à la mise à jour : la nouvelle version doit encore savoir l'envoyer.
- Ajouter une table ou un champ aux messages demande aussi d'augmenter `SYNC_PROTOCOL`, même si l'ajout
  semble compatible. Sinon une ancienne app note la version d'une liste sans ses articles, et ne les
  demandera jamais, même mise à jour.
