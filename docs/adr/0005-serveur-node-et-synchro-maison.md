# 0005. Serveur Node, PostgreSQL et synchro maison

- Statut : accepté, connexion confirmée sur iPhone
- Date : 2026-12-28
- Remplace : l'ADR 0002, et la partie back de l'ADR 0004

## Contexte

L'ADR 0002 prévoyait PowerSync et Supabase. À l'usage prévu, cela coûte environ 74 $ par mois pour
éviter la mise en pause, demande quatre endroits à modifier par table et n'offre pas de serveur en
TypeScript.

Détails : [conception](../superpowers/specs/2026-12-28-serveur-comptes-synchro-design.md).

## Approches étudiées

| Approche | Pour | Contre |
| --- | --- | --- |
| PowerSync et Supabase (ADR 0002) | Synchro déjà faite, rien à héberger | Coût mensuel, quatre endroits à modifier par table, pas de serveur en TypeScript |
| Serveur Node avec PowerSync | Synchro déjà faite, base locale du front inchangée | Un service de plus à héberger, droits réglés à deux endroits |
| **Serveur Node avec synchro maison (choisie)** | Un seul service, contrôle total, droits à un seul endroit | Plus longue à écrire ; une erreur peut perdre des données |

Pour la base locale, garder SQLite sans PowerSync a été écarté : environ 3,4 Mo de plus à télécharger,
pour des besoins que Dexie couvre.

## Décision

- Un serveur Node en TypeScript (Hono), avec PostgreSQL et Drizzle. Il sert l'API et l'app construite,
  à la même adresse.
- Les comptes sont gérés par Better Auth, avec Google seulement, sans service d'emails.
- Les droits sont vérifiés par le serveur.
- La synchro est écrite dans le projet, avec Dexie comme base du navigateur.
- Supabase quitte le projet au lot 1, PowerSync au lot 2.

## Conséquences

- Un seul service à héberger, des cookies simples, pas de réglage CORS.
- Le code du serveur est du TypeScript, que Node exécute sans build.
- **L'hébergement, les sauvegardes et les mises à jour sont à la charge du porteur du projet.**
  L'hébergeur n'est pas encore choisi.
- **Une erreur dans la synchro peut perdre des données sans rien dire.** La conception exige des tests
  qui le préviennent : envoi répété, envois simultanés, chaque règle de conflit.
- Les droits ne sont plus garantis par la base : chaque route doit les vérifier, avec un test qui prouve
  qu'un non-membre ne lit rien.
- `npm run dev` demande Docker.
- Depuis le lot 2, PowerSync est parti : la base du navigateur est Dexie, et « Mes listes » remplace la
  page d'accueil provisoire.
- Le serveur retient en mémoire les appareils ouverts : un seul processus peut les prévenir.

## Test sur iPhone

La connexion Google depuis une app installée devait être vérifiée avant le lot 2, avec
[ce protocole](../google-login.md#5-essayer-sur-un-iphone). En cas d'échec, on se serait replié sur un
code reçu par email.

- Date de l'essai : 2026-12-29
- Version d'iOS : non relevée
- Résultat : réussi. La connexion revient dans l'app installée. La session survit à la fermeture, l'app
  s'ouvre en mode avion, une connexion annulée peut être relancée et l'en-tête reste visible en paysage.
