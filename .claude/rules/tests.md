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
| Base serveur | pgTAP, dans `backend/supabase/tests/<feature>/` | RLS et contraintes |

- Tout parcours d'écriture a une version hors ligne : écrire, couper le réseau, recharger, relire.
- jsdom n'a ni worker ni OPFS : dans Vitest, on remplace les modules de `@/data`, ainsi que
  `queries.ts` et `mutations.ts` de la feature, avec une fabrique (`vi.mock(chemin, () => ({ … }))`).
  Jamais le hook. La vraie base se teste avec Playwright.
- Le contexte par défaut de Playwright équivaut à la navigation privée : WebKit y garde la base en
  mémoire. Pour tester la persistance, partir de `persistence.spec.ts`.
- Playwright ne pilote les service workers que dans Chromium. Le hors ligne sur iPhone se vérifie à
  la main.
- On ne désactive pas un test pour faire passer la CI.
