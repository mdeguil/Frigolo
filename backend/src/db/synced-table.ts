import type { PushEntry, RefusalReason } from '@frigolo/shared';
import type { Transaction } from './client.ts';

/** Ce qu'une feature déclare à la synchro pour chacune de ses tables. */
export interface SyncedTable<Row> {
  /** Listes existantes dont le compte est membre et que ces entrées touchent, à verrouiller ensemble. */
  listIds(tx: Transaction, userId: string, entries: PushEntry[]): Promise<string[]>;
  /** Applique une entrée. Rend le motif si elle est refusée. */
  apply(tx: Transaction, userId: string, entry: PushEntry): Promise<RefusalReason | undefined>;
  /** État actuel de la ligne, ou null si le compte n'y a pas accès. */
  read(tx: Transaction, userId: string, rowId: string): Promise<Row | null>;
}
