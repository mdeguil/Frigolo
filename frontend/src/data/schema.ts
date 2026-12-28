import { column, Schema, Table } from '@powersync/web';

/** Table technique, propre à l'appareil : jamais synchronisée. */
const appMeta = new Table({ value: column.text }, { localOnly: true });

export const schema = new Schema({ app_meta: appMeta });

/** Type des lignes de chaque table, déduit du schéma. Ne pas réécrire ces types à la main. */
export type Database = (typeof schema)['types'];
