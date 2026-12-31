# Les articles et l'écran d'une liste

- Statut : écran validé le 2026-12-30
- Date : 2026-12-30
- Complète : [étape 1](2026-12-28-serveur-comptes-synchro-design.md), dont les règles de données, de synchro et
  de conflit restent valables. Seul ce qui manquait ou change est écrit ici.

## But

Faire de Frigolo une vraie liste de courses : ouvrir une liste, y ajouter des articles, les cocher en magasin
d'une main et sans réseau, puis tout retrouver sur ses autres appareils.

**C'est réussi si :**

- ajouter dix articles à la suite se fait sans quitter le clavier ;
- cocher marche en mode avion, et un appui de trop ne coche jamais un autre article ;
- aucun article ajouté ne disparaît sans que l'app le dise.

**Hors périmètre :** partage, tri par rayon, ordre manuel, fusion des doublons, annulation d'une suppression,
nombre d'articles dans « Mes listes », déplacement d'un article vers une autre liste.

## L'écran

```
Téléphone                          PC
┌──────────────────────────────┐   ┌──────────────────┬───────────────────────────┐
│ Mes listes       Mon compte  │   │ Mes listes       │ Courses semaine         ⋯ │
│           À jour             │   │                  │                           │
│ Courses semaine            ⋯ │   │ ▌Courses semaine │ ☐ Lait            2     ✎ │
│                              │   │  Anniversaire    │ ☐ Farine      500 g  ◌  ✎ │
│ ☐ Lait               2     ✎ │   │                  │                           │
│ ☐ Farine         500 g  ◌  ✎ │   │ [Nouvelle liste ]│ Dans le panier (1) [Vider]│
│                              │   │                  │ ☑ Œufs            6     ✎ │
│ Dans le panier (1)   [Vider] │   │                  │                           │
│ ☑ Œufs               6     ✎ │   │                  │ [Article      ] [Qté] [+] │
│                              │   └──────────────────┴───────────────────────────┘
│ [Article        ] [Qté] [ + ]│    ◌ = pas encore envoyé
└──────────────────────────────┘
```

| Geste | Résultat |
| --- | --- |
| Toucher une liste | Elle s'ouvre, à l'adresse `/lists/:listId` |
| Ajouter | Nom, quantité facultative, puis Entrée ou « + ». Le curseur revient sur le nom et l'article ajouté est visible |
| Toucher la ligne d'un article | Il passe dans le panier, ou en sort |
| ✎ | La ligne devient un formulaire : nom, quantité, puis « Supprimer » à gauche, « Annuler » et « Enregistrer » à droite (sur téléphone, « Supprimer » est seul en dessous). Tab passe par « Enregistrer », « Annuler », puis « Supprimer » |
| « Supprimer » un article | Il part sans confirmation |
| « Vider » | Une confirmation, puis les articles montrés dans le panier sont supprimés |
| ⋯ | « Renommer » et « Supprimer la liste ». Ces deux boutons quittent l'écran « Mes listes » |

- **La liste ne bouge pas sous le doigt.** Un article coché est barré tout de suite, mais ne rejoint « Dans le
  panier » qu'après une seconde sans autre cochage. Sinon, les lignes remontent et l'appui suivant touche le mauvais
  article. Quand elles viennent de bouger, un appui est ignoré pendant 300 ms : il visait l'ancienne place, et il se
  refait. Un second appui au même endroit en moins de 500 ms est ignoré, dans toute l'app.
- **Le formulaire d'ajout reste visible** en bas de l'écran, au-dessus de la barre du téléphone.
- **Le repère ◌** d'un article dit que lui n'est pas encore envoyé. Celui d'une liste ne parle que de son nom. L'état de
  la synchro, en haut, compte le tout.
- **Pendant une modification,** l'article reste à sa place, même s'il est coché ailleurs : la saisie n'est pas perdue.
- **Sur grand écran,** les listes sont à gauche et la liste ouverte à droite. Sans liste ouverte, la partie droite
  invite à en choisir une.
- **Liste introuvable** (supprimée, ou adresse fausse) : l'écran le dit et ramène à « Mes listes ». Tant que l'appareil
  n'a encore rien reçu du serveur, il dit plutôt que la liste arrive.

## Approches étudiées

**Saisir la quantité**

| Approche | Pour | Contre |
| --- | --- | --- |
| **Deux champs (choisie)** | Rien à deviner | Un appui de plus quand il y a une quantité |
| Un champ, séparé par l'app | Plus rapide | Se trompe sur « 7 Up » ou « lait 2 % » |

**Articles ajoutés hors ligne à une liste supprimée ailleurs**

| Approche | Pour | Contre |
| --- | --- | --- |
| Les accepter sans effet, comme un renommage | Rien à écrire | Des articles disparaissent en silence |
| Faire revivre la liste | Rien n'est perdu | Contredit « une suppression est définitive » |
| **Les refuser et nommer les articles perdus (choisie)** | La personne peut les remettre ailleurs | Un motif de refus de plus |

Cocher, modifier ou supprimer un article d'une liste supprimée reste accepté sans effet, comme un renommage.

## Données et messages

- **`items`** : `id`, `list_id`, `name` (1 à 200 caractères), `quantity` (texte, 50 caractères au plus, vide sans
  quantité), `in_cart`, `created_at`, `deleted_at`, `row_version`. Supprimer le compte efface ses articles avec ses
  listes.
- Un article ne change jamais de liste : `listId` se donne à la création seulement.
- Un changement d'article augmente la version de sa liste. Les annonces et la réception par liste ne changent donc
  pas.
- **Réception :** une liste changée arrive avec ses articles changés. Elle arrive entière (`complete`) si l'appareil ne
  la connaît pas, en a la version 0 (jamais rendue par le serveur, ou à redemander entière) ou une version plus haute
  que celle du serveur (sauvegarde restaurée) : elle remplace alors celle de l'appareil. Les modifications en attente
  sont remises par-dessus.
- **Un article supprimé** quitte la base de l'appareil dès que le serveur le confirme, avec ce qui l'attendait encore.
- **Nouveau motif de refus,** `list-deleted`, pour un article créé dans une liste supprimée. L'app affiche un seul
  message par liste, avec le nom des articles perdus.
- **`SYNC_PROTOCOL` passe à 2.** Une app pas encore à jour garde sa file et propose de recharger. Les modifications de
  listes déjà en attente restent valables.

## Laissé à la réalisation

Découpage des composants, dessin des icônes ✎ et ⋯, largeurs sur grand écran, textes des messages d'erreur.
