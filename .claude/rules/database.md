---
paths:
  - "backend/**"
  - "frontend/src/data/**"
  - "frontend/src/features/**/queries.ts"
  - "frontend/src/features/**/mutations.ts"
---

# Base de données

## Serveur

- Les tables d'une feature se décrivent dans `backend/src/features/<feature>/schema.ts` (Drizzle), puis
  `npm run db:migration -- --name <nom>` génère la migration. Relire le fichier généré avant de le
  commiter, surtout s'il supprime quelque chose.
- Une migration déjà fusionnée dans `main` ne se modifie jamais : on en génère une nouvelle.
- PostgreSQL ne contrôle pas les droits : le serveur le fait, sur chaque route qui lit ou écrit des
  données. Un test sur un vrai PostgreSQL prouve qu'un non-membre ne lit et ne modifie rien.
- Supprimer son compte efface réellement ses données : c'est la seule suppression physique. Toute table
  liée à un compte doit être couverte, avec un test.
- Les tests du serveur se lancent avec `npm run db:test`, pas avec `npm run check`.

## Base locale (PowerSync, jusqu'au lot 2)

- Le type d'une ligne se déduit du schéma (`Database['app_meta']`, dans `frontend/src/data/schema.ts`),
  jamais réécrit à la main : toute colonne peut valoir `null`.
- Dans PowerSync, une table locale est une vue : `ON CONFLICT` n'y marche pas. Lire, puis insérer ou
  mettre à jour, dans une même transaction.
- `vfs: 'auto'` bascule sans erreur sur une base en mémoire quand le navigateur n'a pas OPFS.
  `is-database-persistent.ts` le détecte : ne pas retirer cet avertissement.
