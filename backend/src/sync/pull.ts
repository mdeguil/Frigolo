import type { PullRequest, PullResponse } from '@frigolo/shared';
import type { Database } from '../db/client.ts';
import { readItems } from '../features/items/index.ts';
import { readMemberLists } from '../features/lists/index.ts';

/** Ce qui manque à l'appareil, d'après la dernière version qu'il connaît de chaque liste. */
export function readPull(
  db: Database,
  userId: string,
  { lists: known }: PullRequest,
): Promise<PullResponse> {
  return db.transaction(
    async (tx) => {
      const mine = await readMemberLists(tx, userId);
      const ids = new Set(mine.map(({ list }) => list.id));

      // Une version plus haute que la nôtre (sauvegarde restaurée) est aussi à remplacer.
      const changed = mine
        .filter(({ version, list }) => {
          const knownVersion = known[list.id];
          return knownVersion === undefined ? !list.deletedAt : knownVersion !== version;
        })
        .map(({ version, list }) => {
          const knownVersion = known[list.id] ?? 0;
          // `null` : la liste est à rendre entière.
          const since = knownVersion === 0 || knownVersion > version ? null : knownVersion;
          return { version, since, list };
        });
      const items = await readItems(
        tx,
        changed
          .filter(({ list }) => !list.deletedAt)
          .map(({ list, since }) => ({ listId: list.id, since })),
      );

      return {
        lists: changed.map(({ version, since, list }) => ({
          version,
          complete: since === null,
          list,
          items: items.get(list.id) ?? [],
        })),
        removed: Object.keys(known).filter((id) => !ids.has(id)),
      };
    },
    // La liste, sa version et ses articles viennent d'une même vue de la base.
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
