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

function waitingWorker() {
  return Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() });
}

test('active la version qui attend, et recharge une fois qu’elle sert', async () => {
  const waiting = waitingWorker();
  stubServiceWorker(async () => ({ waiting }));

  await reloadApp();

  expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' });
  expect(reload).not.toHaveBeenCalled();

  waiting.state = 'activating';
  waiting.dispatchEvent(new Event('statechange'));
  expect(reload).not.toHaveBeenCalled();
  waiting.state = 'activated';
  waiting.dispatchEvent(new Event('statechange'));
  expect(reload).toHaveBeenCalledOnce();
});

test.each([
  ['sans version qui attend', async () => ({ waiting: null })],
  ['sans service worker enregistré', async () => undefined],
  ['quand le navigateur refuse de le dire', () => Promise.reject(new Error('refus'))],
])('recharge simplement %s', async (_, getRegistration) => {
  stubServiceWorker(getRegistration);

  await reloadApp();

  expect(reload).toHaveBeenCalledOnce();
});
