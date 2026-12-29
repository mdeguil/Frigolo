# Lot 2 : synchro et listes. Plan de réalisation

> **Pour l'agent qui réalise :** SOUS-COMPÉTENCE REQUISE : superpowers:subagent-driven-development ou
> superpowers:executing-plans, tâche par tâche. Les étapes se cochent (`- [ ]`).

**But :** créer, renommer et supprimer ses listes, avec ou sans réseau, et les retrouver à jour sur tous ses
appareils.

**Architecture :** l'app lit et écrit dans une base Dexie propre au compte. Chaque écriture ajoute une entrée à une
file d'attente. Un moteur de synchro envoie la file, puis reçoit les changements ; le serveur vérifie les droits,
numérote les changements par liste et prévient les appareils ouverts par SSE.

**Outils :** Dexie 4.4, `dexie-react-hooks` 4.4, `fake-indexeddb` 6.2, Zod 4, Hono 5 (`streamSSE`), Drizzle 0.45,
PostgreSQL 17, React 19, Vitest 5, Playwright 1.66.

**Conception :** `docs/superpowers/specs/2026-12-28-serveur-comptes-synchro-design.md`

**Lot suivant :** `items`, la route `/lists/:listId` et l'affichage côte à côte sur grand écran. Ici, une liste n'a
qu'un nom et ne s'ouvre pas encore.

## Écarts avec la conception

Quatre manques de la conception, trouvés en préparant ce plan, et leur solution :

1. **Un refus peut se perdre avec la réponse.** Si la réponse d'un push se perd, l'appareil renvoie ses entrées et le
   serveur les ignore, déjà traitées : le refus ne serait jamais annoncé, et l'appareil garderait une valeur que le
   serveur n'a pas. `sync_clients` retient donc les refus du dernier envoi, et les redonne.
2. **Un push peut partir vers le mauvais compte.** Les onglets partagent la session : la base locale d'Ana pourrait
   être envoyée avec la session de Ben. Chaque message porte donc `accountId`, et le serveur refuse s'il diffère.
3. **Supprimer un compte laisserait ses listes.** Seule la ligne `list_members` tomberait avec le compte. `lists`
   reçoit donc `owner_id`, avec suppression en cascade. L'étape 2 décidera du sort d'une liste partagée.
4. **Se reconnecter avec un autre compte Google** quand des modifications attendent : un écran demande quoi faire,
   car l'app n'apprend le nouveau compte qu'au retour de Google.

## Contraintes globales

- Node `^22.22.2 || ^24.15.0 || >=26.0.0`, qui exécute le TypeScript sans build : imports relatifs en `.ts` dans
  `backend/`, pas d'`enum` ni de propriétés de constructeur.
