---
paths:
  - "backend/**"
  - "frontend/src/data/**"
  - "frontend/src/features/**/queries.ts"
  - "frontend/src/features/**/mutations.ts"
---

# Base de données

- Le SQL d'une feature s'écrit dans `backend/supabase/schemas/<feature>/`, puis
  `npm run db:migration -- --name <nom>` génère la migration. Relire le fichier généré avant de le
  commiter, surtout s'il supprime quelque chose.
- Une migration déjà fusionnée dans `main` ne se modifie jamais : on en génère une nouvelle.
- Chaque table du schéma `public` a la RLS activée, avec un test pgTAP qui prouve qu'un non-membre
  ne lit rien, dans `backend/supabase/tests/<feature>/`. `rls_enabled.test.sql` vérifie seulement que la RLS est activée.
- Une vue du schéma `public` se crée avec `security_invoker = true`, sinon elle contourne la RLS. Le
  test ci-dessus ne contrôle que les tables.
- Une table synchronisée se change à quatre endroits, dans la même PR :
  1. la table (`schemas/<feature>/`) et sa migration générée ;
  2. ses règles RLS (`schemas/<feature>/`) ;
  3. les règles de synchro (`backend/powersync/`, créé au prototype de synchro) ;
  4. le schéma local (`frontend/src/data/schema.ts`).
- Le type d'une ligne se déduit du schéma (`Database['app_meta']`, dans `schema.ts`), jamais
  réécrit à la main : toute colonne peut valoir `null`.
- Dans PowerSync, une table locale est une vue : `ON CONFLICT` n'y marche pas. Lire, puis insérer ou
  mettre à jour, dans une même transaction.
- `vfs: 'auto'` bascule sans erreur sur une base en mémoire quand le navigateur n'a pas OPFS.
  `is-database-persistent.ts` le détecte : ne pas retirer cet avertissement.
