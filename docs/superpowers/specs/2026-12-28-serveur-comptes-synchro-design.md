# Étape 1 : serveur, comptes et synchronisation

- Statut : validé le 2026-12-28
- Date : 2026-12-28
- Remplace : l'ADR 0002 (PowerSync et Supabase) et la partie back de l'ADR 0004

## But

Une liste écrite sur le PC doit apparaître sur le téléphone, et pouvoir être cochée en magasin sans
réseau. À la fin de cette étape, une personne se connecte avec Google et retrouve ses listes à jour sur
tous ses appareils.

Le partage avec d'autres personnes est l'étape 2. Tout ce qui est construit ici doit pouvoir
l'accueillir sans réécrire la synchro.

**C'est réussi si :**

- une liste créée sur le PC s'affiche sur le téléphone en une ou deux secondes, app ouverte ;
- on peut ouvrir l'app, cocher et ajouter des articles en mode avion, puis tout retrouver sur le PC ;
- aucune modification ne disparaît sans que l'app le dise.

**C'est raté, même si l'app marche, si :**

- une modification est perdue en silence ;
- un écran attend le réseau pour s'afficher ou pour enregistrer ;
- un compte peut lire ou modifier la liste d'un autre.

**Hors périmètre :** partage, recettes, IA, stock, tri par rayon, notifications, envoi d'emails, ordre
manuel des articles, fusion des doublons, annulation d'une suppression, plusieurs serveurs en parallèle.

## Features prévues

Une feature porte le même nom dans `frontend/src/features/` et `backend/src/features/`. Seule l'étape 1
est détaillée ici.

| Version | Feature | Rôle |
| --- | --- | --- |
| V1, étape 1 | `auth` | Connexion Google, session, déconnexion, suppression du compte |
| V1, étape 1 | `lists` | Créer, renommer, supprimer, retrouver ses listes |
| V1, étape 1 | `items` | Ajouter, modifier, mettre dans le panier, supprimer, vider le panier |
| V1, étape 2 | `sharing` | Inviter par lien, rejoindre, voir et retirer des membres, quitter |
| V2 | `recipes` | Recettes, nombre de personnes, envoi des ingrédients dans une liste |
| V3 | `recipe-import` | Recette préparée par l'IA depuis un lien, un texte ou une photo |
| V4, à confirmer après la V2 | `pantry` | Stock simplifié |

Le tri par rayon est proposé juste après la V1, dans `items`.

`sync` n'est pas une feature : toutes s'en servent. `app-update` reste côté front. `home` est provisoire
et disparaît avec l'arrivée de `lists`.

## Approches étudiées

| Approche | Pour | Contre |
| --- | --- | --- |
| PowerSync et Supabase (prévu avant) | Synchro déjà faite, rien à héberger | Environ 74 $ par mois pour éviter la mise en pause, quatre endroits à modifier par table, pas de serveur en TypeScript |
| Serveur Node avec PowerSync | Synchro déjà faite, base locale du front inchangée | Un service de plus à héberger, droits réglés à deux endroits |
| **Serveur Node avec synchro maison (choisie)** | Un seul service, contrôle total, droits à un seul endroit | Plus longue à écrire ; une erreur peut perdre des données, d'où les tests exigés plus bas |

Pour la base locale, garder SQLite sans PowerSync a été écarté : environ 3,4 Mo de plus à télécharger,
pour des besoins que Dexie couvre.

## Décisions déjà prises

- Front : React, TypeScript et Tailwind, un seul code pour téléphone et PC, en web app installable.
- Back : serveur Node en TypeScript avec PostgreSQL. Supabase et PowerSync quittent le projet.
- Synchro codée dans le projet.
- Connexion avec Google, sans service d'emails.
- Rangement par feature, des deux côtés.

## Choix proposés, à confirmer