- Dépendances ajoutées, et aucune autre : front `dexie`, `dexie-react-hooks`, et en développement `fake-indexeddb` ;
  front et back `@frigolo/shared` (l'espace de travail). Retirées : `@powersync/web`, `@powersync/react`,
  `@powersync/common`.
- Un écran lit et écrit seulement dans la base locale. Tout le réseau est dans `frontend/src/data`.
- `dexie` ne s'importe que dans `src/data`. Les hooks d'une feature utilisent `dexie-react-hooks`.
- UUID générés sur l'appareil. Suppression douce. Une modification n'envoie que les champs changés.
- Nom d'une liste : 1 à 200 caractères, espaces de bord retirés.
- 100 entrées au plus par envoi. Messages de `/api/sync/` : 256 Ko au plus. Le reste de `/api/` garde 64 Ko.
- Nouvel essai après 1 s, puis en doublant jusqu'à 60 s.
- Code et fichiers en anglais ; interface, commentaires, commits et documentation en français.
- Aucune vérification affaiblie, aucun test désactivé.

## Points de vigilance

Cas que la conception ne détaille pas, chacun avec son test dans la tâche indiquée :

1. **Un onglet se déconnecte pendant qu'un autre synchronise :** l'autre ne recrée ni la base ni le compte (tâche 5).
2. **Une entrée que PostgreSQL ne peut pas stocker** (caractère nul dans un nom) : refusée, au lieu de bloquer toute
   la file pour toujours (tâches 1 et 2).
3. **Un serveur qui répond mal** (page HTML d'un Wi-Fi public, `lastSeq` qui n'avance pas) : la file est gardée, sans
   boucle sans fin (tâche 6).
4. **Créer, renommer et supprimer la même liste hors ligne,** puis un refus au milieu : un seul message, aucune ligne
   fantôme (tâche 4).
5. **Base locale impossible à ouvrir ou pleine :** l'écran le dit, et la saisie n'est pas perdue (tâche 7).

## Fichiers

```
shared/                             troisième espace de travail
  package.json, tsconfig.json
  src/index.ts                      format des messages de synchro (un seul fichier)
backend/
  drizzle.config.ts                 lit aussi src/sync/schema.ts
  src/db/client.ts                  type Transaction, délai maximal d'attente d'un verrou
  src/db/synced-table.ts            ce qu'une feature déclare à la synchro
  src/features/lists/               schema.ts, lists-sync.ts, index.ts
  src/sync/                         schema.ts, push.ts, pull.ts, hub.ts, routes.ts, index.ts
  test/signed-in-user.ts            comptes et sessions de test, sorti de auth.test.ts
frontend/
  src/data/local-database.ts        base Dexie du compte : ouvrir, fermer, effacer
  src/data/record-change.ts         la seule écriture : ligne et file, en une transaction
  src/data/sync/                    apply.ts, api.ts, cycle.ts, engine.ts, index.ts
  src/data/account.ts               effacement de la base, changement de compte
  src/features/lists/               écran « Mes listes »
  src/features/sync-status/         état de la synchro, modifications refusées (front seulement)
  src/features/auth/                déconnexion avec modifications en attente, changement de compte
supprimés : src/data/db.ts, schema.ts, is-database-persistent.ts, src/features/home/, e2e/home.spec.ts
```

---

### Task 1: messages partagés, tables et règles des listes

**Fichiers**
- Créer : `shared/package.json`, `shared/tsconfig.json`, `shared/src/index.ts`, `backend/src/db/synced-table.ts`,
  `backend/src/features/lists/{schema,lists-sync,index}.ts`, `backend/src/sync/schema.ts`,
  `backend/test/signed-in-user.ts`, une migration générée
- Modifier : `package.json` (espace de travail `shared`), `backend/package.json`, `backend/drizzle.config.ts`,
  `backend/biome.json`, `backend/src/db/client.ts`, `backend/src/features/auth/index.ts` (exporte `user`),
  `backend/src/features/auth/auth.test.ts`
- Tester : `backend/src/features/lists/lists-sync.test.ts`, `backend/src/features/auth/auth.test.ts`

**Interfaces produites**

`shared/src/index.ts`, schémas Zod et types déduits (`z.infer`) :

```ts
export const SYNC_PROTOCOL = 1;
export const MAX_PUSH_ENTRIES = 100;
export const listNameSchema;       // rogné, 1 à 200 caractères, caractère nul refusé
export const listCreateSchema;     // strict : { name, createdAt }
export const listUpdateSchema;     // strict : { name?, deletedAt? }, au moins un champ
export const listRowSchema;        // { id, name, createdAt, deletedAt: string | null }
export const pushEntrySchema;      // { seq, table: string, rowId, op: 'create' | 'update', fields: Record<string, unknown> }
export const refusalReasonSchema;  // 'invalid' | 'not-found' | 'already-exists'
export const pushRequestSchema;    // { protocol, accountId, clientId, entries } : 1 à 100, seq strictement croissants
export const pushResponseSchema;   // { lastSeq, refused: { seq, table, rowId, reason, row: ListRow | null }[] }
export const pullRequestSchema;    // { protocol, accountId, lists: Record<listId, version> }
export const pullResponseSchema;   // { lists: { version, list: ListRow }[], removed: listId[] }
export const announcementSchema;   // { id: listId, version }
```

Dates en texte ISO (`z.iso.datetime()`). `table` et `fields` restent larges dans `pushEntrySchema` : une entrée fautive
est refusée seule, au lieu de rendre tout l'envoi illisible et de bloquer la file.

`backend/src/db/synced-table.ts` :

```ts
export interface SyncedTable<Row> {
  /** Listes existantes dont le compte est membre et que ces entrées touchent, à verrouiller ensemble. */
  listIds(tx: Transaction, userId: string, entries: PushEntry[]): Promise<string[]>;
  /** Applique une entrée. Rend le motif si elle est refusée. */
  apply(tx: Transaction, userId: string, entry: PushEntry): Promise<RefusalReason | undefined>;
  /** État actuel de la ligne, ou null si le compte n'y a pas accès. */
  read(tx: Transaction, userId: string, rowId: string): Promise<Row | null>;
}
```

`features/lists/index.ts` exporte `lists`, `listMembers` et `listsSync: SyncedTable<ListRow>`.

**Tables**

| Table | Colonnes |
| --- | --- |
| `lists` | `id` uuid clé, `owner_id` → `user` en cascade, `name`, `created_at`, `deleted_at`, `version` entier, `row_version` entier ; index sur `owner_id` |
| `list_members` | `list_id` → `lists` en cascade, `user_id` → `user` en cascade, `joined_at` ; clé (`list_id`, `user_id`), index sur `user_id` |
| `sync_clients` | `client_id` uuid clé, `user_id` → `user` en cascade, `last_seq` bigint (0), `refusals` jsonb (`[]`) ; index sur `user_id` |

Dates de `lists` et `list_members` avec fuseau horaire (`withTimezone: true`).

- [ ] **Étape 1 : préparer.** Créer `shared/` (`exports` vers `./src/index.ts`, script `typecheck`, réglages stricts de
  `backend/tsconfig.json`), l'ajouter aux espaces de travail et au back. Sortir `createTestAuth` et
  `createSignedInUser` de `auth.test.ts` vers `test/signed-in-user.ts`. **Attendu :** `npm run db:test` passe toujours.
- [ ] **Étape 2 : écrire les tests, qui échouent,** sur un vrai PostgreSQL. Ana et Ben sont deux comptes.

| Cas (`listsSync.apply`) | Attendu |
| --- | --- |
| Ana crée une liste | `undefined` ; `version` et `row_version` à 1 ; Ana propriétaire et seule membre |
| Créer avec un identifiant déjà pris, par Ana ou par Ben | `'already-exists'` ; ligne inchangée |
| Ana renomme | nom changé, `version` et `row_version` à 2 |
| Ana supprime (`deletedAt`) | ligne gardée, `deleted_at` rempli |
| Ana renomme une liste supprimée | `undefined`, rien ne change |
| Ben renomme ou supprime la liste d'Ana | `'not-found'`, rien ne change |
| Renommer une liste inconnue | `'not-found'` |
| Nom vide, de 201 caractères, ou contenant `\u0000` ; champ inconnu ; aucun champ | `'invalid'` |

```ts
test("ne montre pas la liste d'Ana à Ben", async () => {
  expect(await db.transaction((tx) => listsSync.read(tx, ben.id, listId))).toBeNull();
  expect(await db.transaction((tx) => listsSync.listIds(tx, ben.id, [renameEntry(listId)]))).toEqual([]);
});
// Dans auth.test.ts
test('supprimer le compte efface ses listes et ses appareils', async () => {
  // Ana a une liste et une ligne sync_clients ; Ben aussi.
  expect((await deleteUser(headers)).status).toBe(200);
  expect(await countRows(ana.id)).toMatchObject({ lists: 0, listMembers: 0, syncClients: 0 });
  expect(await countRows(ben.id)).toMatchObject({ lists: 1, listMembers: 1, syncClients: 1 });
});
```

- [ ] **Étape 3 : vérifier l'échec,** avec `npm run db:test`.
- [ ] **Étape 4 : écrire tables, migration et règles.** `drizzle.config.ts` lit
  `['./src/features/*/schema.ts', './src/sync/schema.ts']`. Générer avec
  `npm run db:migration -- --name lists_and_sync` et relire le fichier. `client.ts` exporte `Transaction` et règle
  `lock_timeout: 5000` et `idle_in_transaction_session_timeout: 10_000` sur le pool. Une création passe par
  `on conflict do nothing` ; `read` et `apply` ne distinguent jamais « inconnu » de « pas membre ».
- [ ] **Étape 5 : protéger la frontière.** Dans `backend/biome.json`, une feature n'importe pas non plus `sync`.
- [ ] **Étape 6 : vérifier.** `npm run check` et `npm run db:test` passent.
- [ ] **Étape 7 : commiter.** `feat(db): ajouter les listes et leurs règles d'accès`

### Task 2: envoyer et recevoir

**Fichiers**
- Créer : `backend/src/sync/{push,pull,routes,index}.ts`
- Modifier : `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/app.test.ts`
- Tester : `backend/src/sync/{push,pull,routes}.test.ts`

**Interfaces**
- Consomme : `listsSync`, `syncClients`, les schémas de `@frigolo/shared`, `createSignedInUser`.
- Produit :

```ts
// push.ts
export interface ListChange { id: string; version: number; memberIds: string[] }
export function applyPush(db: Database, userId: string, request: PushRequest):
  Promise<{ response: PushResponse; changes: ListChange[] } | 'account-changed'>;
// pull.ts
export function readPull(db: Database, userId: string, request: PullRequest): Promise<PullResponse>;
// routes.ts
export function syncRoutes(options: { db: Database; auth: Auth; appUrl: string }): Hono;
```

`createApp` reçoit en plus `appUrl`.

**Ordre des contrôles de `POST /api/sync/push` et `/pull`**

| Contrôle | Réponse |
| --- | --- |
| Corps de plus de 256 Ko | 413 `payload-too-large` |
| En-tête `Origin` absent ou différent d'`appUrl` | 403 `bad-origin` |
| Pas de session | 401 `signed-out` |
| `protocol` différent de 1, lu avant le reste | 426 `update-required` |
| Message illisible | 400 `invalid-message` |
| `accountId` différent du compte de la session, ou `clientId` d'un autre compte | 409 `account-changed` |

- [ ] **Étape 1 : écrire les tests, qui échouent.**

Routes : un test par ligne du tableau, sur `push` et sur `pull`. Pour 401, 403 et 409, vérifier aussi que la base n'a
pas changé. Un envoi de 100 créations dont chaque nom fait 200 caractères `\u0001` passe (cas le plus lourd).

`push` :

```ts
test('un envoi répété ne s’applique qu’une fois', async () => {
  await push(ana, [create(1, listId, 'Courses'), rename(2, listId, 'Marché')]);
  const again = await push(ana, [create(1, listId, 'Courses'), rename(2, listId, 'Marché')]);
  expect(again.response).toEqual({ lastSeq: 2, refused: [] });
  expect(await readList(listId)).toMatchObject({ name: 'Marché', version: 2 });
});
test('un refus est redonné si la réponse s’est perdue', async () => {
  const first = await push(ana, [rename(1, unknownId, 'X')]);
  const again = await push(ana, [rename(1, unknownId, 'X')]);
  expect(again.response).toEqual(first.response);
  expect(again.response.refused).toMatchObject([{ seq: 1, reason: 'not-found', row: null }]);
});
test('un refus n’arrête pas le lot, et rend l’état final de la ligne', async () => {
  // liste « Courses » existante
  const { response } = await push(ana, [rename(1, listId, ''), rename(2, listId, 'Marché')]);
  expect(response.refused).toMatchObject([{ seq: 1, reason: 'invalid', row: { name: 'Marché' } }]);
});
test('des envois simultanés ne perdent rien', async () => {
  // 8 appareils d'Ana renomment les deux mêmes listes, la moitié dans l'ordre inverse
  expect(await versionsOf([first, second])).toEqual([9, 9]);
});
```

| Autre cas de `push` | Attendu |
| --- | --- |
| Le même envoi deux fois en même temps | appliqué une fois |
| Table inconnue | refus `'invalid'`, `row: null` |
| Deux appareils changent le même nom | le dernier envoi reçu gagne |
| Une erreur imprévue à la 2e entrée (`apply` remplacé par un échec) | rien n'est gardé, `last_seq` non plus |
| `changes` | une entrée par liste changée, avec sa version finale et ses membres ; rien pour un refus |

`pull` :

| `lists` envoyé | Attendu |
| --- | --- |
| `{}` | toutes les listes non supprimées d'Ana, avec leur version ; aucune de Ben |
| version à jour | rien |
| version en retard | la liste |
| version en retard, liste supprimée | la liste, `deletedAt` rempli |
| version plus haute que celle du serveur (sauvegarde restaurée) | la liste |
| version 0 (créée ici, jamais reçue), liste vivante ou supprimée depuis | la liste |
| liste de Ben, ou inconnue | son identifiant dans `removed`, sans aucun contenu |

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run db:test`.
- [ ] **Étape 3 : écrire `applyPush`,** en une transaction :
  1. créer la ligne `sync_clients` si besoin, la relire `for update` ; autre compte : `'account-changed'` ;
  2. verrouiller toutes les listes touchées en une requête, triées par `id` : deux envois croisés ne se bloquent pas ;
  3. appliquer dans l'ordre les entrées dont `seq > last_seq`, par une table de correspondance `{ lists: listsSync }` ;
  4. rendre les nouveaux refus, plus ceux retenus dont le `seq` est renvoyé, chacun avec `read` fait en fin de lot ;
  5. s'il y avait du nouveau, enregistrer `last_seq` et les refus rendus. Les plus anciens sont oubliés : l'appareil les
     a déjà reçus. Un envoi sans rien de nouveau n'écrit rien : arrivé en retard, il effacerait un refus plus récent.
- [ ] **Étape 4 : écrire `readPull`,** dans une transaction `repeatable read`, `read only` : la liste et sa version
  viennent d'une même vue de la base.
- [ ] **Étape 5 : écrire les routes.** Session lue par `auth.api.getSession({ headers })`.
- [ ] **Étape 6 : vérifier.** `npm run check` et `npm run db:test` passent. Appeler l'agent `revue-synchro`.
- [ ] **Étape 7 : commiter.** `feat(sync): envoyer et recevoir les changements des listes`

### Task 3: prévenir les appareils ouverts

**Fichiers**
- Créer : `backend/src/sync/hub.ts`
- Modifier : `backend/src/sync/routes.ts`, `backend/src/app.ts`, `backend/src/server.ts`
- Tester : `backend/src/sync/{hub,events}.test.ts`

**Interfaces produites**

```ts
export interface Hub {
  subscribe(userId: string, send: (announcement: Announcement) => void): () => void;
  announce(changes: ListChange[]): void;
  /** Ferme toutes les connexions : sans cela, le serveur ne s'arrête jamais. */
  close(): void;
  onClose(listener: () => void): () => void;
}
export function createHub(): Hub;
```

`GET /api/sync/events` rend un flux SSE : `event: list`, `data: {"id":…,"version":…}`. Aucun nom, aucun contenu.

- [ ] **Étape 1 : écrire les tests, qui échouent.** Les tests de flux passent par un vrai serveur (`serve`, port 0).

| Cas | Attendu |
| --- | --- |
| Ana a deux appareils ouverts, l'un envoie un changement | les deux reçoivent l'identifiant et la version |
| Ben est ouvert | il ne reçoit rien |
| Sans session | 401 |
| Un appareil part | il est retiré du hub |
| `hub.close()` avec un flux ouvert | le flux se termine et `server.close()` aboutit |
| Un envoi annulé par une erreur | aucune annonce |

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run db:test`.
- [ ] **Étape 3 : écrire le hub et la route,** avec `streamSSE`. L'annonce part après la validation de la transaction.
  Un commentaire SSE toutes les 25 s garde la connexion. Le serveur ferme le flux après 15 minutes : le navigateur se
  reconnecte, et la session est revérifiée.
- [ ] **Étape 4 : arrêter proprement.** Dans `server.ts`, l'arrêt appelle `hub.close()`, puis `server.close()`, puis
  `closeAllConnections()` après 5 s si des connexions restent.
- [ ] **Étape 5 : vérifier.** `npm run db:test` passe. Avec `npm start` et un flux ouvert (`curl -N`), `Ctrl+C` arrête le
  serveur en moins de 6 s.
- [ ] **Étape 6 : commiter.** `feat(sync): prévenir les appareils ouverts d'un changement`

### Task 4: la base locale et la file d'attente

**Fichiers**
- Créer : `frontend/src/data/local-database.ts`, `frontend/src/data/record-change.ts`, `frontend/src/data/sync/apply.ts`
- Modifier : `frontend/package.json`, `frontend/biome.json`
- Tester : `frontend/src/data/{local-database,record-change}.test.ts`, `frontend/src/data/sync/apply.test.ts`

PowerSync reste en place jusqu'à la tâche 7 : l'écran provisoire s'en sert encore.

**Interfaces produites**

```ts
// local-database.ts : une base par compte, nommée `frigolo-<accountId>`
export interface ListRecord extends ListRow { version: number } // 0 tant que le serveur ne l'a pas rendue
export interface OutboxEntry { seq: number; table: 'lists'; rowId: string; op: 'create' | 'update'; fields: Record<string, unknown> }
export interface RefusedChange { id: number; label: string; reason: RefusalReason }
export type SyncLink = 'syncing' | 'idle' | 'unreachable' | 'failed' | 'signed-out' | 'update-required';
export interface DeviceState { key: 'device'; link: SyncLink; pulledAt: string | null } // clientId : dans chaque entrée de la file
export type LocalDatabase; // Dexie : lists 'id', outbox '++seq, [table+rowId]', refused '++id', device 'key'

export function openLocalDatabase(accountId: string): LocalDatabase; // devient la base courante
export function getLocalDatabase(): LocalDatabase;                    // erreur s'il n'y en a pas
export function closeLocalDatabase(): void;
export function deleteLocalDatabase(accountId: string): Promise<void>;
export function deleteOtherLocalDatabases(accountId: string | null): Promise<void>;
// record-change.ts
export type Change = { table: 'lists'; rowId: string } &
  ({ op: 'create'; fields: ListCreate } | { op: 'update'; fields: ListUpdate });
export function recordChange(change: Change): Promise<void>;
// sync/apply.ts
export function applyPushResponse(db: LocalDatabase, response: PushResponse): Promise<void>;
export function applyPullResponse(db: LocalDatabase, request: PullRequest, response: PullResponse): Promise<void>;
```

- [ ] **Étape 1 : écrire les tests, qui échouent,** avec `fake-indexeddb/auto`.

`local-database` :

```ts
test('un onglet qui efface la base ne la voit pas renaître', async () => {
  const other = openInAnotherTab('ana'); // seconde connexion à la même base
  await deleteLocalDatabase('ana');
  await expect(other.lists.count()).rejects.toThrow(); // DatabaseClosedError
  expect(await Dexie.getDatabaseNames()).toEqual([]);
});
```

Aussi : un nouveau `clientId` à chaque ouverture, gardé avec chaque entrée ; deux comptes, deux bases ; `deleteOtherLocalDatabases`
n'efface que les bases `frigolo-` des autres comptes.

`recordChange` :

| Cas | Attendu |
| --- | --- |
| Créer | ligne avec `version: 0`, une entrée `create` |
| Renommer | ligne changée, une entrée avec le seul champ `name` |
| Supprimer | `deletedAt` rempli, ligne gardée |
| Modifier une liste absente ou supprimée | rien, aucune entrée |
| Nom invalide | erreur, ni ligne ni entrée |
| L'écriture de la file échoue | la ligne n'est pas changée non plus |

`apply` :

```ts
test('recevoir garde les modifications en attente', async () => {
  // « Courses » en version 1, renommée « Marché » hors ligne
  await applyPullResponse(db, request, pulled({ version: 2, name: 'Supermarché' }));
  expect(await db.lists.get(id)).toMatchObject({ name: 'Marché', version: 2 });
});
test('un refus remet l’état du serveur et laisse un seul message', async () => {
  // file : create refusé, update refusé, puis update (deletedAt) ajouté pendant l'envoi
  await applyPushResponse(db, { lastSeq: 2, refused: [refusal(1, 'invalid', null), refusal(2, 'not-found', null)] });
  expect(await db.lists.get(id)).toBeUndefined();
  expect(await db.outbox.count()).toBe(0);
  expect(await db.refused.toArray()).toMatchObject([{ label: 'Courses', reason: 'invalid' }]);
});
```

| Autre cas | Attendu |
| --- | --- |
| `lastSeq: 2`, trois entrées en file | la troisième reste |
| Refus avec une ligne, une modification encore en attente | état du serveur, puis la modification par-dessus |
| La même réponse appliquée deux fois | un seul message |
| Une réponse de pull en retard : la version locale a changé depuis la demande | ignorée pour cette liste |
| `removed` | ligne effacée, sauf si des modifications attendent : le push dira le refus |
| Après un pull | `pulledAt` rempli |

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run test`.
- [ ] **Étape 3 : écrire les trois fichiers.** Chaque fonction tient dans une transaction Dexie. Constat de l'essai : par
  défaut, une base effacée par un autre onglet se recrée vide à la lecture suivante. Il faut
  `db.on('versionchange', () => { db.close(); return false; })`, où `return false` empêche Dexie de rouvrir. Un refus ne
  touche jamais `version` : sinon, un changement non reçu serait sauté.
- [ ] **Étape 4 : protéger la frontière.** Dans `frontend/biome.json`, ajouter partout `dexie`, à importer seulement
  dans `src/data`.
- [ ] **Étape 5 : vérifier.** `npm run check` passe.
- [ ] **Étape 6 : commiter.** `feat(sync): garder les listes et la file sur l'appareil`

### Task 5: la base suit le compte

**Fichiers**
- Créer : `frontend/src/features/auth/components/AccountSwitchPage.tsx`
- Modifier : `frontend/src/data/account.ts`, `frontend/src/features/auth/components/RequireAccount.tsx`,
  `frontend/src/app/main.tsx`
- Tester : `frontend/src/data/account.test.ts`, les tests des composants modifiés

**Interfaces**
- Consomme : la tâche 4.
- Produit, dans `account.ts` :

```ts
export type AccountState = /* états actuels */
  | { status: 'switching'; account: Account; next: Account; pendingCount: number };
/** Abandonne les modifications de l'ancien compte et passe au nouveau. */
export function confirmAccountSwitch(): Promise<void>;
```

- [ ] **Étape 1 : écrire les tests, qui échouent.**

| Situation | Attendu |
| --- | --- |
| Compte connu au démarrage | sa base est ouverte, les autres bases `frigolo-` sont effacées |
| Se déconnecter, ou supprimer son compte | base effacée, puis `signed-out` |
| L'effacement ne répond pas pendant 2 s | déconnecté quand même ; la base part au prochain démarrage |
| La session est celle de Ben, file d'Ana vide | base d'Ana effacée, `signed-in` avec Ben |
| La session est celle de Ben, 2 modifications d'Ana en attente | `switching`, `pendingCount: 2` ; base et compte d'Ana gardés |
| Puis `confirmAccountSwitch()` | base d'Ana effacée, `signed-in` avec Ben |
| Puis retour avec la session d'Ana | `signed-in` avec Ana, file intacte |
| Un autre onglet se déconnecte | `signed-out`, base fermée |

```ts
test("une session lue avant la déconnexion d'un autre onglet ne ramène pas le compte", async () => {
  const answer = holdSessionRequest(ana);
  const refreshed = refreshAccount();
  signOutInAnotherTab(); // localStorage seul : l'événement storage n'est pas encore arrivé
  answer();
  await refreshed;
  expect(localStorage.getItem('frigolo.account')).toBeNull();
});
```

`RequireAccount` : `switching` affiche `AccountSwitchPage` ; passer d'Ana à Ben remonte les écrans (`key` sur
l'identifiant du compte). `AccountSwitchPage` : « 2 modifications d'Ana n'ont pas été envoyées. », bouton principal
« Revenir au compte d'Ana » (connexion Google), bouton « Les abandonner et continuer avec Ben ».

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run test`.
- [ ] **Étape 3 : écrire.** Le compteur `departures` passe aussi dans `localStorage`
  (`frigolo.departures`, un nouvel UUID à chaque départ), et `checkSession` le compare avant et après la réponse : cela
  ferme la course entre onglets signalée au lot 1. `main.tsx` relit aussi la session au retour au premier plan : le
  bandeau « Reconnecte-toi » ne reste plus affiché après une reconnexion faite dans un autre onglet.
- [ ] **Étape 4 : vérifier.** `npm run check` passe. Appeler l'agent `revue-synchro`.
- [ ] **Étape 5 : commiter.** `feat(auth): effacer la base locale avec le compte`

### Task 6: le moteur de synchro

**Fichiers**
- Créer : `frontend/src/data/sync/{api,cycle,engine,index}.ts`
- Modifier : `frontend/src/app/main.tsx`, `frontend/src/features/auth/components/SignOut.tsx`
- Tester : `frontend/src/data/sync/{api,cycle,engine}.test.ts`, `SignOut.test.tsx`

**Interfaces**
- Consomme : les tâches 2 à 5.
- Produit :

```ts
// api.ts
export type SyncFailure = 'unreachable' | 'failed' | 'signed-out' | 'account-changed' | 'update-required';
export type SyncResult<T> = { ok: true; data: T } | { ok: false; failure: SyncFailure };
export function push(request: PushRequest): Promise<SyncResult<PushResponse>>;
export function pull(request: PullRequest): Promise<SyncResult<PullResponse>>;
// cycle.ts : vide la file par lots de 100, puis reçoit
export function runCycle(db: LocalDatabase, accountId: string): Promise<'done' | SyncFailure>;
// engine.ts
export function retryDelay(failures: number): number; // 1 → 1 000, 2 → 2 000, … 60 000 au plus
/** Suit le compte affiché. Rend la fonction d'arrêt. */
export function startSync(): () => void;
// index.ts exporte startSync et :
/** Tente un dernier envoi, 10 s au plus. Rend le nombre de modifications restantes. */
export function settlePendingChanges(): Promise<number>;
```

- [ ] **Étape 1 : écrire les tests, qui échouent.** Seul `fetch` est remplacé ; la base est `fake-indexeddb`.

| Réponse (`api`) | Résultat |
| --- | --- |
| Réseau coupé, 10 s sans réponse, 502, ou 200 avec une page HTML | `unreachable` |
| 401 / 409 / 426 | `signed-out` / `account-changed` / `update-required` |
| 400, 413, 500, ou JSON inattendu | `failed` |

| Cas (`cycle`) | Attendu |
| --- | --- |
| 250 entrées en file | trois envois (100, 100, 50), puis un pull |
| Une écriture pendant l'envoi | envoyée avant le pull |
| Le deuxième envoi échoue | les 100 premières entrées sont parties, les autres restent ; pas de pull |
| `lastSeq` plus petit que la première entrée envoyée | `failed`, un seul appel : pas de boucle |
| Pull | envoie toutes les listes locales, sauf celles en version 0 qui ont des modifications en attente |
| Liste créée ici, envoyée, puis supprimée ailleurs avant le premier pull | elle disparaît |
| Base locale restaurée d'une ancienne copie | une entrée déjà reçue n'est pas appliquée deux fois ; une nouvelle, écrite sous un nouveau `clientId`, l'est toujours |
| Deux cycles demandés en même temps | l'un après l'autre, jamais mêlés |

| Cas (`engine`) | Attendu |
| --- | --- |
| Démarrage, retour du réseau, retour au premier plan, écriture locale, annonce d'une version différente, ouverture du flux | un cycle |
| Annonce de la version déjà connue | rien |
| Un déclencheur pendant un cycle | un seul cycle de plus, après |
| Échecs répétés | nouveaux essais à 1 s, 2 s, 4 s… ; le retour du réseau repart à zéro |
| `signed-out` ou `account-changed` | relit la session (`refreshAccount`) |
| `update-required` | file gardée, plus d'essai avant le rechargement, recherche d'une mise à jour du service worker |
| Compte déconnecté ou en `switching` | arrêt, aucun envoi |
| `link` | écrit dans `device` à chaque changement, lisible par tous les onglets |

`SignOut` : si `settlePendingChanges()` rend 0, déconnexion directe. Sinon : « 2 modifications n'ont pas été envoyées.
Elles seront perdues. », boutons « Annuler » (focus) et « Se déconnecter quand même ».

- [ ] **Étape 2 : vérifier l'échec,** avec `npm run test`.
- [ ] **Étape 3 : écrire.**
  - Les écritures de tous les onglets se voient par `liveQuery(() => db.outbox.count())` : aucune feature n'appelle la
    synchro.
  - `navigator.locks` : un verrou entoure chaque cycle entier, envoi et réception, dernier envoi avant déconnexion
    compris. Il est obligatoire : deux cycles mêlés laisseraient une ancienne valeur sous une version à jour. Seuls les
    onglets visibles lancent des cycles.
  - `EventSource` se ferme pour de bon après un 401 : après chaque cycle réussi, rouvrir le flux s'il est fermé.
  - `DatabaseClosedError` arrête le moteur sans message : la base vient d'être effacée.
  - Au démarrage, demander `navigator.storage.persist()` sans attendre la réponse.
- [ ] **Étape 4 : vérifier.** `npm run check` passe. Appeler l'agent `revue-synchro`.
- [ ] **Étape 5 : commiter.** `feat(sync): synchroniser l'appareil avec le serveur`

### Task 7: l'écran « Mes listes », à la place de PowerSync

**Fichiers**
- Créer : `frontend/src/features/lists/` : `queries.ts`, `mutations.ts`, `hooks/useLists.ts`,
  `components/{ListsPage,NewListForm,ListRow}.tsx`, `index.ts` ; `frontend/e2e/lists.spec.ts`
- Modifier : `frontend/src/app/{App,AppLayout,router}.tsx`, `frontend/vite.config.ts`, `frontend/package.json`,
  `frontend/biome.json`, `frontend/e2e/{offline,persistence}.spec.ts`
- Supprimer : `src/data/{db,schema,is-database-persistent}.ts`, `src/features/home/`, `e2e/home.spec.ts`
- Tester : `ListsPage.test.tsx`, `mutations.test.ts`

**Interfaces produites**

```ts
// queries.ts
export interface ListItem { id: string; name: string; pending: boolean }
export function getLists(): Promise<{ lists: ListItem[]; received: boolean }>; // non supprimées, par date de création
// mutations.ts
export function createList(name: string): Promise<void>;
export function renameList(id: string, name: string): Promise<void>;
export function deleteList(id: string): Promise<void>;
// hooks/useLists.ts
export type ListsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; lists: ListItem[]; received: boolean };
```

- [ ] **Étape 1 : écrire les tests, qui échouent.**

| État de l'écran | Ce qui s'affiche |
| --- | --- |
| Chargement | « Ouverture de tes listes… » |
| Aucune liste, premier pull pas encore fait | « Récupération de tes listes… », et le formulaire de création |
| Aucune liste, pull déjà fait | « Tu n'as pas encore de liste. » |
| Base impossible à ouvrir | « Tes listes ne s'ouvrent pas sur cet appareil. », bouton « Recharger » |
| Une liste non envoyée | son nom et « Pas encore envoyée » |
| Créer | liste ajoutée tout de suite, champ vidé, focus gardé dans le champ |
| Créer échoue | « La liste n'a pas été enregistrée. », le texte saisi reste |
| Nom vide, ou espaces seuls | bouton désactivé |
| Renommer | champ dans la ligne, « Enregistrer » et « Annuler » ; Échap annule |
| Supprimer | « Supprimer « Courses » ? C'est définitif. », « Annuler » (focus) et « Supprimer » |

Parcours Playwright : `lists.spec.ts` crée, renomme, supprime, puis recharge et relit, aux tailles téléphone
(390 × 844) et PC. `offline.spec.ts` crée une liste hors ligne, recharge hors ligne, la retrouve « Pas encore
envoyée », puis le réseau revient et le repère disparaît. `persistence.spec.ts` retrouve la liste après fermeture du
navigateur.

- [ ] **Étape 2 : vérifier l'échec.**
- [ ] **Étape 3 : écrire la feature.** La lecture passe par `useLiveQuery`, et une erreur devient l'état `error` au lieu
  de casser la page. Zones tactiles de 48 px, jetons de `styles.css` seulement. Le lien « Accueil » de l'en-tête
  devient « Mes listes ». Une liste n'est pas un lien dans ce lot.
- [ ] **Étape 4 : retirer PowerSync,** ses trois dépendances, ses règles Biome, et dans `vite.config.ts` les réglages
  `wasm`, `globIgnores`, `maximumFileSizeToCacheInBytes`, `optimizeDeps` et `worker`. **Attendu :**
  `git grep -il powersync -- frontend backend shared` ne rend rien.
- [ ] **Étape 5 : vérifier.** `npm run check` et `npm run e2e` passent. Comparer la taille de `frontend/dist` avant et
  après, et noter les deux dans le rapport.
- [ ] **Étape 6 : commiter.** `feat(lists): créer, renommer et supprimer ses listes`

### Task 8: montrer l'état de la synchro

**Fichiers**
- Créer : `frontend/src/features/sync-status/` : `describe-sync.ts`, `queries.ts`, `mutations.ts`,
  `hooks/useSyncStatus.ts`, `components/{SyncStatus,RefusedChanges}.tsx`, `index.ts` ; `frontend/e2e/sync.spec.ts`
- Modifier : `frontend/src/app/AppLayout.tsx`, `backend/test/create-session.ts`, `frontend/e2e/support/fixtures.ts`
- Tester : `describe-sync.test.ts`, `RefusedChanges.test.tsx`

**Interfaces produites :** `describeSync(link: SyncLink, pending: number): string`. La fixture devient
`signIn(context, user?)` : avec `user`, elle ouvre une seconde session du même compte, par la commande
`session <email>` de `create-session.ts`.

- [ ] **Étape 1 : écrire les tests, qui échouent.**

| `link` | 0 en attente | 2 en attente |
| --- | --- | --- |
| `idle` | « À jour » | « 2 modifications en attente » |
| `syncing` | « Synchronisation… » | « 2 modifications en attente » |
| `unreachable` | « Hors ligne » | « Hors ligne · 2 modifications en attente » |
| `failed` | « Synchronisation impossible pour l'instant » | la même phrase, puis « · 2 modifications en attente » |
| `signed-out` | « Reconnexion nécessaire » | « Reconnexion nécessaire · 2 modifications en attente » |
| `update-required` | « Mise à jour nécessaire » | « Mise à jour nécessaire · 2 modifications en attente » |

Au singulier : « 1 modification en attente ». `update-required` affiche aussi « Recharger ».

`RefusedChanges`, un message par refus jusqu'à « J'ai compris », qui l'efface de `refused` :

| Motif | Texte |
| --- | --- |
| `not-found` | « Courses » n'existe plus, ou tu n'y as plus accès. Ta modification n'a pas été gardée. |
| `invalid`, `already-exists` | Une modification de « Courses » n'a pas pu être enregistrée. |

Parcours `sync.spec.ts`, deux navigateurs du même compte, dans Chromium et WebKit :

- une liste créée dans l'un apparaît dans l'autre sans recharger, en moins de 5 s ;
- renommée hors ligne dans l'un, elle est à jour dans l'autre après le retour du réseau ;
- supprimée dans l'un, elle disparaît de l'autre ;
- un troisième navigateur, d'un autre compte, ne voit rien ;
- deux onglets du même navigateur montrent la même chose, et la fermeture du premier n'arrête pas la synchro ;
- se déconnecter dans un onglet déconnecte l'autre, et aucune base `frigolo-` ne reste (`indexedDB.databases()`) ;
- avec une modification bloquée (`route.abort`) et les cookies d'un autre compte, recharger affiche l'écran de
  changement de compte.

- [ ] **Étape 2 : vérifier l'échec.**
- [ ] **Étape 3 : écrire.** L'état est dans l'en-tête, avec `role="status"`, lu dans `device` et `outbox`.
- [ ] **Étape 4 : vérifier.** `npm run check`, `npm run db:test` et `npm run e2e` passent. Captures de l'écran aux deux
  tailles.
- [ ] **Étape 5 : commiter.** `feat(sync): montrer ce qui est envoyé ou en attente`

### Task 9: documentation

**Fichiers :** `CLAUDE.md`, `README.md`, `docs/architecture.md`, `docs/google-login.md`, `docs/adr/0005-…md`,
`.claude/rules/{database,tests}.md`, `.claude/agents/revue-synchro.md`

- [ ] **Étape 1 : mettre à jour.** État du projet et `shared/` dans `CLAUDE.md` ; dans l'architecture : trajet d'une
  écriture, messages, refus, comptes et base locale, arrêt du serveur ; règles de la base locale réécrites pour Dexie ;
  section « lot 2 » de `revue-synchro` devenue une règle ordinaire, avec les écarts de ce plan. Ajouter à « Avant la mise
  en ligne » : un seul serveur à la fois, et un hébergeur qui laisse passer les flux SSE.
- [ ] **Étape 2 : vérifier.** `git grep -il powersync` ne rend que les ADR, les conceptions et les plans.
- [ ] **Étape 3 : commiter.** `docs(repo): documenter la synchro`

---

## Fin du lot

- [ ] `npm run check`, `npm run db:test` et `npm run e2e` passent, en local et dans la CI.
- [ ] Relecture de la branche entière, agent `revue-synchro` compris.
- [ ] Une PR vers `main`, sur demande : `feat(lists): synchroniser ses listes entre ses appareils`.
- [ ] Essai du porteur du projet sur son iPhone, avec le tunnel de `docs/google-login.md` : créer une liste en mode
  avion, rouvrir l'app, remettre le réseau, la retrouver sur le PC. Le tunnel ne laisse pas passer les annonces : sur
  l'iPhone, un changement fait sur le PC arrive en rouvrant l'app, pas en direct.
