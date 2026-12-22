import { PowerSyncDatabase } from '@powersync/web';
import { schema } from './schema';

export const db = new PowerSyncDatabase({
  schema,
  database: { dbFilename: 'frigolo.db', vfs: 'auto' },
});