- Se connecter est obligatoire dès la première ouverture, qui demande donc du réseau.
- Sur un même champ, le dernier changement arrivé au serveur gagne.
- Une suppression ne s'annule pas ; l'app demande confirmation quand elle touche plusieurs articles.
- La quantité est un texte libre.
- Un troisième dossier, `shared/`, contient le format des messages entre le front et le back.
- `npm run dev` demande maintenant Docker.

## Vue d'ensemble

```
navigateur                                            serveur Node
┌────────────────────────────────────┐               ┌───────────────────────────────┐
│ features (écrans)                  │               │ sync   push, pull, events     │
│    │ lit et écrit                  │               │    │                          │
│ src/data                           │  /api/sync    │ features  droits et règles    │
│    base locale (Dexie) + file  ────┼──────────────►│    │                          │
│    d'attente des modifications     │◄──────────────┼─ PostgreSQL                   │
└────────────────────────────────────┘               └───────────────────────────────┘
```

| Besoin | Outil |
| --- | --- |
| Serveur et routes | Hono, avec `@hono/node-server` |
| Tables, requêtes, migrations | Drizzle (`drizzle-orm`, `drizzle-kit`) et `pg` |
| Comptes | Better Auth |
| Base locale du navigateur | Dexie et `dexie-react-hooks` (la bibliothèque libre, pas Dexie Cloud) |
| Vérification des messages | Zod, déjà installé mais inutilisé |

Le serveur Node sert aussi l'app construite (`frontend/dist`). App et API partagent donc la même
adresse : un seul service à héberger, des cookies simples, pas de réglage CORS. `index.html` et le
service worker sont servis sans cache, sinon les mises à jour n'arrivent pas.

### Rangement

```
backend/
  compose.yaml              PostgreSQL local
  drizzle.config.ts
  migrations/               généré par drizzle-kit
  src/
    server.ts               démarrage
    app.ts                  assemblage des routes, service de l'app construite
    db/                     connexion à PostgreSQL
    sync/                   routes push, pull et events ; numérotation des changements
    features/
      auth/                 tables et réglages de Better Auth
      lists/                tables, droits et règles d'écriture
      items/                tables, droits et règles d'écriture
shared/
  src/                      format des messages de synchro (Zod), utilisé par le front et le back
```

Dépendances du back : `app → sync → features → db`. Une feature s'importe seulement par son `index.ts`,
comme dans le front, et Biome le vérifie. Chaque feature déclare ses tables synchronisées à `sync` : quels
champs sont modifiables, quelle validation, à quelle liste appartient la ligne.

`shared/` est un troisième espace de travail. Sans lui, le format des messages serait écrit deux fois et
finirait par diverger.

## Données

Identifiants en UUID générés sur l'appareil. Suppression douce par `deleted_at`.

| Table | Champs principaux |
| --- | --- |
| `lists` | `id`, `name`, `created_at`, `deleted_at`, `version`, `row_version` |
| `list_members` | `list_id`, `user_id`, `joined_at` |
| `items` | `id`, `list_id`, `name`, `quantity`, `in_cart`, `created_at`, `deleted_at`, `row_version` |
| `sync_clients` | `client_id`, `user_id`, `last_seq` |
| `user`, `session`, `account`, `verification` | Gérées par Better Auth |

- `list_members` existe dès l'étape 1, avec le créateur pour seul membre. Tous les droits passent par
  elle : l'étape 2 n'aura qu'à y ajouter des lignes.
- `quantity` est un texte libre (« 2 », « 500 g »), de 50 caractères au plus. Les recettes auront leurs
  propres quantités chiffrées, converties en texte à l'envoi dans une liste.
- `name` fait de 1 à 200 caractères, espaces de bord retirés.
- `created_at` vient de l'appareil et sert seulement à l'ordre d'affichage, jamais à régler un conflit.
- `lists.version` compte les changements de la liste et de ses articles. `row_version` retient, sur chaque
  ligne, la valeur de ce compteur à sa dernière modification.

## Synchronisation

### Écrire sur l'appareil

