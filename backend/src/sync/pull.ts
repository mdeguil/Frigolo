import type { PullRequest, PullResponse } from '@frigolo/shared';
import type { Database } from '../db/client.ts';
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

      return {
        // Une version plus haute que la nôtre (sauvegarde restaurée) est aussi à remplacer.
        lists: mine
          .filter(({ version, list }) => {
            const knownVersion = known[list.id];
            return knownVersion === undefined ? !list.deletedAt : knownVersion !== version;
          })
          .map(({ version, list }) => {
            const knownVersion = known[list.id] ?? 0;
            const complete = knownVersion === 0 || knownVersion > version;
            return { version, complete, list, items: [] };
          }),
        removed: Object.keys(known).filter((id) => !ids.has(id)),
      };
    },
    // La liste et sa version viennent d'une même vue de la base.
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
