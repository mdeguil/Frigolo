# 0002. PowerSync et Supabase pour les données

- Statut : accepté, à confirmer sur iPhone
- Date : 2026-12-22

## Contexte

Une liste doit s'ouvrir et se modifier sans réseau, puis se synchroniser entre plusieurs personnes.
Il faut une base dans le navigateur, une base serveur avec des droits par liste, et une synchro qui ne
perd pas de modification.

## Décision

- Dans le navigateur : SQLite, par PowerSync. Les écrans ne lisent et n'écrivent que là.
- Sur le serveur : PostgreSQL et l'authentification de Supabase, avec des droits par ligne (RLS).
- En développement, PostgreSQL tourne dans Docker, lancé par la CLI Supabase. Le choix de
  l'hébergement est reporté : aucun compte ni service cloud n'est nécessaire pour l'instant.

## Conséquences

- Les données et les droits s'écrivent en SQL standard, donc transférables.
- Une table synchronisée se décrit à quatre endroits : migration, RLS, règles de synchro et schéma
  local. L'agent `revue-synchro` cherche les oublis.
- SQLite en WebAssembly alourdit le premier chargement : environ 4,6 Mo mis en cache, dont 3,4 Mo de
  fichiers `.wasm`.
- `vfs: 'auto'` stocke dans OPFS. S'il manque, comme avec WebKit en navigation privée, la base est
  en mémoire et rien n'est conservé : l'app doit le dire.
- Plan B : Dexie Cloud, si PowerSync se révèle trop lourd ou instable sur iPhone. `@powersync/web`
  n'étant importé que dans `frontend/src/data`, l'essentiel du changement y serait limité, avec les lectures
  des features.
