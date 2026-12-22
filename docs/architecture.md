# Architecture

## Dossiers

| Dossier | Contenu | État |
| --- | --- | --- |
| `src/app` | Point d'entrée, routes, providers, enregistrement de la PWA | présent |
| `src/features` | Une fonctionnalité par dossier (`lists`, `items`, `sharing`, `auth`…) | à venir |
| `src/data` | Base locale et schéma ; plus tard, synchro et client serveur | présent |
| `src/ui` | Composants visuels sans métier | présent |
| `src/lib` | Fonctions pures (dates, quantités…) | à venir |
| `supabase` | Configuration, migrations SQL et tests de la base serveur | présent, sans migration |
| `powersync` | Règles de synchronisation | au prototype de synchro |
| `e2e` | Parcours Playwright | présent |
| `docs/adr` | Décisions d'architecture, une par fichier | présent |
| `design` | Logo et charte | à venir |

Un dossier n'est créé que lorsqu'il contient un vrai fichier.

### Une feature

```
src/features/lists/
  components/   composants propres à la feature, sur un seul niveau
  queries.ts    lectures dans la base locale
  mutations.ts  écritures dans la base locale
  index.ts      seule porte d'entrée pour le reste du code
```

## Règles de dépendance

```
app  →  features  →  data, ui, lib
```

- Les imports ne vont que de gauche à droite. `app` peut aussi importer directement `data`, `ui` et
  `lib`. `data` et `ui` n'importent que `lib`, et `lib` n'importe aucun autre dossier.
- Une feature s'importe seulement par son `index.ts` : `@/features/lists`, jamais
  `@/features/lists/queries`. À l'intérieur d'une feature, les imports sont relatifs.
- `@powersync/web` et `@supabase/supabase-js` ne s'importent que dans `src/data`. Un composant qui
  lit la base utilise `@powersync/react`.

Biome refuse ces imports, y compris par chemin relatif : voir `noRestrictedImports` dans `biome.json`.
Il ne voit pas une feature qui s'importe elle-même par son alias : à éviter, l'import serait circulaire.
Dans Biome, un `override` remplace les options de la règle au lieu de les compléter : chaque bloc
répète donc toutes ses interdictions.

## Trajet d'une écriture

Aujourd'hui :

1. L'écran appelle une fonction de `src/data`, ou une mutation de sa feature.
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
C'est ce qui arrive avec WebKit en navigation privée. `e2e/persistence.spec.ts` vérifie que les données
survivent dans un profil normal.

## Base serveur

PostgreSQL tourne dans Docker, lancé par la CLI Supabase. L'app n'y est pas encore reliée et n'a
besoin d'aucune variable d'environnement. Temps réel, stockage de fichiers, fonctions et statistiques
sont désactivés dans `supabase/config.jsonc`.
