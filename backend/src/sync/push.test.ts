import { randomUUID } from 'node:crypto';
import { type PushEntry, SYNC_PROTOCOL } from '@frigolo/shared';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../test/signed-in-user.ts';
import { backendPid, deferred, waitUntilBlocking } from '../../test/wait-until-blocked.ts';
import { createDatabase } from '../db/client.ts';
import { user } from '../features/auth/index.ts';
import { items } from '../features/items/index.ts';
import { lists, listsSync } from '../features/lists/index.ts';
import { applyPush } from './push.ts';
import { syncClients } from './schema.ts';

const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);
const createdAt = '2026-12-29T08:30:00.000Z';
const deletedAt = '2026-12-29T09:00:00.000Z';

let ana: { id: string };
let ben: { id: string };
let device: string;
let listId: string;

beforeEach(async () => {
  ({ user: ana } = await createSignedInUser(auth, 'Ana'));
  ({ user: ben } = await createSignedInUser(auth, 'Ben'));
  device = randomUUID();
  listId = randomUUID();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await database.close();
});

function create(seq: number, rowId: string, name: string): PushEntry {
  return { seq, table: 'lists', rowId, op: 'create', fields: { name, createdAt } };
}

function update(seq: number, rowId: string, fields: Record<string, unknown>): PushEntry {
  return { seq, table: 'lists', rowId, op: 'update', fields };
}

function rename(seq: number, rowId: string, name: string) {
  return update(seq, rowId, { name });
}

async function push(user: { id: string }, entries: PushEntry[], clientId = device) {
  const result = await applyPush(db, user.id, {
    protocol: SYNC_PROTOCOL,
    accountId: user.id,
    clientId,
    entries,
  });
  if (typeof result === 'string') throw new Error(`envoi refusé : ${result}`);
  return result;
}

async function readList(id: string) {
  const [row] = await db.select().from(lists).where(eq(lists.id, id));
  return row;
}

async function readClient(clientId: string) {
  const [row] = await db.select().from(syncClients).where(eq(syncClients.clientId, clientId));
  return row;
}

async function versionsOf(ids: string[]) {
  const rows = await db.select().from(lists).where(inArray(lists.id, ids));
  return ids.map((id) => rows.find((row) => row.id === id)?.version);
}

describe('envois répétés', () => {
  test('un envoi répété ne s’applique qu’une fois', async () => {
    await push(ana, [create(1, listId, 'Courses'), rename(2, listId, 'Marché')]);

    const again = await push(ana, [create(1, listId, 'Courses'), rename(2, listId, 'Marché')]);

    expect(again.response).toEqual({ lastSeq: 2, refused: [] });
    expect(again.changes).toEqual([]);
    expect(await readList(listId)).toMatchObject({ name: 'Marché', version: 2 });
  });

  test('le même envoi reçu plusieurs fois en même temps ne s’applique qu’une fois', async () => {
    // Appareil déjà connu : seul le verrou sur sa ligne fait alors attendre les autres envois.
    await push(ana, [create(1, listId, 'Courses')]);
    const entries = [rename(2, listId, 'Marché')];

    // Plusieurs envois : avec deux, le premier peut finir avant que la seconde connexion s'ouvre.
    const results = await Promise.all(Array.from({ length: 8 }, () => push(ana, entries)));

    expect(results.map((result) => result.response)).toEqual(
      Array(8).fill({ lastSeq: 2, refused: [] }),
    );
    expect(await readList(listId)).toMatchObject({ name: 'Marché', version: 2 });
  });

  test('un refus est redonné si la réponse s’est perdue', async () => {
    const unknownId = randomUUID();
    const first = await push(ana, [rename(1, unknownId, 'X')]);

    const again = await push(ana, [rename(1, unknownId, 'X')]);

    expect(again.response).toEqual(first.response);
    expect(again.response.refused).toMatchObject([{ seq: 1, reason: 'not-found', row: null }]);
  });

  test('un refus redonné reste avec les nouveaux, puis est oublié une fois reçu', async () => {
    const unknownId = randomUUID();
    await push(ana, [rename(1, unknownId, 'X')]);

    const again = await push(ana, [rename(1, unknownId, 'X'), rename(2, unknownId, 'Y')]);
    expect(again.response.refused).toMatchObject([{ seq: 1 }, { seq: 2 }]);

    const next = await push(ana, [create(3, listId, 'Courses')]);
    expect(next.response).toEqual({ lastSeq: 3, refused: [] });
    expect(await readClient(device)).toMatchObject({ lastSeq: 3, refusals: [] });
  });
});