Une seule fonction de `src/data` écrit. Dans une même transaction Dexie, elle modifie la ligne et ajoute
une entrée à la file d'attente : table, identifiant, seuls champs changés, et un numéro `seq` croissant.
Une suppression est une modification de `deleted_at`. L'écran se met à jour tout de suite.

### Envoyer : `POST /api/sync/push`

L'appareil envoie ses entrées dans l'ordre, par lots de 100 au plus. Chaque lot porte un `clientId`, un UUID
tiré à chaque ouverture de la base locale et gardé avec chaque entrée : si la base revient en arrière après une
coupure de courant, une nouvelle modification n'est jamais prise pour une ancienne. Le serveur traite le lot
dans une transaction :

1. il verrouille la ligne `sync_clients` de l'appareil, et ignore toute entrée dont `seq` est déjà
   traité. Un envoi répété après une coupure n'est donc jamais appliqué deux fois ;
2. pour chaque entrée, il vérifie que le compte est membre de la liste, puis valide les champs. Créer une
   liste en rend son auteur membre. Créer une ligne dont l'identifiant existe déjà est refusé ;
3. il augmente `lists.version`, applique les champs reçus et note `row_version` ;
4. il enregistre `last_seq`, puis répond avec les entrées refusées.

Une entrée refusée ne bloque pas les autres. La réponse contient le motif et l'état actuel de la ligne sur
le serveur, ou rien si le compte n'y a pas accès. L'appareil remet cet état et l'affiche clairement : sans
cela, il garderait une valeur que le serveur n'a jamais acceptée. Une panne imprévue annule tout le lot,
et l'appareil le renverra.

### Recevoir : `POST /api/sync/pull`

L'appareil envoie la dernière version connue de chaque liste. Le serveur répond, à partir d'une même vue
de la base :

- pour une liste connue : la liste et les articles dont `row_version` est plus récent ;
- pour une liste absente de l'envoi : tout son contenu non supprimé ;
- les listes auxquelles le compte n'a plus accès, que l'appareil efface.

L'appareil applique la réponse dans une seule transaction, puis remet par-dessus ses modifications encore
en attente. Sans cette étape, un article coché hors ligne se décocherait à l'écran pendant la synchro.

Un compteur par liste, et non un compteur global, évite un piège : avec un compteur global, deux écritures
simultanées peuvent finir dans le désordre, et un appareil sauterait la plus lente pour toujours. Ici, le
verrou sur la liste les met l'une derrière l'autre.

### Être prévenu : `GET /api/sync/events`

Une connexion SSE, à sens unique, annonce « la liste X est en version N » aux membres connectés. Elle ne
transporte aucune donnée : l'appareil lance un pull s'il est en retard.

### Quand synchroniser

- À l'ouverture, au retour du réseau, au retour au premier plan, après une écriture locale, à la réception
  d'une annonce et à chaque reconnexion SSE.
- Toujours push jusqu'à vider la file, puis pull.
- Après un échec réseau : nouvel essai après 1 s, puis en doublant jusqu'à 60 s.
- Un seul onglet synchronise à la fois, grâce à un verrou du navigateur (`navigator.locks`). Les autres
  lisent la même base locale.

### Règles de conflit

| Cas | Résultat |
| --- | --- |
| Champs différents du même article | Les deux changements sont gardés |
| Même champ | Le dernier arrivé au serveur gagne, même s'il a été fait plus tôt, hors ligne |
| Modification d'un article ou d'une liste supprimés | Reste supprimé, la modification est ignorée |
| Même produit ajouté deux fois | Deux articles, pas de fusion |

Une suppression étant définitive, supprimer une liste et vider le panier demandent une confirmation.

### Anciennes versions de l'app

Une app installée peut rester plusieurs semaines sur une vieille version, avec des modifications en
attente. Chaque message porte un numéro de protocole. Si le serveur ne le gère plus, il répond « mise à
jour nécessaire » : l'app garde sa file et propose de recharger.

## Comptes

