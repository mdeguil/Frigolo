/**
 * `navigator.locks` pour jsdom, qui ne l'a pas : verrous partagés ou exclusifs, accordés dans l'ordre des
 * demandes. Seulement la forme dont l'app se sert : `request(nom, options, action)`.
 */
interface Waiting {
  mode: LockMode;
  grant: () => void;
}

interface FakeLock {
  held: LockMode[];
  waiting: Waiting[];
}

const locks = new Map<string, FakeLock>();

function grantWaiting(lock: FakeLock): void {
  for (let next = lock.waiting[0]; next; next = lock.waiting[0]) {
    const isCompatible = next.mode === 'shared' && !lock.held.includes('exclusive');
    if (lock.held.length > 0 && !isCompatible) return;
    lock.waiting.shift();
    lock.held.push(next.mode);
    next.grant();
  }
}

function waitForGrant(lock: FakeLock, mode: LockMode, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      lock.waiting = lock.waiting.filter((other) => other !== waiting);
      grantWaiting(lock);
      reject(signal?.reason);
    };
    const waiting: Waiting = {
      mode,
      grant: () => {
        // Une fois le verrou accordé, `signal` n'a plus d'effet.
        signal?.removeEventListener('abort', abort);
        resolve();
      },
    };
    signal?.throwIfAborted();
    signal?.addEventListener('abort', abort);
    lock.waiting.push(waiting);
    grantWaiting(lock);
  });
}

async function request<T>(
  name: string,
  { mode = 'exclusive', signal }: LockOptions,
  action: () => T | Promise<T>,
): Promise<T> {
  const lock = locks.get(name) ?? { held: [], waiting: [] };
  locks.set(name, lock);
  await waitForGrant(lock, mode, signal);
  try {
    return await action();
  } finally {
    lock.held.splice(lock.held.indexOf(mode), 1);
    grantWaiting(lock);
  }
}

Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
