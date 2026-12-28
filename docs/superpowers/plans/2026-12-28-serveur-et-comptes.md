# Lot 1 : serveur et comptes. Plan de réalisation

> **Pour l'agent qui réalise :** SOUS-COMPÉTENCE REQUISE : superpowers:subagent-driven-development ou
> superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`).

**But :** se connecter à Frigolo avec Google, depuis un serveur Node et PostgreSQL qui remplacent Supabase,
et vérifier que cela marche dans l'app installée sur un iPhone.

**Architecture :** un seul serveur Node (Hono) sert l'API sous `/api/` et l'app construite. Better Auth gère
les comptes dans PostgreSQL, par Drizzle. L'app retient le compte sur l'appareil pour s'ouvrir hors ligne.

**Outils :** Hono 5, `@hono/node-server` 2, Drizzle 0.45, drizzle-kit 0.31, `pg` 8, Better Auth 1.7, Zod 4,
React 19, Vitest 5, Playwright 1.66.

**Conception :** `docs/superpowers/specs/2026-12-28-serveur-comptes-synchro-design.md`

**Écart avec la conception :** le test iPhone (lot 0) devient la tâche 7 de ce lot, avant le lot 2. Une page
jetable devrait reproduire le service worker, le manifeste et Better Auth, donc presque tout ce lot. Si le
test échoue, seuls le bouton et le fournisseur de connexion changent.

**Lots suivants :** la base locale et son effacement à la déconnexion, la synchro, `lists` et `items` auront leur
plan après ce lot. PowerSync et
la page `home` restent en place d'ici là, et `shared/` arrive avec la synchro.

## Contraintes globales

- Node `^22.22.2 || ^24.15.0 || >=26.0.0`. Node exécute le TypeScript du serveur directement, sans build :
  imports relatifs avec l'extension `.ts`, pas d'`enum` ni de propriétés de constructeur.
- Dépendances ajoutées, et aucune autre : back `hono`, `@hono/node-server`, `drizzle-orm`, `pg`, `better-auth`,
  `zod`, et en développement `drizzle-kit`, `@types/pg`, `@types/node`, `typescript`, `vitest`, aux mêmes
  versions que le front pour celles qu'il a déjà ; front
  `better-auth` ; racine `concurrently`. Retirée : `supabase`.
- Code et noms de fichiers en anglais ; interface, commentaires, commits et documentation en français.
- Commits : Conventional Commits en français, 72 caractères au plus pour la première ligne.
- Identifiants UUID. Session de 90 jours, prolongée au plus une fois par jour.
- L'app n'attend jamais le réseau pour s'afficher si un compte est déjà connu de l'appareil.
- Réseau seulement dans `frontend/src/data`. Aucune route de connexion de test dans le serveur.
- Aucune vérification affaiblie, aucun test désactivé.
- Sans Docker (environnement cloud), lancer les tests sur un PostgreSQL local en donnant
  `TEST_DATABASE_URL` et `E2E_DATABASE_URL`.

## Points de vigilance

Cas que la conception ne détaille pas, chacun avec son test dans la tâche indiquée :

1. **Serveur en panne ou Wi-Fi public qui répond une page HTML :** l'app garde le compte et ne déconnecte
   personne (tâche 4).
2. **Connexion Google annulée ou expirée :** retour sur `/login` avec un message en français, pas sur la page
   d'erreur anglaise de Better Auth (tâches 2 et 5).
3. **Fichier d'une ancienne version demandé après une mise à jour :** le serveur répond 404, pas la page
   d'accueil déguisée en JavaScript (tâche 3).
4. **Compte enregistré sur l'appareil illisible :** traité comme absent, sans écran blanc (tâche 4).
5. **Suppression du compte avec une connexion de plus d'un jour :** l'app demande de se reconnecter au lieu
   d'afficher une erreur (tâches 2 et 5).

## Fichiers

```
backend/
  compose.yaml                      PostgreSQL 17, port 54322
  .env.example                      variables attendues
  biome.json                        frontières entre dossiers
  tsconfig.json, vitest.config.ts, drizzle.config.ts
  migrations/                       généré
  src/config.ts                     lit et vérifie les variables d'environnement
  src/server.ts                     démarrage : config, migrations, écoute
  src/app.ts                        assemble les routes
  src/static.ts                     sert l'app construite
  src/db/client.ts                  connexion à PostgreSQL
  src/db/migrate.ts                 applique les migrations
  src/features/auth/                schema.ts, auth.ts, index.ts
  test/reset-database.ts            recrée une base de test
  test/global-setup.ts              prépare la base de Vitest
  test/create-session.ts            crée un compte et sa session pour Playwright