// Le réseau peut livrer un ancien envoi après un plus récent.
test('un ancien envoi arrivé en retard n’efface pas les refus du dernier', async () => {
  const first = [create(1, listId, 'Courses')];
  const second = [rename(2, listId, '')];
  await push(ana, first);
  const refused = await push(ana, second);

  const late = await push(ana, first);
  const again = await push(ana, second);

  expect(late.response).toEqual({ lastSeq: 2, refused: [] });
  expect(again.response).toEqual(refused.response);
  expect(again.response.refused).toMatchObject([{ seq: 2, reason: 'invalid' }]);
});

describe('suppression du compte', () => {
  test('un envoi après la suppression ne fait rien', async () => {
    await db.delete(user).where(eq(user.id, ana.id));

    const result = await applyPush(db, ana.id, {
      protocol: SYNC_PROTOCOL,
      accountId: ana.id,
      clientId: device,
      entries: [create(1, listId, 'Courses')],
    });

    expect(result).toBe('signed-out');
    expect(await readClient(device)).toBeUndefined();
  });

  test('une suppression pendant un envoi attend sa fin, sans blocage croisé', async () => {
    await push(ana, [create(1, listId, 'Courses')]);
    // L'envoi s'arrête au milieu, ses verrous pris.
    const reached = deferred<void>();
    const resume = deferred<void>();
    const realApply = listsSync.apply;
    vi.spyOn(listsSync, 'apply').mockImplementationOnce(async (...args) => {
      reached.resolve();
      await resume.promise;
      return realApply(...args);
    });
    const pushing = push(ana, [create(2, randomUUID(), 'Marché')]);
    await reached.promise;

    const deleter = deferred<number>();
    const deleting = db.transaction(async (tx) => {
      deleter.resolve(await backendPid(tx));
      await tx.delete(user).where(eq(user.id, ana.id));
    });
    const pid = await deleter.promise;
    await vi.waitFor(async () => {
      const { rows } = await db.execute(
        sql`select 1 from pg_stat_activity where pid = ${pid} and wait_event_type = 'Lock'`,
      );
      expect(rows).toHaveLength(1);
    });
    resume.resolve();

    const results = await Promise.allSettled([pushing, deleting]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await readList(listId)).toBeUndefined();
  });
});

describe('refus', () => {
  beforeEach(async () => {
    await push(ana, [create(1, listId, 'Courses')], randomUUID());
  });

  test('un refus n’arrête pas le lot, et rend l’état final de la ligne', async () => {
    const { response } = await push(ana, [rename(1, listId, ''), rename(2, listId, 'Marché')]);

    expect(response).toMatchObject({ lastSeq: 2 });
    expect(response.refused).toEqual([
      {
        seq: 1,
        table: 'lists',
        rowId: listId,
        reason: 'invalid',
        row: { id: listId, name: 'Marché', createdAt, deletedAt: null },
      },
    ]);
  });

  test.each(['inconnue', 'constructor'])(
    'refuse seule une entrée de la table %s',
    async (table) => {
      const entry = { ...rename(1, listId, 'Pirate'), table };

      const { response } = await push(ana, [entry, rename(2, listId, 'Marché')]);

      expect(response.refused).toEqual([
        { seq: 1, table, rowId: listId, reason: 'invalid', row: null },
      ]);
      expect(await readList(listId)).toMatchObject({ name: 'Marché', version: 2 });
    },
  );

  test('ne montre ni ne change la liste d’Ana quand Ben l’envoie', async () => {
    const { response, changes } = await push(
      ben,
      [create(1, listId, 'Pirate'), rename(2, listId, 'Pirate')],
      randomUUID(),
    );

    expect(response.refused).toMatchObject([
      { seq: 1, reason: 'already-exists', row: null },
      { seq: 2, reason: 'not-found', row: null },
    ]);
    expect(changes).toEqual([]);
    expect(await readList(listId)).toMatchObject({ name: 'Courses', version: 1 });
  });

  test('refuse l’appareil d’un autre compte, sans rien changer', async () => {
    await push(ana, [rename(1, listId, 'Marché')]);
    const before = await readClient(device);

    const result = await applyPush(db, ben.id, {
      protocol: SYNC_PROTOCOL,
      accountId: ben.id,
      clientId: device,
      entries: [create(2, randomUUID(), 'Pirate')],
    });

    expect(result).toBe('account-changed');
    expect(await readClient(device)).toEqual(before);
    expect(await db.select().from(lists).where(eq(lists.ownerId, ben.id))).toEqual([]);
  });
});

