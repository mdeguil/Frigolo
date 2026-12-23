---
paths:
  - "supabase/**"
  - "powersync/**"
  - "src/data/**"
---

# Base de données

- Une migration déjà fusionnée dans `main` ne se modifie jamais : on en ajoute une nouvelle.
- Chaque table du schéma `public` a la RLS activée, avec un test pgTAP qui prouve qu'un non-membre
  ne lit rien. `supabase/tests/rls_enabled.test.sql` vérifie seulement que la RLS est activée.
- Une vue du schéma `public` se crée avec `security_invoker = true`, sinon elle contourne la RLS. Le
  test ci-dessus ne contrôle que les tables.
- Une table synchronisée se change à quatre endroits, dans la même PR :
  1. la migration (`supabase/migrations/`) ;
  2. ses règles RLS ;
  3. les règles de synchro (`powersync/`, créé au prototype de synchro) ;
  4. le schéma local (`src/data/schema.ts`).
- Le type d'une ligne se déduit du schéma (`Database['app_meta']`, dans `src/data/schema.ts`), jamais
  réécrit à la main : toute colonne peut valoir `null`.
- Dans PowerSync, une table locale est une vue : `ON CONFLICT` n'y marche pas. Lire, puis insérer ou
  mettre à jour, dans une même transaction.
- `vfs: 'auto'` bascule sans erreur sur une base en mémoire quand le navigateur n'a pas OPFS.
  `check-local-database.ts` le détecte : ne pas retirer cet avertissement.
