import { boolean, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { lists } from '../lists/index.ts';

export const items = pgTable(
  'items',
  {
    id: uuid('id').primaryKey(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    quantity: text('quantity').notNull(),
    inCart: boolean('in_cart').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    /** Version de la liste au dernier changement de cette ligne. */
    rowVersion: integer('row_version').notNull(),
  },
  (table) => [index('items_list_id_row_version_idx').on(table.listId, table.rowVersion)],
);
