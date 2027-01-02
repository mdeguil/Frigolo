# Architecture

Le dépôt sépare le front et le back, chacun rangé par feature :

```
frontend/   app React (PWA), tests unitaires et parcours Playwright
backend/    serveur Node et base PostgreSQL
shared/     format des messages de synchro, commun au front et au serveur
docs/       architecture, décisions et guides
```

Ce sont trois espaces de travail npm, avec un seul `package-lock.json`. La racine garde ce qui est
commun : Biome, commitlint, lefthook et les scripts, qui appellent ceux de chaque partie.

Une feature porte le même nom des deux côtés : `auth` a ses écrans dans `frontend/src/features/auth` et
ses tables dans `backend/src/features/auth`. Un dossier n'est créé que lorsqu'il contient un vrai
fichier.

```
navigateur                                       serveur Node
┌──────────────────────────────┐                ┌───────────────────────────┐
│ features (écrans)            │                │ app.ts     routes         │
│ src/data                     │   /api/auth    │ features   comptes,       │
│   compte de l'appareil   ────┼───────────────►│   listes, articles        │
│   base locale (Dexie)        │   /api/sync    │ sync       push, pull     │
│   et file à envoyer      ◄───┼───────────────►│ PostgreSQL                │
└──────────────────────────────┘                └───────────────────────────┘
```

## Front

| Dossier de `frontend/` | Contenu | État |
| --- | --- | --- |
| `src/app` | Point d'entrée, routes, providers, en-tête, styles ; écran d'une liste, qui assemble `lists` et `items` (elles ne se connaissent pas) | présent |
| `src/features/auth` | Connexion, page du compte, bandeau de session expirée | présent |
| `src/features/lists` | « Mes listes » (créer, ouvrir) et titre de la liste ouverte (renommer, supprimer) | présent |
| `src/features/items` | Articles de la liste ouverte : ajouter, cocher, modifier, supprimer, vider le panier | présent |
| `src/features/sync-status` | État de la synchro dans l'en-tête, modifications refusées | présent |
| `src/features/app-update` | Service worker et bandeau de mise à jour | présent |
| `src/features/…` | `sharing`… | à venir |
| `src/data` | Base locale, synchro (`sync/`), compte de l'appareil, client des comptes | présent |
| `src/ui` | Composants visuels et gardes des appuis, sans métier | présent |
| `src/lib` | Fonctions pures (textes, dates, quantités…) | présent |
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

Un seul serveur Node, avec Hono. Node exécute le TypeScript directement, sans build.

```
backend/
  compose.yaml            PostgreSQL 17 pour le développement et les tests, port 54322
  .env.example            variables attendues
  migrations/             généré par drizzle-kit, dans l'ordre chronologique
  src/
    server.ts             démarrage : configuration, migrations, écoute
    shutdown.ts           arrêt, même avec des connexions ouvertes
    dev.ts                démarrage en développement, qui lit backend/.env
    config.ts             lit et vérifie les variables d'environnement
    app.ts                assemble les routes
    static.ts             sert l'app construite
    db/                   connexion à PostgreSQL, migrations, ce qu'une feature déclare à la synchro
    features/auth/        tables et réglages de Better Auth
    features/lists/       tables, droits et règles d'écriture des listes
    features/items/       table et règles d'écriture des articles, avec les droits de leur liste
    sync/                 routes push, pull et events ; appareils ouverts (hub.ts) ; table sync_clients
  scripts/                préparation de `npm run dev` : backend/.env, puis la base
  test/                   préparation des bases de test
```

| Route | Rôle |
| --- | --- |
| `/api/health` | `ok` si la base répond, sinon 503 |
| `/api/auth/*` | Better Auth : connexion Google, session, déconnexion, suppression du compte |
| `/api/sync/push` | applique les modifications d'un appareil |
| `/api/sync/pull` | rend ce qui manque à un appareil |
| `/api/sync/events` | annonce en direct les listes changées |
| autre `/api/*` | 404 |
| le reste | l'app construite (`frontend/dist`), si elle existe |

Une requête de plus de 64 Ko vers `/api/` est refusée avec un statut 413, avant toute route. La limite
est de 256 Ko pour `/api/sync/`.

Les routes `push` et `pull` demandent une session, l'en-tête `Origin` de l'app et un message au format de
`shared/`, pour le compte de la session.

`events` ne demande qu'une session. C'est un flux SSE (`text/event-stream`) : après chaque envoi validé,
les appareils ouverts des membres reçoivent `event: list` avec l'identifiant et la version de la liste,
sans nom ni contenu. Un commentaire part toutes les 25 secondes. Le serveur ferme le flux après
15 minutes : le navigateur se reconnecte, et la session est revérifiée. Les appareils ouverts sont
retenus en mémoire : un seul processus du serveur peut les prévenir.

