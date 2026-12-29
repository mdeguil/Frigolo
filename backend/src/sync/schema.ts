import type { PushResponse } from '@frigolo/shared';
import { bigint, index, jsonb, pgTable, uuid } from 'drizzle-orm/pg-core';
import { user } from '../features/auth/index.ts';

/** Un refus retenu. L'état de la ligne n'est pas gardé : il est relu au moment de répondre. */
type StoredRefusal = Omit<PushResponse['refused'][number], 'row'>;

/** Où en est chaque appareil, pour n'appliquer qu'une fois ce qu'il renvoie. */
export const syncClients = pgTable(
  'sync_clients',
  {
    clientId: uuid('client_id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
    /** Les refus du dernier envoi, redonnés si la réponse s'est perdue. */
    refusals: jsonb('refusals').$type<StoredRefusal[]>().notNull().default([]),
  },
  (table) => [index('sync_clients_user_id_idx').on(table.userId)],
);