frontend/
  src/data/auth-client.ts           client Better Auth, seul point réseau des comptes
  src/data/account.ts               compte de l'appareil et état de la session
  src/features/auth/                LoginPage, AccountPage, RequireAccount, SessionExpiredBanner, useAccount
  src/app/AppLayout.tsx             en-tête commun
  e2e/support/                      environnement et session de test
```

---

### Tâche 1 : serveur Node et PostgreSQL à la place de Supabase

**Fichiers**
- Supprimer : `backend/supabase/`
- Créer : `backend/compose.yaml`, `.env.example`, `biome.json`, `tsconfig.json`, `vitest.config.ts`,
  `src/config.ts`, `src/db/client.ts`, `src/app.ts`, `src/server.ts`, `test/reset-database.ts`,
  `test/global-setup.ts`
- Modifier : `backend/package.json`, `package.json`, `biome.json`, `.github/workflows/ci.yml` (job `db`)
- Tester : `backend/src/config.test.ts`, `backend/src/app.test.ts`

**Interfaces produites**
- `readConfig(env: NodeJS.ProcessEnv): Config`, avec `Config = { databaseUrl: string; appUrl: string;
  authSecret: string; googleClientId: string; googleClientSecret: string; port: number }`
- `createDatabase(url: string): { db: Database; close: () => Promise<void> }`, avec `Database = NodePgDatabase`
- `createApp(options: { db: Database }): Hono`
- `resetDatabase(url: string): Promise<void>` : supprime puis recrée la base nommée dans l'URL, en passant par
  la base `postgres` du même serveur. Refuse un nom de base qui ne finit pas par `_test` ou `_e2e`. Lancé
  directement (`node test/reset-database.ts`), le fichier traite la base de `DATABASE_URL`.

- [ ] **Étape 1 : retirer Supabase et installer les outils.** Supprimer `backend/supabase/` et la dépendance
  `supabase`. Ajouter les dépendances du back listées plus haut, `"type": "module"`, et ces scripts :

| Script de `backend` | Commande |
| --- | --- |
| `dev` | `node --watch --env-file-if-exists=.env src/server.ts` |
| `start` | `node --env-file-if-exists=.env src/server.ts` |
| `typecheck` | `tsc` |
| `db:start` | `docker compose up -d --wait` |
| `db:stop` | `docker compose down` |
| `db:reset` | `docker compose down --volumes && npm run db:start` |
| `db:test` | `vitest run` |

  `compose.yaml` : image `postgres:17-alpine`, port `127.0.0.1:54322:5432`, base `frigolo`, mot de passe
  `postgres`, volume nommé, contrôle de santé par `pg_isready`. Dans `biome.json` à la racine, remplacer
  l'exclusion de `config.jsonc` par `!backend/migrations`.

- [ ] **Étape 2 : régler TypeScript et Biome.** `backend/tsconfig.json` : `target` ES2023, `module` et
  `moduleResolution` nodenext, `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`,
  `verbatimModuleSyntax`, `exactOptionalPropertyTypes`, et les options strictes de `frontend/tsconfig.json`.
  À la racine, `typecheck` devient `npm run typecheck --workspaces --if-present`. `backend/biome.json`, vérifié
  sur un essai :

```jsonc
// Partout : une feature s'importe par son index.ts
{ "group": ["**/features/*/**", "!**/features/*/index.ts"] }
// En plus, dans src/features/*/** : même règle entre features voisines, et sens des dépendances
{ "group": ["../*/**", "!../*/index.ts", "!../../**"] }
{ "group": ["**/app.ts", "**/server.ts"] }
```

- [ ] **Étape 3 : écrire les tests, qui échouent.** `global-setup.ts` appelle `resetDatabase` sur
  `TEST_DATABASE_URL`, par défaut `postgres://postgres:postgres@127.0.0.1:54322/frigolo_test`.