describe('plusieurs appareils', () => {
  test('deux appareils changent le même nom : le dernier envoi reçu gagne', async () => {
    await push(ana, [create(1, listId, 'Courses')]);

    await push(ana, [rename(2, listId, 'Marché')]);
    await push(ana, [rename(1, listId, 'Épicerie')], randomUUID());

    expect(await readList(listId)).toMatchObject({ name: 'Épicerie', version: 3 });
  });

  test('des envois simultanés ne perdent rien', async () => {
    const first = randomUUID();
    const second = randomUUID();
    await push(ana, [create(1, first, 'Courses'), create(2, second, 'Marché')]);

    await Promise.all(
      Array.from({ length: 8 }, (_, index) => {
        const entries = [rename(1, first, `A${index}`), rename(2, second, `B${index}`)];
        // La moitié dans l'ordre inverse : sans verrous pris d'un coup, les envois se bloqueraient.
        if (index % 2) {
          entries.splice(0, 2, rename(1, second, `B${index}`), rename(2, first, `A${index}`));
        }
        return push(ana, entries, randomUUID());
      }),
    );

    expect(await versionsOf([first, second])).toEqual([9, 9]);
  });
});

test('une erreur imprévue à la 2e entrée ne garde rien du lot', async () => {
  // Lu avant le remplacement : la 1re entrée est vraiment appliquée.
  const realApply = listsSync.apply;
  const apply = vi
    .spyOn(listsSync, 'apply')
    .mockImplementationOnce(realApply)
    .mockRejectedValueOnce(new Error('panne'));

  await expect(
    push(ana, [create(1, listId, 'Courses'), rename(2, listId, 'Marché')]),
  ).rejects.toThrow('panne');

  expect(apply).toHaveBeenCalledTimes(2);
  expect(await readList(listId)).toBeUndefined();
  expect(await readClient(device)).toBeUndefined();
});

test('annonce une fois chaque liste changée, avec sa version finale et ses membres', async () => {
  const other = randomUUID();
  const gone = randomUUID();
  await push(ana, [create(1, gone, 'Ancienne'), update(2, gone, { deletedAt })]);

  const { changes } = await push(ana, [
    create(3, listId, 'Courses'),
    rename(4, listId, 'Marché'),
    create(5, other, 'Bricolage'),
    // Acceptée sans effet : la liste est supprimée.
    rename(6, gone, 'Trop tard'),
    rename(7, randomUUID(), 'Inconnue'),
  ]);

  expect(changes).toHaveLength(2);
  expect(changes).toEqual(
    expect.arrayContaining([
      { id: listId, version: 2, memberIds: [ana.id] },
      { id: other, version: 1, memberIds: [ana.id] },
    ]),
  );
});

function createItem(seq: number, rowId: string, list: string, name = 'Lait'): PushEntry {
  const fields = { listId: list, name, quantity: '', createdAt };
  return { seq, table: 'items', rowId, op: 'create', fields };
}

function updateItem(seq: number, rowId: string, fields: Record<string, unknown>): PushEntry {
  return { seq, table: 'items', rowId, op: 'update', fields };
}

async function storedItems(list: string) {
  return db.select().from(items).where(eq(items.listId, list)).orderBy(items.rowVersion);
}

