import type { LocalDatabase, OutboxEntry } from './local-database';

/**
 * Les lignes d'une table qui ont une modification à envoyer. À lire dans la même transaction que ces
 * lignes : sinon, un envoi fini entre les deux montrerait un mauvais repère.
 */
export async function getPendingRows(
  db: LocalDatabase,
  table: OutboxEntry['table'],
): Promise<Set<string>> {
  const changes = await db.outbox.toArray();
  return new Set(changes.filter((change) => change.table === table).map(({ rowId }) => rowId));
}
