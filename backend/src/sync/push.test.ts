import { randomUUID } from 'node:crypto';
import type { PushEntry } from '@frigolo/shared';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../test/global-setup.ts';
import { createSignedInUser, createTestAuth } from '../../test/signed-in-user.ts';
import { createDatabase } from '../db/client.ts';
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
    protocol: 1,
    accountId: user.id,
    clientId,
    entries,
  });
  if (result === 'account-changed') throw new Error('envoi refusé : autre compte');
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
      protocol: 1,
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