À l'arrêt (`Ctrl+C` ou `SIGTERM`), le serveur ferme ces flux, attend la fin des requêtes en cours et
coupe après 5 secondes les connexions qui restent.

En développement, Vite sert l'app sur le port 5173 et transmet `/api/` au serveur, port 3000. En
production, le serveur sert les deux : une seule adresse, donc pas de réglage CORS.

Les fichiers de `assets/`, qui portent une empreinte dans leur nom, sont gardés en cache un an. Les
autres, dont `index.html` et le service worker, sont revérifiés à chaque fois. Un fichier absent répond
404, jamais la page d'accueil.

### Base de données

Chaque feature décrit ses tables dans son `schema.ts`, et la synchro dans `src/sync/schema.ts`. Pour changer
la base :

1. modifier le `schema.ts` concerné ;
2. lancer `npm run db:start`, puis `npm run db:migration -- --name <nom>` : drizzle-kit écrit la
   migration dans `backend/migrations/`, puis elle est appliquée à la base locale ;
3. relire le fichier généré ;
4. écrire le test, puis lancer `npm run db:test`.

Le serveur applique aussi les migrations qui manquent à chaque démarrage, avant d'écouter.
`npm run db:migrate` le fait sans lancer le serveur.

`db:migrate`, `db:migration` et `db:reset` ont besoin de `DATABASE_URL`, lu dans `backend/.env`.

### Configuration

Tout vient de variables d'environnement, listées dans `backend/.env.example`. En local, elles sont dans
`backend/.env`, jamais commité. `npm run dev` crée ce fichier ou remplit ses valeurs vides
(`backend/scripts/`), sans toucher aux autres. Après une modification, le relancer.

## Comptes

- Se connecter avec Google est obligatoire. La première connexion demande du réseau.
- La session dure 90 jours, prolongée au plus une fois par jour, dans un cookie.
- L'appareil retient le nom, l'email et l'identifiant du compte (`frontend/src/data/account.ts`) : l'app
  s'ouvre ensuite sans attendre le serveur. La session est vérifiée en arrière-plan, au démarrage, au
  retour du réseau et au retour de l'app au premier plan.
- Si la session a expiré, l'app reste utilisable et propose de se reconnecter. Un serveur injoignable,
  muet pendant 10 secondes ou dont la réponse est illisible ne déconnecte personne.
- Les onglets d'un navigateur partagent la même session. Quand l'un se déconnecte ou change de compte,
  les autres le suivent (événement `storage`). Une page restaurée par le bouton « Retour » a manqué cet
  événement : elle relit le compte.
- Supprimer son compte l'efface du serveur. Better Auth demande une connexion de moins d'un jour. L'app
  relit la session juste avant : si un autre compte est connecté, rien n'est supprimé. La demande nomme
  aussi le compte affiché (en-tête `x-expected-account`) : le serveur refuse si ce n'est pas celui de la
  session. Si la réponse se perd, l'app relit la session pour savoir si le compte existe encore.
- Chaque compte a sa base locale. Se déconnecter, supprimer son compte ou passer à un autre l'efface. Si
  un autre onglet bloque l'effacement plus de 2 secondes, il est refait au prochain démarrage. Un compte
  supprimé quitte l'appareil avant cette attente : recharger la page ne le ramène pas.
- Se déconnecter tente d'abord un dernier envoi, 10 secondes au plus. Si cet envoi vide la file mais
  rapporte un refus à lire, la déconnexion s'arrête : la personne lit d'abord le message, qui partirait avec
  la base, puis recommence. S'il reste des modifications, l'app demande avant de les perdre. Si d'autres
  s'ajoutent pendant la demande, rien n'est effacé : le compte reste, session expirée, et l'app redemande
  avec le nouveau nombre.
- Une session expirée n'efface rien. Si une autre personne se connecte alors que des modifications
  attendent encore, un écran propose de revenir au premier compte ou de les abandonner. Abandonner
  demande du réseau : la session est relue, et la file recomptée. Si elle a grandi, rien n'est effacé et
  l'écran montre le nouveau nombre. Si la base ne répond pas, il le dit et demande de recommencer.
  Accepter un nombre inconnu ne vaut que si la base reste muette : dès qu'elle répond, elle est recomptée.
- Une écriture et un effacement ne se croisent jamais, même entre deux onglets : ils prennent le même
  verrou du navigateur (`navigator.locks`), partagé pour écrire, exclusif pour compter puis effacer. Une
  écriture qui attendait trouve la base fermée et échoue.