```ts
test('nomme toutes les variables manquantes', () => {
  expect(() => readConfig({})).toThrow(
    /DATABASE_URL.*APP_URL.*BETTER_AUTH_SECRET.*GOOGLE_CLIENT_ID.*GOOGLE_CLIENT_SECRET.*\.env\.example/s,
  );
});
test('refuse un secret trop court', () => {
  expect(() => readConfig({ ...valid, BETTER_AUTH_SECRET: 'court' })).toThrow(/BETTER_AUTH_SECRET/);
});
test('écoute sur le port 3000 par défaut', () => {
  expect(readConfig(valid).port).toBe(3000);
});

test('répond quand la base est joignable', async () => {
  const response = await app.request('/api/health');
  expect([response.status, await response.json()]).toEqual([200, { status: 'ok' }]);
});
test('répond 503 quand la base est injoignable', async () => {
  // Base créée avec createDatabase('postgres://postgres@127.0.0.1:1/absente')
  expect((await offlineApp.request('/api/health')).status).toBe(503);
});
test("une route d'API inconnue répond en JSON", async () => {
  const response = await app.request('/api/nope');
  expect([response.status, await response.json()]).toEqual([404, { error: 'not-found' }]);
});
```

- [ ] **Étape 4 : vérifier l'échec.** `npm run db:start` puis `npm run db:test`. Attendu : échec, modules
  introuvables.
- [ ] **Étape 5 : écrire `config.ts`, `client.ts`, `app.ts` et `server.ts`.** Zod valide la configuration, avec
  un secret de 32 caractères au moins. `/api/health` lance `select 1`. `server.ts` s'arrête proprement sur
  `SIGTERM` et `SIGINT`. `.env.example` contient les adresses locales (`APP_URL=http://localhost:5173`) et laisse
  vides le secret et les identifiants Google, avec un commentaire sur la façon de les obtenir.
- [ ] **Étape 6 : adapter le job `db` de la CI.** Service `postgres:17-alpine` sur le port 54322 avec contrôle de
  santé, puis `npm ci` et `npm run db:test`. Plus aucune commande `supabase`.
- [ ] **Étape 7 : vérifier.** `npm run db:test` et `npm run check` passent. `git grep -il supabase -- backend
  .github package.json biome.json` ne rend rien.
- [ ] **Étape 8 : commiter.** `feat(db): remplacer Supabase par un serveur Node et PostgreSQL`

### Tâche 2 : comptes et sessions côté serveur

**Fichiers**
- Créer : `backend/drizzle.config.ts`, `src/db/migrate.ts`, `src/features/auth/schema.ts`, `auth.ts`,
  `index.ts`, `backend/migrations/` (généré)
- Modifier : `backend/src/app.ts`, `src/server.ts`, `test/global-setup.ts`, `backend/package.json`
- Tester : `backend/src/features/auth/auth.test.ts`

**Interfaces**
- Utilise : `Config`, `Database`, `createDatabase`, `resetDatabase`
- Produit : `authOptions(config: AuthConfig, db: Database)`, retour déduit avec `satisfies BetterAuthOptions`,
  et `AuthConfig = Pick<Config, 'appUrl' | 'authSecret' | 'googleClientId' | 'googleClientSecret'>` ;
  `createAuth(config: AuthConfig, db: Database)` ; `type Auth = ReturnType<typeof createAuth>` ;
  `migrateDatabase(db: Database): Promise<void>` ; `createApp(options: { db: Database; auth: Auth }): Hono`

- [ ] **Étape 1 : écrire `authOptions`.** Valeurs imposées : `baseURL` égale à `appUrl`, fournisseur `google`,
  `session: { expiresIn: 7_776_000, updateAge: 86_400 }`, `user.deleteUser.enabled: true`,
  `advanced.database.generateId: 'uuid'`, `onAPIError.errorURL` égale à `${appUrl}/login`. Garder la limite
  d'ancienneté d'un jour pour supprimer un compte, valeur par défaut de Better Auth.
