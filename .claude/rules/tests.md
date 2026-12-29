---
paths:
  - "**/*.test.*"
  - "frontend/e2e/**"
---

# Tests

| Niveau | Outil | Quoi |
| --- | --- | --- |
| Unité | Vitest, à côté du fichier testé | Fonctions de `lib`, états d'un composant (chargement, vide, erreur) |
| Parcours | Playwright, dans `frontend/e2e/` | Ce que l'utilisateur fait, sur le build de production |
| Serveur | Vitest sur un vrai PostgreSQL (`npm run db:test`), à côté du fichier testé | Routes, droits (un non-membre ne lit rien), contraintes |

- `npm run check` ne lance que les tests du front : après un changement dans `backend/` ou `shared/`,
  lancer aussi `npm run db:test`. Les tests de `shared/` sont dans `backend/test/`.
- Une base simulée ne suffit pas pour le serveur : elle ne reproduit pas les écritures simultanées.
- Les parcours ne contactent jamais Google : `frontend/e2e/support/fixtures.ts` crée la session dans la
  base de test (`signIn`). Aucune route de connexion de test n'existe dans le serveur.
- Tout parcours d'écriture a une version hors ligne : écrire, couper le réseau, recharger, relire.
- jsdom n'a ni IndexedDB ni `navigator.locks`. `vitest.setup.ts` simule les verrous (`test/fake-locks.ts`) ;
  un test qui passe par `useLiveQuery` importe `fake-indexeddb/auto`, même quand `queries.ts` est simulé :
  sans lui, aucune lecture n'est lancée.
- Avec `fake-indexeddb` : les lectures, les écritures, le compte et la synchro (`test/fake-sync-server.ts`
  joue le serveur). Avec Playwright : deux onglets, le hors ligne avec le service worker, la persistance, une
  base pleine ou impossible à ouvrir.
- Pour l'état d'un écran, on remplace les modules de `@/data` (comme `@/data/account`), ou `queries.ts` et
  `mutations.ts` de la feature, avec une fabrique (`vi.mock(chemin, () => ({ … }))`). Jamais le hook.
- Le contexte par défaut de Playwright équivaut à la navigation privée : WebKit y garde la base en
  mémoire. Pour tester la persistance, partir de `persistence.spec.ts`.
- Playwright ne pilote les service workers que dans Chromium. Dans WebKit, ils sont bloqués
  (`serviceWorkers: 'block'`) : dès que l'un contrôle la page, `route` n'y voit plus les envois, et un
  parcours qui bloque la synchro ne bloque rien. `service-worker.spec.ts` les garde, dans les deux
  navigateurs. Le hors ligne sur iPhone se vérifie à la main.
- On ne désactive pas un test pour faire passer la CI.
