import { column, Schema, Table } from '@powersync/web';

/** Table technique, propre à l'appareil : jamais synchronisée. */
const appMeta = new Table({ value: column.text }, { localOnly: true });

export const schema = new Schema({ app_meta: appMeta });