- [ ] **Étape 2 : générer les tables et la migration.** Dans un fichier temporaire qui exporte
  `auth = createAuth(…)` : `npx auth@1.7 generate --config <fichier> --output src/features/auth/schema.ts --yes`,
  puis supprimer ce fichier. Résultat attendu : tables `user`, `session`, `account` et `verification`, en UUID,
  avec suppression en cascade depuis `user`. Scripts ajoutés : `db:migration` → `drizzle-kit generate`,
  `postdb:migration` → `npm run db:migrate`, `db:migrate` → `node --env-file-if-exists=.env src/db/migrate.ts`.
  `db:reset` se termine par `npm run db:migrate`. Lancer `npm run db:migration -- --name accounts` et relire le
  SQL.
- [ ] **Étape 3 : écrire les tests, qui échouent.** Ils créent comptes et sessions avec le plugin `testUtils` de
  Better Auth, ajouté dans le test seulement : `betterAuth({ ...authOptions(config, db), plugins: [testUtils()] })`.
  Origine envoyée par défaut : `appUrl`. Les fonctions appelées ci-dessous (`getSession`, `signOut`,
  `deleteUser`, `countRows`, `cookieFor`…) sont de petites aides locales à ce fichier de test.

```ts
test('rend le compte connecté', async () => {
  const body = await getSession(headers);
  expect(body.user).toMatchObject({ id: user.id, name: 'Ana', email: user.email });
});
test('rend null sans session', async () => {
  expect(await getSession(new Headers())).toBeNull();
});
test('garde la session 90 jours', async () => {
  const days = (Date.parse((await getSession(headers)).session.expiresAt) - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(89.9);
});
test('prolonge une session utilisée après plus d’un jour', async () => {
  // Ramener expires_at à 80 jours en base, puis lire la session
  expect(await remainingDaysAfterRead()).toBeGreaterThan(89.9);
});
test('protège le cookie, et le réserve à HTTPS quand l’adresse est en HTTPS', async () => {
  expect(await cookieFor('http://localhost:5173')).toMatchObject({ httpOnly: true, sameSite: 'Lax', secure: false });
  expect(await cookieFor('https://frigolo.example')).toMatchObject({ httpOnly: true, sameSite: 'Lax', secure: true });
});
test('envoie vers Google avec la bonne adresse de retour', async () => {
  expect(googleUrl.origin).toBe('https://accounts.google.com');
  expect(googleUrl.searchParams.get('redirect_uri')).toBe(`${appUrl}/api/auth/callback/google`);
});
test('une connexion annulée revient sur la page de connexion', async () => {
  // Connexion lancée avec errorCallbackURL '/login', retour avec error=access_denied
  expect(cancelled.headers.get('location')).toBe('/login?error=access_denied');
});
test('un retour de Google inconnu revient sur la page de connexion', async () => {
  expect(unknownState.headers.get('location')).toBe(`${appUrl}/login?error=state_mismatch`);
});
test("refuse une demande venue d'un autre site", async () => {
  expect((await signOut(headers, 'https://evil.example')).status).toBe(403);
});
test('supprime le compte et tout ce qui en dépend', async () => {
  expect((await deleteUser(headers)).status).toBe(200);
  expect(await countRows(user.id)).toEqual({ users: 0, sessions: 0, accounts: 0 });
});
test('demande une connexion récente pour supprimer le compte', async () => {
  // Reculer created_at de la session de 2 jours
  const response = await deleteUser(headers);
  expect([response.status, (await response.json()).code]).toEqual([400, 'SESSION_EXPIRED']);
  expect((await countRows(user.id)).users).toBe(1);
});
```

- [ ] **Étape 4 : vérifier l'échec.** `npm run db:test`. Attendu : `/api/auth/*` répond 404.
- [ ] **Étape 5 : brancher.** `createApp` confie `GET` et `POST /api/auth/*` à `auth.handler`, avant la réponse
  404 de l'API. `server.ts` applique les migrations avant d'écouter. `global-setup.ts` aussi, après
  `resetDatabase`.