- **Se connecter est obligatoire** pour utiliser l'app. La première connexion demande du réseau, et l'écran
  le dit. Ensuite, l'app s'ouvre hors ligne.
- L'appareil retient le nom et l'identifiant du compte, pour s'ouvrir sans interroger le serveur.
- La session dure 90 jours et se prolonge à chaque utilisation. Si elle expire, les listes restent
  visibles et modifiables, avec un message : « Reconnecte-toi pour synchroniser ». La file est gardée.
- La base locale porte l'identifiant du compte. Deux comptes ne partagent jamais leurs données.
- Se déconnecter efface la base locale. S'il reste des modifications non envoyées, l'app prévient et
  demande confirmation. Même règle avant de se connecter avec un autre compte sur le même appareil.
- Supprimer son compte efface réellement ses données du serveur, listes comprises. C'est la seule
  suppression physique. Le cas d'une liste partagée sera tranché à l'étape 2.
  Better Auth exige une connexion récente : l'app demande de se reconnecter si besoin.
- Le service worker ne doit pas intercepter `/api/`. Sinon, il servirait la page d'accueil au retour de
  Google et la connexion échouerait.

### À vérifier avant la synchro

La connexion Google depuis une app installée sur l'écran d'accueil d'un iPhone a longtemps été cassée.
Avant de construire la synchro dessus, un essai sur un vrai iPhone, avec le lot 1, vérifie que :

1. la connexion lancée depuis l'app installée revient bien dans l'app installée ;
2. la session survit à la fermeture de l'app ;
3. l'app s'ouvre en mode avion une fois connecté.

Google exige une adresse en HTTPS : un tunnel temporaire vers le PC de développement suffit, sans choisir
d'hébergeur. En cas d'échec, on se replie sur le code reçu par email, avec un service d'envoi.

**À faire à la main, hors du code :** créer le projet Google Cloud, et mener ce test sur un iPhone.

## Écrans

```
Téléphone                      PC
┌─────────────────────────┐    ┌──────────────────┬───────────────────────────────────┐
│ ‹  Courses semaine    ⋯ │    │ Mes listes       │ Courses semaine                 ⋯ │
│ ✓ À jour                │    │                  │ 2 modifications en attente        │
│                         │    │ ▌Courses semaine │                                   │
│ ☐ Lait              2   │    │  Anniversaire    │ ☐ Lait                       2    │
│ ☐ Farine        500 g   │    │                  │ ☐ Farine                 500 g ◌  │
│                         │    │                  │                                   │
│ Dans le panier (1)      │    │                  │ Dans le panier (1)                │
│ ☑ Œufs              6   │    │                  │ ☑ Œufs                       6    │
│                         │    │                  │                                   │
│ [ Ajouter un article  ] │    │ + Nouvelle liste │ [ Ajouter un article            ] │
└─────────────────────────┘    └──────────────────┴───────────────────────────────────┘
                                                   ◌ = pas encore envoyé
```

- Routes : `/login`, `/` (mes listes), `/lists/:listId`, `/account`.
- Conçu d'abord pour le téléphone, à utiliser d'une main. Sur grand écran, listes et contenu côte à côte.
- Une liste affiche les articles à prendre, puis ceux « dans le panier », par ordre d'ajout.
- Un état global est toujours visible : à jour, modifications en attente, hors ligne, reconnexion
  nécessaire. Chaque ligne non envoyée porte un repère.
- Chaque écran a ses états vide, chargement et erreur.
- La charte n'existe pas encore : on garde les couleurs et polices provisoires de `styles.css`.

## Sécurité

- Droits vérifiés par le serveur à chaque push, pull et annonce, jamais par l'app seule.
- Cookie de session `HttpOnly` et `SameSite=Lax`, `Secure` dès que l'adresse est en HTTPS. En local, Safari
  refuse un cookie `Secure` sur `http://localhost`. Une écriture venue d'une autre origine est refusée.
