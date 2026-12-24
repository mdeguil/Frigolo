# Architecture

Le dépôt sépare le front et le back, chacun rangé par feature :

```
frontend/   app React (PWA), tests unitaires et parcours Playwright
backend/    base serveur : PostgreSQL et règles d'accès, avec Supabase
docs/       architecture et décisions
```

Ce sont deux espaces de travail npm, avec un seul `package-lock.json`. La racine garde ce qui est
commun : Biome, commitlint, lefthook et les scripts, qui appellent ceux de chaque partie.

Une feature porte le même nom des deux côtés : `lists` aura ses écrans dans
`frontend/src/features/lists` et ses tables dans `backend/supabase/schemas/lists`. Un dossier n'est
créé que lorsqu'il contient un vrai fichier.

## Front

| Dossier de `frontend/` | Contenu | État |
| --- | --- | --- |
| `src/app` | Point d'entrée, routes, providers, styles | présent |
| `src/features/home` | Page d'accueil provisoire | présent |
| `src/features/app-update` | Service worker et bandeau de mise à jour | présent |
| `src/features/…` | `lists`, `items`, `sharing`, `auth`… | à venir |
| `src/data` | Base locale et schéma ; plus tard, synchro et client serveur | présent |
| `src/ui` | Composants visuels sans métier | présent |
| `src/lib` | Fonctions pures (dates, quantités…) | à venir |
| `e2e` | Parcours Playwright | présent |

Une feature ne contient que ce dont elle a besoin :

```
frontend/src/features/lists/
  components/   composants, un par fichier, sur un seul niveau
  hooks/        chargement des données et état des écrans
  queries.ts    lectures dans la base locale
  mutations.ts  écritures dans la base locale
  index.ts      seule porte d'entrée pour le reste du code
```

## Back

Le back n'est pas un serveur Node : c'est PostgreSQL, avec l'authentification et l'API de Supabase. Son
code est du SQL.

```
backend/supabase/
  config.jsonc           réglages de la pile locale
  schemas/<feature>/     tables, RLS et fonctions SQL ; à venir
  tests/<feature>/       tests pgTAP de la feature ; à venir
  tests/*.test.sql       tests qui valent pour toutes les tables
  migrations/            généré, dans l'ordre chronologique ; à venir
```

`schemas/` décrit l'état voulu. Pour ajouter une table :

1. l'écrire dans `backend/supabase/schemas/<feature>/`, avec sa RLS ;
2. lancer `npm run db:migration -- --name <nom>`, qui compare avec les migrations existantes, écrit la
   suivante et l'applique en local. L'ordre des dossiers ne compte pas ;
3. relire le fichier généré ;
4. écrire le test dans `tests/<feature>/`, puis lancer `npm run db:test`.

`migrations/` reste un dossier unique : la CLI Supabase l'impose, car une migration peut toucher
plusieurs features et leur ordre compte. `npm run db:migration` échoue tant que `schemas/` n'existe pas.

Les règles de synchronisation iront dans `backend/powersync/`, au prototype de synchro.

## Règles de dépendance du front

```
app  →  features  →  data, ui, lib
```

- Les imports ne vont que de gauche à droite. `app` peut aussi importer directement `data`, `ui` et
  `lib`. `data` et `ui` n'importent que `lib`, et `lib` n'importe aucun autre dossier.
- Une feature s'importe seulement par son `index.ts` : `@/features/lists`, jamais
  `@/features/lists/queries`. À l'intérieur d'une feature, les imports sont relatifs.
- `@powersync/web` et `@supabase/supabase-js` ne s'importent que dans `src/data`. Un composant qui
  lit la base utilise `@powersync/react`.

Biome refuse ces imports, y compris par chemin relatif : voir `noRestrictedImports` dans
`frontend/biome.json`.
Il ne voit pas une feature qui s'importe elle-même par son alias : à éviter, l'import serait circulaire.
Dans Biome, un `override` remplace les options de la règle au lieu de les compléter : chaque bloc
répète donc toutes ses interdictions.

## Trajet d'une écriture

Aujourd'hui :

1. L'écran appelle une mutation de sa feature (`mutations.ts`), souvent par un hook.
2. Elle écrit dans SQLite, dans le navigateur, avec un identifiant généré sur l'appareil.
3. Les écrans qui lisent cette donnée se mettent à jour. Le réseau n'intervient pas.

À partir du prototype de synchro, la suite se fera en arrière-plan :

4. PowerSync garde l'écriture en file d'attente jusqu'au retour du réseau.
5. `src/data` l'envoie à Supabase, avec les seuls champs changés. La RLS vérifie les droits.
6. PowerSync transmet la nouvelle valeur aux autres appareils membres de la liste.

## Hors ligne

Le service worker met en cache toute l'app au premier chargement, dont SQLite compilé en WebAssembly
(`.wasm`). Une nouvelle version s'applique quand l'utilisateur appuie sur « Recharger », ou à la
réouverture après avoir fermé tous les onglets de l'app.

La base est stockée dans OPFS, le système de fichiers privé du navigateur. Quand OPFS manque,
PowerSync ouvre sans erreur une base en mémoire, perdue à la fermeture : la page d'accueil le signale.
C'est ce qui arrive avec WebKit en navigation privée. `persistence.spec.ts` vérifie que les données
survivent dans un profil normal.

## Base serveur

PostgreSQL tourne dans Docker, lancé par la CLI Supabase. L'app n'y est pas encore reliée et n'a
besoin d'aucune variable d'environnement. Temps réel, stockage de fichiers, fonctions et statistiques
sont désactivés dans `backend/supabase/config.jsonc`.
