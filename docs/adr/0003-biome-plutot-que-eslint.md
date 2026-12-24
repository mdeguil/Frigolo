# 0003. Biome plutôt qu'ESLint et Prettier

- Statut : accepté
- Date : 2026-12-22

## Contexte

Le projet utilise TypeScript 7, que `typescript-eslint` ne prend pas encore en charge. Il faut un
outil de lint et de formatage qui marche avec cette version, et qui sache faire respecter les règles
de dépendance entre dossiers.

## Décision

Biome fait le lint et le formatage. Ni ESLint ni Prettier.

## Conséquences

- Un seul outil, avec des réglages communs à la racine et les règles d'import dans `frontend/`, assez rapide pour tourner à chaque commit et
  après chaque modification faite par Claude.
- Les frontières d'architecture passent par `noRestrictedImports`. La règle compare le texte des
  imports, sans résoudre les fichiers : elle suppose l'alias `@/` et des features sur un seul niveau.
- Biome n'a pas toutes les règles de l'écosystème ESLint, surtout celles qui s'appuient sur les
  types. TypeScript en mode strict couvre une partie du manque.
- À réévaluer si une règle indispensable n'existe que dans ESLint, une fois TypeScript 7 pris en
  charge.
