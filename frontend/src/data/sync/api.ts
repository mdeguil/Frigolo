/** Les deux demandes de la synchro. Un échec est une valeur : la file de l'appareil reste intacte. */
import {
  type PullRequest,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  pullResponseSchema,
  pushResponseSchema,
} from '@frigolo/shared';
import type { z } from 'zod';
import { startTimeout } from '../start-timeout';

export type SyncFailure =
  | 'unreachable' // pas de réponse du serveur de l'app
  | 'failed' // réponse du serveur, mais inutilisable
  | 'signed-out'
  | 'account-changed' // la session est celle d'un autre compte
  | 'update-required';

export type SyncResult<T> = { ok: true; data: T } | { ok: false; failure: SyncFailure };

const TIMEOUT = 10_000;

const failures = new Map<number, SyncFailure>([
  [401, 'signed-out'],
  [409, 'account-changed'],
  [426, 'update-required'],
  // Répondus par un intermédiaire quand le serveur est arrêté.
  [502, 'unreachable'],
  [503, 'unreachable'],
  [504, 'unreachable'],
]);

export function push(request: PushRequest): Promise<SyncResult<PushResponse>> {
  return send('/api/sync/push', request, pushResponseSchema);
}

export function pull(request: PullRequest): Promise<SyncResult<PullResponse>> {
  return send('/api/sync/pull', request, pullResponseSchema);
}

async function send<T>(
  route: string,
  request: PushRequest | PullRequest,
  schema: z.ZodType<T>,
): Promise<SyncResult<T>> {
  const { signal, withinTimeout, stop } = startTimeout(TIMEOUT);
  try {
    const response = await withinTimeout(
      fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal,
      }),
    );
    if (!response.ok) {
      return { ok: false, failure: failures.get(response.status) ?? 'failed' };
    }
    // Un Wi-Fi public peut répondre 200 avec une page HTML : la lire en JSON échoue.
    const { data } = schema.safeParse(await withinTimeout(response.json()));
    return data === undefined ? { ok: false, failure: 'failed' } : { ok: true, data };
  } catch {
    return { ok: false, failure: 'unreachable' };
  } finally {
    stop();
  }
}
