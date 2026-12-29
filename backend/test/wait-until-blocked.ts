import { sql } from 'drizzle-orm';
import { vi } from 'vitest';
import type { Database, Transaction } from '../src/db/client.ts';

/** Le numéro du processus PostgreSQL qui sert cette transaction. */
export async function backendPid(tx: Transaction): Promise<number> {
  const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
  return Number(rows[0]?.pid);
}

/** Attend qu'une requête soit arrêtée par un verrou que `pid` tient ou attend. */
export async function waitUntilBlocking(db: Database, pid: number): Promise<void> {
  await vi.waitFor(async () => {
    const { rows } = await db.execute(
      sql`select 1 from pg_stat_activity where ${pid} = any(pg_blocking_pids(pid))`,
    );
    if (rows.length === 0) throw new Error('Aucune requête bloquée');
  });
}

/** Une promesse résolue de l'extérieur (`Promise.withResolvers` demande ES2024). */
export function deferred<T = void>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