- [ ] **Étape 6 : vérifier.** `npm run db:test` et `npm run check` passent.
- [ ] **Étape 7 : commiter.** `feat(auth): gérer les comptes Google sur le serveur`

### Tâche 3 : le serveur sert l'app

**Fichiers**
- Créer : `backend/src/static.ts`, `backend/src/static.test.ts`, `frontend/e2e/support/environment.ts`,
  `frontend/e2e/server.spec.ts`
- Modifier : `backend/src/app.ts`, `src/server.ts`, `package.json`, `frontend/package.json`,
  `frontend/vite.config.ts`, `frontend/playwright.config.ts`, `.github/workflows/ci.yml` (job `e2e`)

**Interfaces**
- Utilise : `createApp`, `resetDatabase`
- Produit : `serveApp(root: string): Hono` ; `createApp(options: { db: Database; auth: Auth; appRoot?: string })` ;
  dans `environment.ts`, `e2eUrl = 'http://localhost:4173'` et `serverEnv: Record<string, string>` (base
  `frigolo_e2e` ou `E2E_DATABASE_URL`, secret de test, faux identifiants Google, port 4173)

- [ ] **Étape 1 : écrire les tests, qui échouent,** sur un dossier temporaire avec `index.html`, `sw.js` et
  `assets/a-1234.js`.

```ts
test.each([
  ['/', 200, 'no-cache'],
  ['/account', 200, 'no-cache'], // route de l'app : rend index.html
  ['/sw.js', 200, 'no-cache'],
  ['/assets/a-1234.js', 200, 'public, max-age=31536000, immutable'],
])('%s répond %i avec le cache %s', async (path, status, cache) => {
  const response = await app.request(path);
  expect([response.status, response.headers.get('cache-control')]).toEqual([status, cache]);
});
test("un fichier d'une ancienne version répond 404, pas la page d'accueil", async () => {
  expect((await app.request('/assets/ancien.js')).status).toBe(404);
});
```

- [ ] **Étape 2 : vérifier l'échec,** puis écrire `serveApp` avec `serveStatic` de `@hono/node-server`. En
  production, `server.ts` donne `frontend/dist`, résolu depuis `import.meta.url`.
- [ ] **Étape 3 : relier les commandes.** Racine : `dev` lance front et back avec `concurrently`, qui s'arrêtent
  ensemble ; `start` construit l'app puis lance le serveur ; `db:migrate` est ajouté ; `preview` est retiré, aux
  deux endroits, car il servirait l'app sans son API. Vite relaie `/api` vers `http://localhost:3000`, sans
  changer l'en-tête `Host`.
- [ ] **Étape 4 : écrire le parcours, qui échoue** dans Chromium, seul à piloter le service worker.

```ts
test("le service worker laisse passer l'API", async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto('/api/health');
  await expect(page.locator('body')).toContainText('"status":"ok"');
});
```

- [ ] **Étape 5 : lancer Playwright sur le vrai serveur.** La commande de `webServer` construit l'app, lance
  `backend/test/reset-database.ts`, puis `backend/src/server.ts`, avec `serverEnv`. Elle attend `/api/health`. Attendu : le nouveau parcours échoue et
  affiche « Frigolo ».
- [ ] **Étape 6 : corriger le service worker.** Dans `workbox` : `navigateFallbackDenylist: [/^\/api\//]`. Sans
  cela, le retour de Google serait intercepté.
- [ ] **Étape 7 : ajouter PostgreSQL au job `e2e` de la CI,** comme dans le job `db`.
- [ ] **Étape 8 : vérifier.** `npm run db:test`, `npm run check` et `npm run e2e` passent, anciens parcours
  compris.
- [ ] **Étape 9 : commiter.** `feat(pwa): servir l'app et l'API depuis le même serveur`

### Tâche 4 : le compte connu de l'appareil

**Fichiers**
- Créer : `frontend/src/data/auth-client.ts`, `frontend/src/data/account.ts`
- Modifier : `frontend/biome.json`, `frontend/package.json`
- Tester : `frontend/src/data/account.test.ts`

**Interfaces produites,** dans `src/data/account.ts` :