## Règles de dépendance

Front :

```
app  →  features  →  data, ui, lib
```

- Les imports ne vont que de gauche à droite. `app` peut aussi importer directement `data`, `ui` et
  `lib`. `data` et `ui` n'importent que `lib`, et `lib` n'importe aucun autre dossier.
- Une feature s'importe seulement par son `index.ts` : `@/features/lists`, jamais
  `@/features/lists/queries`. À l'intérieur d'une feature, les imports sont relatifs.
- `dexie` et `better-auth` ne s'importent que dans `src/data`.

Biome refuse ces imports, y compris par chemin relatif : voir `noRestrictedImports` dans
`frontend/biome.json`.
Il ne voit pas une feature qui s'importe elle-même par son alias : à éviter, l'import serait circulaire.
Dans Biome, un `override` remplace les options de la règle au lieu de les compléter : chaque bloc
répète donc toutes ses interdictions.

Un hook lit la base avec `useLocalQuery` (`src/data/use-local-query.ts`), qui enveloppe
`dexie-react-hooks` : une lecture qui échoue devient un état, et elle est retentée.

Back :

```
server  →  app  →  sync  →  features  →  db, config
```

Une feature s'importe par son `index.ts` et n'importe ni `sync`, ni `app`, ni `server` : voir
`backend/biome.json`.

`shared/` ne dépend que de Zod. Le front et le serveur l'importent par `@frigolo/shared`. Il tient dans un
seul fichier, sans import relatif : le front refuse un import qui finit par `.ts`.

## Trajet d'une écriture

1. L'écran appelle une mutation de sa feature (`mutations.ts`), souvent par un hook.
2. `recordChange` (`src/data/record-change.ts`) change la ligne et ajoute les seuls champs changés à la
   file, dans une même transaction. L'identifiant d'une nouvelle ligne est généré sur l'appareil. Pour
   plusieurs lignes en tout ou rien, comme « Vider », c'est `recordChanges`.
3. Les écrans qui lisent cette donnée se mettent à jour. Le réseau n'intervient pas.
4. Le moteur (`src/data/sync/engine.ts`) voit la file grandir et lance un cycle : il l'envoie par lots de
   100, puis demande ce qui a changé ailleurs.
5. Le serveur vérifie les droits, applique, et annonce la nouvelle version aux autres appareils ouverts,
   qui lancent un cycle à leur tour.

### Le moteur de synchro

- Un cycle part aussi au démarrage, à la coupure et au retour du réseau, au retour au premier plan et à
  l'ouverture du flux d'annonces. Seul un onglet visible en lance, et lui seul garde le flux ouvert. Passé en
  arrière-plan, il finit le cycle commencé et laisse son tour s'il l'attendait encore.
- Un verrou du navigateur, distinct de celui des écritures, laisse passer un seul cycle à la fois entre
  tous les onglets. Sans `navigator.locks`, rien ne s'écrit ni ne se synchronise.
- Chaque cycle prévoit le suivant : 5 minutes après une réussite, car le flux peut mourir sans erreur.
  Après un échec, 1 s, puis en doublant jusqu'à 60 s ; une nouvelle écriture, le retour du réseau ou au
  premier plan remet ce délai à zéro. La file n'est vidée que de ce que le serveur a reçu.
- Session refusée ou autre compte connecté : la session est relue. Si elle a vraiment expiré ou changé, le
  moteur attend qu'elle redevienne active ; sinon, il réessaie après 60 s. Version trop ancienne : il
  s'arrête jusqu'au rechargement et cherche une mise à jour, tout de suite, puis à chaque retour du réseau
  ou au premier plan.
- Le serveur reconnaît une modification déjà reçue à son numéro et à l'identifiant (`clientId`) qui
  l'accompagne. Cet identifiant est tiré au hasard à chaque ouverture de la base, et gardé avec chaque
  modification. Si la base revient en arrière (coupure de courant, ancienne copie), une modification déjà
  envoyée est donc ignorée, et une nouvelle ne passe jamais pour une ancienne. Un envoi ne contient que des
  modifications d'une même ouverture, 100 au plus.
- L'état (`syncing`, `idle`, `unreachable`…) est écrit dans la table `device`, que lisent tous les onglets.

### Les messages

Leur format est dans `shared/src/index.ts`. `push` et `pull` portent la version du protocole
(`SYNC_PROTOCOL`) et le compte (`accountId`).