describe('articles', () => {
  let itemId: string;

  beforeEach(() => {
    itemId = randomUUID();
  });

  test('une liste et ses articles créés dans le même envoi', async () => {
    const other = randomUUID();

    const { response, changes } = await push(ana, [
      create(1, listId, 'Courses'),
      createItem(2, itemId, listId),
      createItem(3, other, listId, 'Farine'),
      updateItem(4, itemId, { inCart: true }),
    ]);

    expect(response).toEqual({ lastSeq: 4, refused: [] });
    expect(changes).toEqual([{ id: listId, version: 4, memberIds: [ana.id] }]);
    expect(await storedItems(listId)).toMatchObject([
      { id: other, rowVersion: 3 },
      { id: itemId, inCart: true, rowVersion: 4 },
    ]);
  });

  test('des articles puis la suppression de leur liste, dans le même envoi', async () => {
    const { response, changes } = await push(ana, [
      create(1, listId, 'Courses'),
      createItem(2, itemId, listId),
      updateItem(3, itemId, { inCart: true }),
      update(4, listId, { deletedAt }),
    ]);

    expect(response).toEqual({ lastSeq: 4, refused: [] });
    expect(changes).toEqual([{ id: listId, version: 4, memberIds: [ana.id] }]);
    expect(await readList(listId)).toMatchObject({ deletedAt: new Date(deletedAt), version: 4 });
    expect(await storedItems(listId)).toMatchObject([
      { id: itemId, inCart: true, deletedAt: null, rowVersion: 3 },
    ]);
  });

  test('un article créé puis supprimé dans le même envoi', async () => {
    await push(ana, [create(1, listId, 'Courses')]);

    const { response, changes } = await push(ana, [
      createItem(2, itemId, listId),
      updateItem(3, itemId, { deletedAt }),
    ]);

    expect(response).toEqual({ lastSeq: 3, refused: [] });
    expect(changes).toEqual([{ id: listId, version: 3, memberIds: [ana.id] }]);
    expect(await storedItems(listId)).toMatchObject([
      { id: itemId, deletedAt: new Date(deletedAt), rowVersion: 3 },
    ]);
  });

  test('l’annonce d’un article changé porte la version de sa liste', async () => {
    await push(ana, [create(1, listId, 'Courses'), createItem(2, itemId, listId)]);

    const { changes } = await push(ana, [updateItem(3, itemId, { inCart: true })]);

    expect(changes).toEqual([{ id: listId, version: 3, memberIds: [ana.id] }]);
  });

  test('un envoi répété ne s’applique qu’une fois', async () => {
    const entries = [
      create(1, listId, 'Courses'),
      createItem(2, itemId, listId),
      updateItem(3, itemId, { inCart: true }),
    ];
    await push(ana, entries);
    await push(ana, [updateItem(4, itemId, { inCart: false })], randomUUID());

    const again = await push(ana, entries);

    expect(again.response).toEqual({ lastSeq: 3, refused: [] });
    expect(again.changes).toEqual([]);
    expect(await storedItems(listId)).toMatchObject([{ inCart: false, rowVersion: 4 }]);
    expect(await versionsOf([listId])).toEqual([4]);
  });

  test('le même ajout reçu plusieurs fois en même temps ne crée qu’un article', async () => {
    await push(ana, [create(1, listId, 'Courses')]);
    const entries = [createItem(2, itemId, listId)];

    const results = await Promise.all(Array.from({ length: 8 }, () => push(ana, entries)));

    expect(results.map((result) => result.response)).toEqual(
      Array(8).fill({ lastSeq: 2, refused: [] }),
    );
    expect(await storedItems(listId)).toHaveLength(1);
    expect(await versionsOf([listId])).toEqual([2]);
  });

  test('un même identifiant ajouté par plusieurs appareils à la fois : un seul passe', async () => {
    await push(ana, [create(1, listId, 'Courses')]);

    const results = await Promise.all(
      Array.from({ length: 8 }, () => push(ana, [createItem(1, itemId, listId)], randomUUID())),
    );

    const refused = results.flatMap((result) => result.response.refused);
    expect(refused).toHaveLength(7);
    expect(refused.every((refusal) => refusal.reason === 'already-exists')).toBe(true);
    expect(await versionsOf([listId])).toEqual([2]);
  });

  test('des envois simultanés sur plusieurs articles ne perdent rien et numérotent sans trou', async () => {
    const other = randomUUID();
    const ids = Array.from({ length: 8 }, () => randomUUID());
    await push(ana, [create(1, listId, 'Courses'), create(2, other, 'Marché')]);

    await Promise.all(
      ids.map((id, index) => {
        const inOther = randomUUID();
        const entries = [createItem(1, id, listId), createItem(2, inOther, other)];
        // La moitié dans l'ordre inverse : sans verrous pris d'un coup, les envois se bloqueraient.
        if (index % 2) {
          entries.splice(0, 2, createItem(1, inOther, other), createItem(2, id, listId));
        }
        return push(ana, entries, randomUUID());
      }),
    );
    await Promise.all(
      ids.map((id) => push(ana, [updateItem(1, id, { inCart: true })], randomUUID())),
    );

    const stored = await storedItems(listId);
    expect(stored.map((item) => item.id).sort()).toEqual([...ids].sort());
    expect(stored.every((item) => item.inCart)).toBe(true);
    expect(stored.map((item) => item.rowVersion)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(await versionsOf([listId, other])).toEqual([17, 9]);
  });

  test('deux champs du même article changés en même temps sont gardés tous les deux', async () => {
    const ids = Array.from({ length: 8 }, () => randomUUID());
    await push(ana, [
      create(1, listId, 'Courses'),
      ...ids.map((id, index) => createItem(index + 2, id, listId)),
    ]);

    await Promise.all(
      ids.flatMap((id) => [
        push(ana, [updateItem(1, id, { quantity: '3' })], randomUUID()),
        push(ana, [updateItem(1, id, { inCart: true })], randomUUID()),
      ]),
    );

    const stored = await storedItems(listId);
    expect(stored.map(({ quantity, inCart }) => ({ quantity, inCart }))).toEqual(
      Array(8).fill({ quantity: '3', inCart: true }),
    );
    expect(await versionsOf([listId])).toEqual([25]);
  });

  test('un ajout pendant la suppression de la liste attend, puis est refusé', async () => {
    await push(ana, [create(1, listId, 'Courses')]);
    const locked = deferred<number>();
    const resume = deferred();
    const deleting = db.transaction(async (tx) => {
      await listsSync.apply(tx, ana.id, update(2, listId, { deletedAt }));
      locked.resolve(await backendPid(tx));
      await resume.promise;
    });
    const pid = await locked.promise;

    const pushing = push(ana, [createItem(1, itemId, listId)], randomUUID());
    await waitUntilBlocking(db, pid);
    resume.resolve();
    await deleting;

    const { response, changes } = await pushing;
    expect(response.refused).toEqual([
      { seq: 1, table: 'items', rowId: itemId, reason: 'list-deleted', row: null },
    ]);
    expect(changes).toEqual([]);
    expect(await storedItems(listId)).toEqual([]);
  });

  test('un article refusé n’arrête pas le lot, et le refus est redonné', async () => {
    await push(ana, [create(1, listId, 'Courses'), createItem(2, itemId, listId)]);
    const next = randomUUID();
    const entries = [updateItem(3, itemId, { name: '' }), createItem(4, next, listId, 'Farine')];

    const first = await push(ana, entries);
    const again = await push(ana, entries);

    expect(first.response.refused).toEqual([
      {
        seq: 3,
        table: 'items',
        rowId: itemId,
        reason: 'invalid',
        row: {
          id: itemId,
          listId,
          name: 'Lait',
          quantity: '',
          inCart: false,
          createdAt,
          deletedAt: null,
        },
      },
    ]);
    expect(again.response).toEqual(first.response);
    expect(await storedItems(listId)).toHaveLength(2);
    expect(await versionsOf([listId])).toEqual([3]);
  });

  test('ne montre ni ne change les articles d’Ana quand Ben les envoie', async () => {
    await push(ana, [create(1, listId, 'Courses'), createItem(2, itemId, listId)]);
    const before = await storedItems(listId);

    const { response, changes } = await push(
      ben,
      [
        updateItem(1, itemId, { name: 'Pirate' }),
        createItem(2, randomUUID(), listId, 'Pirate'),
        updateItem(3, itemId, { name: '' }),
      ],
      randomUUID(),
    );

    expect(response.refused).toMatchObject([
      { seq: 1, reason: 'not-found', row: null },
      { seq: 2, reason: 'not-found', row: null },
      { seq: 3, reason: 'invalid', row: null },
    ]);
    expect(changes).toEqual([]);
    expect(await storedItems(listId)).toEqual(before);
    expect(await versionsOf([listId])).toEqual([2]);
  });
});