```ts
export interface Account { id: string; name: string; email: string }
export type AccountState =
  | { status: 'checking' } // aucun compte sur l'appareil, réponse du serveur attendue
  | { status: 'signed-out' }
  | { status: 'signed-in'; account: Account; session: 'unknown' | 'active' | 'expired' };

export function getAccountState(): AccountState;
export function subscribeToAccount(listener: () => void): () => void;
export function refreshAccount(): Promise<void>;
export function signInWithGoogle(returnTo: string): Promise<'redirecting' | 'unreachable'>;
export function signOut(): Promise<'signed-out' | 'unreachable'>;
export function deleteAccount(): Promise<'deleted' | 'recent-sign-in-required' | 'unreachable'>;
```

Le compte est gardé dans `localStorage`, sous la clé `frigolo.account`, et vérifié par Zod à la lecture.

- [ ] **Étape 1 : écrire les tests, qui échouent.** Ils utilisent le vrai client Better Auth et remplacent
  seulement `fetch`. Chaque test recharge le module (`vi.resetModules()`) pour repartir de zéro.

| Compte sur l'appareil | Réponse de `get-session` | État attendu après `refreshAccount()` |
| --- | --- | --- |
| aucun | session d'Ana | `signed-in`, `active`, Ana enregistrée |
| aucun | `null` | `signed-out` |
| aucun | réseau coupé, ou statut 502 | `signed-out` |
| Ana | session d'Ana | `signed-in`, `active` |
| Ana | `null` | `signed-in`, `expired`, Ana toujours enregistrée |
| Ana | réseau coupé | `signed-in`, `unknown` |
| Ana | statut 502 | `signed-in`, `unknown` |
| Ana | statut 200 avec une page HTML | `signed-in`, `unknown` |
| `{"id":` (illisible) | `null` | `signed-out`, clé effacée |

```ts
test("ouvre l'app sans attendre le réseau quand le compte est connu", async () => {
  // Ana enregistrée, fetch jamais résolu
  expect(getAccountState()).toEqual({ status: 'signed-in', account: ana, session: 'unknown' });
});
test('se déconnecter oublie le compte', async () => {
  expect(await signOut()).toBe('signed-out');
  expect(localStorage.getItem('frigolo.account')).toBeNull();
});
test('se déconnecter sans réseau garde le compte', async () => {
  expect(await signOut()).toBe('unreachable');
  expect(getAccountState().status).toBe('signed-in');
});
test('supprimer le compte peut demander une connexion récente', async () => {
  // fetch répond 400 avec { code: 'SESSION_EXPIRED' }
  expect(await deleteAccount()).toBe('recent-sign-in-required');
  expect(getAccountState().status).toBe('signed-in');
});
```

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run test`.
- [ ] **Étape 3 : écrire les deux fichiers.** Le client vient de `better-auth/react`. Comportements constatés lors
  de l'essai, à traiter : il lève une exception quand le réseau est coupé, il rend `{ data: null, error: null }`
  sans session, et il rend le texte HTML dans `data` quand la réponse 200 n'est pas du JSON. Zod vérifie donc
  aussi la réponse. `getAccountState` rend le même objet tant que rien ne change.
  `signInWithGoogle` envoie `errorCallbackURL: '/login'`. Se déconnecter demande du réseau : seul le serveur peut
  effacer le cookie.
- [ ] **Étape 4 : protéger la frontière.** Dans `frontend/biome.json`, remplacer partout `@supabase/supabase-js`
  par `better-auth` et ses sous-chemins, à importer seulement dans `src/data`.
- [ ] **Étape 5 : vérifier.** `npm run check` passe.
- [ ] **Étape 6 : commiter.** `feat(auth): retenir le compte pour ouvrir l'app hors ligne`

### Tâche 5 : connexion et page du compte

**Fichiers**
- Créer, dans `frontend/src/features/auth/` : `components/LoginPage.tsx`, `AccountPage.tsx`,
  `RequireAccount.tsx`, `SessionExpiredBanner.tsx`, `hooks/useAccount.ts`, `index.ts` ;
  `frontend/src/app/AppLayout.tsx` ; `frontend/e2e/support/fixtures.ts` ; `backend/test/create-session.ts`
