import { afterEach, expect, test, vi } from 'vitest';
import { reloadApp } from './reload-app';

const reload = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  reload.mockReset();
});

function stubServiceWorker(getRegistration: () => Promise<unknown>) {
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration } });
}

function fakeWorker(state: ServiceWorkerState) {
  const worker = Object.assign(new EventTarget(), { state, postMessage: vi.fn() });
  const become = (next: ServiceWorkerState) => {
    worker.state = next;
    worker.dispatchEvent(new Event('statechange'));
  };
  return Object.assign(worker, { become });
}

const skipWaiting = { type: 'SKIP_WAITING' };

test('active la version qui attend, et recharge une fois qu’elle sert', async () => {
  const waiting = fakeWorker('installed');
  stubServiceWorker(async () => ({ waiting }));

  await reloadApp();

  expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith(skipWaiting);
  waiting.become('activating');
  expect(reload).not.toHaveBeenCalled();
  waiting.become('activated');
  expect(reload).toHaveBeenCalledOnce();
});

test('attend la version en cours d’installation avant de l’activer', async () => {
  const installing = fakeWorker('installing');
  stubServiceWorker(async () => ({ waiting: null, installing }));

  await reloadApp();

  expect(installing.postMessage).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
  installing.become('installed');
  expect(installing.postMessage).toHaveBeenCalledExactlyOnceWith(skipWaiting);
  expect(reload).not.toHaveBeenCalled();
  installing.become('activated');
  expect(reload).toHaveBeenCalledOnce();
});

test('recharge quand l’installation échoue', async () => {
  const installing = fakeWorker('installing');
  stubServiceWorker(async () => ({ waiting: null, installing }));

  await reloadApp();
  expect(reload).not.toHaveBeenCalled();
  installing.become('redundant');

  expect(installing.postMessage).not.toHaveBeenCalled();
  expect(reload).toHaveBeenCalledOnce();
});

test.each([
  ['sans version qui attend', async () => ({ waiting: null, installing: null })],
  ['sans service worker enregistré', async () => undefined],
  ['quand le navigateur refuse de le dire', () => Promise.reject(new Error('refus'))],
])('recharge simplement %s', async (_, getRegistration) => {
  stubServiceWorker(getRegistration);

  await reloadApp();

  expect(reload).toHaveBeenCalledOnce();
});
