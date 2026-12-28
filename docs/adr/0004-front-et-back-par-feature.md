# 0004. Front et back séparés, rangés par feature

- Statut : accepté ; la partie back est remplacée par 0005
- Date : 2026-12-24

## Contexte

Le code de l'app et la configuration de Supabase étaient mélangés à la racine. Les fonctionnalités à
venir (listes, articles, partage) toucheront à la fois des écrans et des tables.

## Décision

- Deux espaces de travail npm : `frontend/` pour l'app, `backend/` pour le serveur.
- Chacun est rangé par feature, avec le même nom des deux côtés.
- Ce que contient le back est décidé dans l'[ADR 0005](0005-serveur-node-et-synchro-maison.md).

## Conséquences

- On trouve au même endroit tout ce qui concerne une feature, côté écran ou côté serveur.
- La racine ne garde que l'outillage commun.