- Modifier : `frontend/src/app/router.tsx`, `frontend/src/app/main.tsx`, `frontend/e2e/home.spec.ts`,
  `offline.spec.ts`, `persistence.spec.ts`
- Tester : `LoginPage.test.tsx`, `AccountPage.test.tsx`, `RequireAccount.test.tsx`, `frontend/e2e/auth.spec.ts`

**Interfaces**
- Utilise : tout `src/data/account.ts` ; `authOptions` et `serverEnv` pour les parcours
- Produit : `LoginPage`, `AccountPage`, `RequireAccount`, `SessionExpiredBanner`, `useAccount(): AccountState` ;
  `create-session.ts` crée un compte neuf et écrit `{ user, cookies }` en JSON, cookies prêts pour
  `context.addCookies` ; la fixture `signIn(context: BrowserContext): Promise<{ name: string; email: string }>`

| Route | Contenu |
| --- | --- |
| `/login` | Titre, bouton « Continuer avec Google » ; renvoie vers `/` si le compte est déjà connu et actif |
| `/` | `HomePage`, protégée |
| `/account` | Nom, email, « Se déconnecter », « Supprimer mon compte », protégée |

Textes imposés :

| Situation | Texte |
| --- | --- |
| Vérification en cours | « Ouverture de Frigolo… » |
| `/login?error=access_denied` | « Connexion annulée. » |
| `/login?error=…`, autre valeur | « La connexion avec Google n'a pas abouti. Réessaie. » |
| Connexion, déconnexion ou suppression sans réseau | « Il faut du réseau pour continuer. Réessaie une fois connecté. » |
| Session expirée | « Reconnecte-toi pour synchroniser. », avec un bouton « Se reconnecter » |
| Confirmation de suppression | « Ton compte et toutes tes listes seront effacés définitivement. », boutons « Supprimer définitivement » et « Annuler » |
| Connexion trop ancienne | « Par sécurité, reconnecte-toi avant de supprimer ton compte. », avec un bouton « Se reconnecter » qui revient sur `/account` |

- [ ] **Étape 1 : écrire les tests des composants, qui échouent,** en remplaçant `@/data/account`.
  - `RequireAccount` : `checking` affiche le texte d'attente ; `signed-out` renvoie vers `/login` ; `signed-in`
    affiche l'écran pour les trois valeurs de `session`, avec le bandeau pour `expired` seulement.
  - `LoginPage` : un clic appelle `signInWithGoogle('/')` et désactive le bouton ; `unreachable` affiche le
    message et réactive le bouton ; les deux erreurs d'URL affichent leur texte.
  - `AccountPage` : supprimer n'appelle `deleteAccount` qu'après confirmation ; « Annuler » n'appelle rien ;
    `recent-sign-in-required` affiche le message, et « Se reconnecter » appelle `signInWithGoogle('/account')`.
- [ ] **Étape 2 : vérifier l'échec,** puis écrire les composants et les routes. `useAccount` s'appuie sur
  `useSyncExternalStore`. `main.tsx` appelle `refreshAccount()` au démarrage et à chaque événement `online`.
  `AppLayout` contient le bandeau, un lien « Mon compte » et l'écran. Boutons de 48 px de haut au moins, par
  `min-h-touch`.
- [ ] **Étape 3 : écrire les parcours, qui échouent.**

```ts
test('sans compte, on arrive sur la connexion', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL('/login');
});
test('le bouton envoie vers Google', async ({ page }) => {
  // Remplace seulement la page de Google : rien ne part vers l'extérieur
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Google' }));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\//);
});
test('la connexion annulée est expliquée', async ({ page }) => {
  await page.goto('/login?error=access_denied');
  await expect(page.getByText('Connexion annulée.')).toBeVisible();
});
test('se déconnecter ferme la session', async ({ page, context, signIn }) => {
  const { email } = await signIn(context);
  await page.goto('/account');
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL('/login');
});
test('supprimer son compte le fait disparaître', async ({ page, context, signIn }) => {
  await signIn(context);
  await page.goto('/account');
  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page).toHaveURL('/login');
});
```

