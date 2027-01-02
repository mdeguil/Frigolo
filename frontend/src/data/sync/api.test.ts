import { type PullRequest, type PushRequest, SYNC_PROTOCOL } from '@frigolo/shared';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pull, push } from './api';

const accountId = '6f1c0c3e-5b0a-4a53-9d2e-2f6f0d1a7b11';
const rowId = '00000000-0000-4000-8000-000000000001';

const pushRequest: PushRequest = {
  protocol: SYNC_PROTOCOL,
  accountId,
  clientId: '00000000-0000-4000-8000-0000000000aa',
  entries: [{ seq: 1, table: 'lists', rowId, op: 'update', fields: { name: 'Marché' } }],
};
const pullRequest: PullRequest = { protocol: SYNC_PROTOCOL, accountId, lists: { [rowId]: 3 } };

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const html = (status: number) =>
  new Response('<h1>Portail Wi-Fi</h1>', { status, headers: { 'Content-Type': 'text/html' } });

test('envoie le message à la bonne route et rend la réponse', async () => {
  const sent = { lastSeq: 1, refused: [] };
  const received = { lists: [], removed: [rowId] };
  fetchMock.mockResolvedValueOnce(Response.json(sent));
  fetchMock.mockResolvedValueOnce(Response.json(received));

  expect(await push(pushRequest)).toEqual({ ok: true, data: sent });
  expect(await pull(pullRequest)).toEqual({ ok: true, data: received });

  const calls = fetchMock.mock.calls.map(([route, options]) => ({
    route,
    method: options?.method,
    type: new Headers(options?.headers).get('Content-Type'),
    body: JSON.parse(String(options?.body)),
  }));
  expect(calls).toEqual([
    { route: '/api/sync/push', method: 'POST', type: 'application/json', body: pushRequest },
    { route: '/api/sync/pull', method: 'POST', type: 'application/json', body: pullRequest },
  ]);
});

test.each([
  { answer: 'une page HTML', response: () => html(200), failure: 'unreachable' },
  { answer: 'un statut 502', response: () => html(502), failure: 'unreachable' },
  { answer: 'un statut 503', response: () => html(503), failure: 'unreachable' },
  { answer: 'un statut 504', response: () => html(504), failure: 'unreachable' },
  { answer: 'un statut 401', response: () => refusal(401), failure: 'signed-out' },
  { answer: 'un statut 409', response: () => refusal(409), failure: 'account-changed' },
  { answer: 'un statut 426', response: () => refusal(426), failure: 'update-required' },
  { answer: 'un statut 400', response: () => refusal(400), failure: 'failed' },
  { answer: 'un statut 403', response: () => refusal(403), failure: 'failed' },
  { answer: 'un statut 413', response: () => refusal(413), failure: 'failed' },
  { answer: 'un statut 500', response: () => html(500), failure: 'failed' },
  { answer: 'un JSON inattendu', response: () => Response.json({ ok: 1 }), failure: 'failed' },
])('le serveur répond $answer : $failure', async ({ response, failure }) => {
  fetchMock.mockImplementation(async () => response());

  expect(await push(pushRequest)).toEqual({ ok: false, failure });
  expect(await pull(pullRequest)).toEqual({ ok: false, failure });
});

function refusal(status: number) {
  return Response.json({ error: 'raison' }, { status });
}

test('réseau coupé : injoignable', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

  expect(await push(pushRequest)).toEqual({ ok: false, failure: 'unreachable' });
});

test.each([
  { silence: 'aucune réponse', answer: () => new Promise<Response>(() => {}) },
  {
    // Les en-têtes sont arrivés, pas la suite.
    silence: 'une réponse coupée en route',
    answer: async () => new Response(new ReadableStream()),
  },
])('$silence pendant 10 secondes : injoignable', async ({ answer }) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fetchMock.mockImplementation(answer);
  const onResult = vi.fn();
  const result = push(pushRequest).then(onResult);

  await vi.advanceTimersByTimeAsync(9_999);
  expect(onResult).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await result;

  expect(onResult).toHaveBeenCalledWith({ ok: false, failure: 'unreachable' });
  // La demande est vraiment abandonnée.
  expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
});