| Message | L'appareil envoie | Le serveur répond |
| --- | --- | --- |
| `push` | `clientId` et 1 à 100 entrées : numéro, table (`lists` ou `items`), ligne, création ou modification, champs changés | le dernier numéro reçu (`lastSeq`) et les refus |
| `pull` | la version qu'il connaît de chaque liste | les listes qui diffèrent, avec leurs articles, et celles à retirer (`removed`) |
| `events` | rien | pour chaque liste changée : identifiant et version |

| Statut de `push` ou `pull` | Cause |
| --- | --- |
| 400 | message mal formé |
| 401 | pas de session |
| 403 | en-tête `Origin` étranger |
| 409 | la session est celle d'un autre compte |
| 413 | requête de plus de 256 Ko |
| 426 | autre version du protocole : l'app doit se mettre à jour |
| 500 | erreur imprévue du serveur |

Un envoi s'applique en une transaction. Une entrée refusée n'arrête pas les autres ; une erreur imprévue
annule tout, et l'appareil renverra. Deux modifications d'un même champ : la dernière reçue gagne. Une liste
ou un article supprimé ne change plus : la modification est acceptée, sans effet. À la réception, l'appareil
pose l'état du serveur, puis remet par-dessus ses modifications en attente.

Un article ne change jamais de liste : `listId` se donne à la création seulement. Un article créé ou changé
augmente la version de sa liste : les annonces et la réception se font donc toujours par liste.

Une liste arrive avec ses articles changés depuis la version connue, supprimés compris : ceux-là quittent
l'appareil. Si l'appareil annonce la version 0, une version plus haute que celle du serveur, ou ne connaît pas
la liste, elle arrive entière (`complete`) : ses articles non supprimés remplacent ceux de l'appareil, sauf
ceux qui ont une modification en attente.

Une liste supprimée arrive sans aucun article, et un appareil qui ne la connaît pas ne la reçoit pas. C'est
l'appareil qui retire alors ses articles, sauf ceux qu'il a créés et pas encore envoyés.

### Les refus

Le serveur refuse une entrée invalide (`invalid`), qui vise une ligne ou une liste inaccessible
(`not-found`), qui crée un identifiant déjà pris (`already-exists`) ou qui crée un article dans une liste
supprimée (`list-deleted`). Il rend l'état actuel de la ligne, s'il est lisible. L'appareil retire l'entrée
de la file, puis rétablit cet état ; sans lui, il retire la ligne et ce qui l'attendait encore.

Quand le serveur n'a pas, ou plus, la liste (elle est refusée sans état, ou la création d'un de ses articles
est refusée avec `list-deleted` ou `not-found`), l'appareil la retire avec ses articles et tout ce qui les
attendait, même prévu pour l'envoi suivant. Un seul message pour la liste nomme les articles perdus, ceux
créés ici que le serveur n'a pas gardés (10 noms au plus, puis « et N autres »). Ceux qui ont été créés puis
supprimés ici ne sont pas nommés, et sans article à nommer il peut n'y avoir aucun message. Si la personne
avait supprimé la liste sur cet appareil, ses articles perdus ne sont pas signalés : elle n'en voulait plus.

Les messages s'affichent sous l'en-tête jusqu'à « J'ai compris ». Ils restent sur l'appareil. Si la réponse
se perd, les refus ne le sont pas : `sync_clients` garde ceux du dernier envoi et les redonne.

La [conception](superpowers/specs/2026-12-28-serveur-comptes-synchro-design.md) explique ces choix. En cas
d'écart, le code et cette page font foi.

## L'écran d'une liste

Sur grand écran, les listes restent à gauche et la liste ouverte est à droite. Un téléphone montre l'une ou
l'autre.

Un article coché est barré tout de suite, mais ne change de place qu'après 1 seconde sans autre cochage, et
jamais pendant un appui. Des gardes empêchent en plus qu'un appui agisse sur autre chose que ce qui était
visé. Aucune ne bloque une action faite au clavier (Entrée, Espace).

| Garde | Ce qu'elle refuse | Où elle est posée |
| --- | --- | --- |
| `useIgnoreRepeatedTap` (`src/ui`) | un second appui au même endroit en moins de 500 ms, même sur ce qui a pris la place | autour de toute l'app (`App.tsx`) |
| `useWholeTap` (`features/items`) | un appui qui finit ailleurs qu'où il a commencé ; qui commence moins de 500 ms après l'ouverture ou la fermeture du formulaire ✎ ou de la question de « Vider » ; ou moins de 300 ms après qu'un article a changé de place ou est parti, ici ou sur un autre appareil. Un article ajouté après tous les autres, panier vide, n'en déplace aucun | autour des articles |
| `DangerButton` (`src/ui`) | un doigt posé à côté du bouton ; un bouton qui n'est pas au même endroit de l'écran depuis 500 ms, même si c'est l'écran qui a bougé (clavier, zoom) | « Supprimer » un article, « Supprimer » une liste et « Vider » dans leur confirmation |

