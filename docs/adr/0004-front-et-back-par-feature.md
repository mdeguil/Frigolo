# 0004. Front et back séparés, rangés par feature

- Statut : accepté
- Date : 2026-12-24

## Contexte

Le code de l'app et la configuration de Supabase étaient mélangés à la racine. Les fonctionnalités à
venir (listes, articles, partage) toucheront à la fois des écrans et des tables.

## Décision

- Deux espaces de travail npm : `frontend/` pour l'app React, `backend/` pour la base Supabase.
- Chacun est rangé par feature, avec le même nom des deux côtés.
- Le back reste Supabase (voir 0002). Aucun serveur Node n'est ajouté : l'app écrit dans la base locale,
  et PowerSync synchronisera avec PostgreSQL, où la RLS contrôle les droits.
- Le SQL s'écrit dans `schemas/<feature>/`, et la CLI Supabase en génère les migrations.

## Conséquences

- On trouve au même endroit tout ce qui concerne une feature, côté écran ou côté base.
- La racine ne garde que l'outillage commun. Les commandes et les jobs de CI gardent leurs noms.
- `migrations/` ne peut pas être découpé par feature : la CLI les joue dans l'ordre chronologique.
- Modifier `schemas/` sans générer la migration ne change rien en production. La relecture doit vérifier
  que les deux vont ensemble.
- Si une logique ne peut pas vivre dans la base (import de recettes par IA, par exemple), elle ira dans
  une fonction Supabase, sous `backend/supabase/functions/`.