- [ ] **Étape 4 : connecter les anciens parcours** avec `signIn`, avant leur première ouverture. Leurs
  vérifications ne changent pas. `offline.spec.ts` prouve ainsi que l'app s'ouvre hors ligne une fois connecté.
  Dans `persistence.spec.ts`, se connecter à la première ouverture seulement.
- [ ] **Étape 5 : vérifier.** `npm run check`, `npm run db:test` et `npm run e2e` passent. Regarder `/login` et
  `/account` en 390 × 844 et en 1280 × 800.
- [ ] **Étape 6 : commiter.** `feat(auth): se connecter avec Google et gérer son compte`

### Tâche 6 : documentation et réglages de Claude

**Fichiers**
- Créer : `docs/adr/0005-serveur-node-et-synchro-maison.md`, `docs/google-login.md`
- Modifier : `docs/adr/0002-…`, `docs/adr/0004-…`, `docs/architecture.md`, `README.md`, `CLAUDE.md`,
  `.claude/rules/database.md`, `.claude/rules/tests.md`, `.claude/settings.json`,
  `.claude/agents/revue-synchro.md`

- [ ] **Étape 1 : écrire l'ADR 0005** au format des autres : contexte, décision, conséquences, avec les trois
  approches de la conception. L'ADR 0002 passe au statut « remplacé par 0005 ». L'ADR 0004 garde le rangement par
  feature et renvoie au 0005 pour le back.
- [ ] **Étape 2 : écrire `docs/google-login.md`,** pour quelqu'un qui n'a jamais ouvert Google Cloud : créer le
  projet, l'écran de consentement externe, un client « Application Web », les deux adresses de retour
  (`http://localhost:5173/api/auth/callback/google` et celle du tunnel), puis remplir `backend/.env`. Vérifier les
  noms des menus dans la documentation de Google avant de les écrire. Ajouter le protocole de la tâche 7.
- [ ] **Étape 3 : mettre à jour les règles.** Décrire l'état réel : serveur Node, comptes présents, PowerSync
  encore là jusqu'au lot 2. Dans `CLAUDE.md`, les exceptions réseau deviennent : connexion, déconnexion, suppression
  du compte, création et acceptation d'une invitation. Dans `database.md` et `revue-synchro.md`, les droits se
  vérifient dans le serveur, avec un test qui prouve qu'un non-membre ne lit rien. Dans `settings.json`, retirer
  les permissions `supabase` et garder l'interdiction de lire les `.env`.
- [ ] **Étape 4 : vérifier.** `git grep -il supabase` ne rend que les ADR, la conception, ce plan et
  `package-lock.json` s'il le cite encore par une dépendance indirecte. Suivre le README depuis un clone neuf mène à
  une app qui démarre.
- [ ] **Étape 5 : commiter.** `docs(repo): documenter le serveur et la connexion Google`

### Tâche 7 : test sur un vrai iPhone, avant le lot 2

Fait par le porteur du projet, avec `docs/google-login.md`. Le PC lance `npm start`, et
`cloudflared tunnel --url http://localhost:3000` donne une adresse HTTPS temporaire, à reporter dans `APP_URL` et
chez Google.

- [ ] Dans Safari, ouvrir l'adresse et installer l'app sur l'écran d'accueil.
- [ ] Depuis l'app installée, se connecter avec Google. **Attendu :** retour dans l'app installée, connecté.
- [ ] Fermer l'app, la rouvrir. **Attendu :** toujours connecté.
- [ ] Passer en mode avion, fermer, rouvrir. **Attendu :** l'app s'ouvre.
- [ ] Noter la version d'iOS et le résultat dans l'ADR 0005.

**Si le retour se fait dans Safari ou si la session est perdue :** ne pas commencer le lot 2. Remplacer Google par
le code reçu par email (plugin `email-otp` de Better Auth), après accord sur le service d'envoi.

---

## Fin du lot

- [ ] `npm run check`, `npm run db:test` et `npm run e2e` passent, en local et dans la CI.
- [ ] Relecture de la branche entière, agent `revue-synchro` compris.
- [ ] Une PR vers `main`, sur demande : `feat(auth): se connecter avec Google sur un serveur Node`.