Deux choix voulus :

- « Vider » supprime aussi un article du panier ouvert en modification, texte tapé compris ;
- changer de liste abandonne une modification en cours, comme la saisie de la barre d'ajout.

## Hors ligne

Le service worker met en cache toute l'app au premier chargement. Il n'intercepte pas `/api/` : sinon, le
retour de Google afficherait l'app au lieu de joindre le serveur. Une nouvelle version s'applique quand
l'utilisateur appuie sur « Recharger », ou à la réouverture après avoir fermé tous les onglets de l'app.

Les données sont dans IndexedDB, à travers Dexie, avec une base par compte : les listes (`lists`), les
articles (`items`, ajoutés par la version 2 du schéma), la file à envoyer (`outbox`), les refus à montrer
(`refused`) et l'état de la synchro (`device`). Chaque liste garde la version reçue du serveur, 0 tant qu'il
ne l'a pas rendue ou s'il doit la rendre entière. L'app demande au navigateur de garder ces données, mais il
peut refuser. `persistence.spec.ts` vérifie qu'elles survivent à la fermeture du navigateur.

Si la base ne répond pas en 5 secondes, ou si sa lecture échoue, les listes, la liste ouverte et ses
articles le disent et proposent de recharger.

## Tests

| Commande | Ce qu'elle teste | Base |
| --- | --- | --- |
| `npm run check` | Front : tests unitaires et build ; les trois espaces : lint et typecheck | aucune |
| `npm run db:test` | Serveur et messages de `shared/`, avec Vitest | `frigolo_test`, recréée à chaque fois |
| `npm run e2e` | Parcours Playwright sur le build de production | `frigolo_e2e`, recréée à chaque fois |

`db:test` et `e2e` demandent `npm run db:start` et ne lisent pas `backend/.env`. Sans Docker, donner un
autre PostgreSQL par `TEST_DATABASE_URL` et `E2E_DATABASE_URL` (noms de base finissant par `_test` et
`_e2e`).

## Avant la mise en ligne

L'hébergeur n'est pas choisi. Il faudra :

- un serveur Node allumé en permanence, avec PostgreSQL ;
- une adresse en HTTPS, mise dans `APP_URL` et dans les adresses de retour chez Google ;
- `NODE_ENV=production` : sans lui, Better Auth ne limite pas le nombre de tentatives ;
- l'adresse IP du visiteur dans l'en-tête `x-forwarded-for` (une seule valeur). L'hébergeur ou le
  proxy doit le poser ou le remplacer lui-même : sinon un visiteur envoie la valeur qu'il veut et
  contourne la limite. Sans cet en-tête, la limite est commune à tous, et un visiteur peut bloquer la
  connexion des autres. Si l'hébergeur fait autrement, régler `advanced.ipAddress` dans
  `backend/src/features/auth/auth.ts` ;
- des sauvegardes automatiques de la base, quotidiennes ;
- un seul processus du serveur à la fois : les appareils ouverts sont retenus en mémoire ;
- un hébergeur qui laisse passer les flux SSE, sans les retenir ni les couper trop tôt ;
- après un changement de protocole (`SYNC_PROTOCOL`), ne pas revenir à un ancien serveur : les apps déjà à
  jour ne pourraient plus synchroniser.

Limites connues, à traiter ou à accepter :

- restaurer une ancienne sauvegarde ferait disparaître des appareils, sans message, les listes créées depuis.
  Pour les autres listes, seul un appareil plus à jour que la sauvegarde est touché. S'il synchronise avant
  que la version du serveur ait rattrapé la sienne, il les reçoit entières : il perd les articles créés depuis
  et revient aux anciens noms, quantités et cochages. Sinon, il lui manque des changements et il peut garder
  des articles que le serveur n'a pas. Rien ne force aujourd'hui cette réception entière ;
- `sync_clients` grossit d'une petite ligne par ouverture de l'app qui envoie des modifications, effacée
  seulement avec le compte ;
- un flux d'annonces déjà ouvert survit jusqu'à 15 minutes à la fin de sa session (identifiants et versions
  seulement), et le nombre de flux par compte n'est pas limité ;
- le journal du serveur peut contenir le nom des listes et des articles quand une requête SQL échoue ;
- supprimer son compte n'efface pas la copie gardée par un autre appareil, où la session paraît seulement
  expirée ;
- un serveur arrêté alors que l'appareil a du réseau se voit au bout de 5 minutes au plus, sous le nom
  « Hors ligne ».