- Taille des messages limitée, champs inconnus refusés.
- Secrets dans `backend/.env`, jamais commité, avec un `backend/.env.example` sans valeur.

## Tests exigés

| Niveau | Outil | Ce qui doit être prouvé |
| --- | --- | --- |
| Serveur | Vitest, sur un vrai PostgreSQL | Un non-membre ne lit et ne modifie rien ; un push répété ne s'applique qu'une fois ; deux push simultanés sur une liste ne perdent rien ; chaque règle de conflit ; un refus n'arrête pas le lot |
| Base locale | Vitest avec `fake-indexeddb` | Écriture et file dans la même transaction ; un pull garde les modifications en attente ; un refus remet l'état du serveur ; changement de compte |
| Parcours | Playwright, sur le build de production | Deux navigateurs du même compte se synchronisent ; écrire hors ligne, recharger, revenir en ligne ; tailles téléphone et PC |

- Un vrai PostgreSQL, car une base simulée ne reproduirait pas les écritures simultanées.
- Dans les parcours, la session est créée directement dans la base de test. Aucune route de connexion de
  test n'existe dans l'app.
- L'installation et la connexion sur iPhone se vérifient à la main.

## Ce qui change dans le dépôt

- **Dépendances ajoutées :** `hono`, `@hono/node-server`, `drizzle-orm`, `drizzle-kit`, `pg`,
  `better-auth`, `dexie`, `dexie-react-hooks`, et pour le développement `@types/pg`, `fake-indexeddb` et
  `concurrently`. Toutes sont libres et gratuites. Valider ce document vaut accord pour cette liste.
- **Dépendances retirées :** `supabase`, `@powersync/web`, `@powersync/react`, `@powersync/common`.
- **Commandes :** `npm run dev` lance le front et le serveur, et demande donc PostgreSQL, par Docker.
  `db:start`, `db:stop`, `db:reset`, `db:migration` et `db:test` gardent leur nom.
- **CI :** le job `db` utilise PostgreSQL au lieu de Supabase, et `e2e` en a besoin aussi.
- **Documentation :** un nouvel ADR remplace le 0002, l'ADR 0004 est corrigé, et `CLAUDE.md`, `README.md`,
  `docs/architecture.md`, `.claude/rules/`, `.claude/settings.json` et l'agent `revue-synchro` sont mis à
  jour.
- **Avertissement retiré :** « Ce navigateur ne garde pas les données » était propre à PowerSync, qui
  basculait en mémoire sans erreur. Dexie échoue clairement, et l'app affiche alors une erreur. L'app
  demande au navigateur de protéger son stockage (`navigator.storage.persist()`).

## Ordre de réalisation

Une PR par lot, chacune utilisable et testée :

1. serveur, PostgreSQL et comptes, à la place de Supabase, puis test de la connexion Google sur iPhone. Le
   lot 2 ne commence pas avant ce test ;
2. base locale, synchro et `lists`, à la place de PowerSync et de `home` ;
3. `items` et écran de liste complet.

## Reste ouvert

- **Hébergement :** à choisir avant la mise en ligne, sans bloquer le développement. Il faut un serveur
  Node allumé en permanence, car les annonces SSE gardent une connexion ouverte, un PostgreSQL, HTTPS et
  des sauvegardes quotidiennes.
- **Avant les articles (lot 3) :** des articles ajoutés hors ligne à une liste supprimée ailleurs sont
  aujourd'hui acceptés sans effet et sans message. Pour un renommage, c'est acceptable ; pour dix articles,
  il faut le dire à la personne.
- **Avant le partage (étape 2) :** un refus reçu pendant le dernier envoi avant une déconnexion part sans
  avoir été lu. Il faudra le montrer avant d'effacer la base.

## Laissé à la réalisation

Index des tables, noms des fichiers internes, textes exacts des messages, découpage des composants,
façon d'exécuter TypeScript dans Node, période d'envoi des signaux qui gardent la connexion SSE ouverte.
