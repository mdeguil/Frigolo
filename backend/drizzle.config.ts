import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/features/*/schema.ts', './src/sync/schema.ts'],
  out: './migrations',
});
