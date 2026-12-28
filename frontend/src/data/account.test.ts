import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const KEY = 'frigolo.account';
const ana = {
  id: '6f1c0c3e-5b0a-4a53-9d2e-2f6f0d1a7b11',
  name: 'Ana',
  email: 'ana@example.com',
};

// Seul fetch est remplacé : le client Better Auth est le vrai.
const fetchMock = vi.fn<typeof fetch>();

type Answer = () => Promise<Response>;

const json =
  (body: unknown, status = 200): Answer =>
  async () =>
    Response.json(body, { status });
const anaSession = json({ session: { id: 'session-1' }, user: { ...ana, emailVerified: true } });
const noSession = json(null);
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const badGateway = json({ message: 'Bad Gateway' }, 502);
const htmlPage: Answer = async () =>
  new Response('<h1>Portail Wi-Fi</h1>', { headers: { 'Content-Type': 'text/html' } });

/** Recharge le module, comme à l'ouverture de l'app. */
const openApp = () => import('./account');

const remember = () => localStorage.setItem(KEY, JSON.stringify(ana));

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  window.location.hash = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("ouvre l'app sans attendre le réseau quand le compte est connu", async () => {
  remember();
  fetchMock.mockReturnValue(new Promise(() => {}));
  const { getAccountState, refreshAccount } = await openApp();

  void refreshAccount();

  expect(getAccountState()).toEqual({ status: 'signed-in', account: ana, session: 'unknown' });
});

test('attend le serveur quand aucun compte est connu', async () => {
  const { getAccountState } = await openApp();

  expect(getAccountState()).toEqual({ status: 'checking' });
});

const signedOut = { status: 'signed-out' };
const signedIn = (session: string) => ({ status: 'signed-in', account: ana, session });

test.each([
  { known: false, server: "la session d'Ana", answer: anaSession, state: signedIn('active') },
  { known: false, server: 'aucune session', answer: noSession, state: signedOut },
  { known: false, server: 'rien, réseau coupé', answer: offline, state: signedOut },
  { known: false, server: 'un statut 502', answer: badGateway, state: signedOut },
  { known: true, server: "la session d'Ana", answer: anaSession, state: signedIn('active') },
  { known: true, server: 'aucune session', answer: noSession, state: signedIn('expired') },
  { known: true, server: 'rien, réseau coupé', answer: offline, state: signedIn('unknown') },
  { known: true, server: 'un statut 502', answer: badGateway, state: signedIn('unknown') },
  { known: true, server: 'une page HTML', answer: htmlPage, state: signedIn('unknown') },
])('compte connu : $known, le serveur répond $server', async ({ answer, known, state }) => {
  if (known) remember();
  fetchMock.mockImplementation(answer);
  const { getAccountState, refreshAccount } = await openApp();

  await refreshAccount();

  expect(getAccountState()).toEqual(state);
  const stored = localStorage.getItem(KEY);
  expect(stored && JSON.parse(stored)).toEqual(state.status === 'signed-in' ? ana : null);
});

test.each(['{"id":', '{"id":1}'])('oublie un compte illisible : %s', async (stored) => {
  localStorage.setItem(KEY, stored);
  fetchMock.mockImplementation(noSession);
  const { getAccountState, refreshAccount } = await openApp();

  await refreshAccount();

  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test("prévient les abonnés seulement quand l'état change", async () => {
  remember();
  fetchMock.mockImplementation(anaSession);
  const { getAccountState, refreshAccount, subscribeToAccount } = await openApp();
  const listener = vi.fn();
  const unsubscribe = subscribeToAccount(listener);

  await refreshAccount();
  const active = getAccountState();
  await refreshAccount();

  expect(listener).toHaveBeenCalledOnce();
  expect(getAccountState()).toBe(active);

  unsubscribe();
  fetchMock.mockImplementation(noSession);
  await refreshAccount();

  expect(listener).toHaveBeenCalledOnce();
});

test('se déconnecter oublie le compte', async () => {
  remember();
  fetchMock.mockImplementation(json({ success: true }));
  const { getAccountState, signOut } = await openApp();

  expect(await signOut()).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each([
  { server: 'rien, réseau coupé', answer: offline },
  { server: 'un statut 502', answer: badGateway },
  { server: 'une page HTML', answer: htmlPage },
])('sans réponse lisible ($server), rien ne change', async ({ answer }) => {
  remember();
  fetchMock.mockImplementation(answer);
  const { deleteAccount, getAccountState, signInWithGoogle, signOut } = await openApp();

  expect(await signOut()).toBe('unreachable');
  expect(await deleteAccount()).toBe('unreachable');
  expect(await signInWithGoogle('/')).toBe('unreachable');
  expect(getAccountState()).toEqual(signedIn('unknown'));
  expect(localStorage.getItem(KEY)).not.toBeNull();
  expect(window.location.hash).toBe('');
});

test('supprimer le compte oublie le compte', async () => {
  remember();
  fetchMock.mockImplementation(json({ success: true, message: 'User deleted' }));
  const { deleteAccount, getAccountState } = await openApp();

  expect(await deleteAccount()).toBe('deleted');
  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each([
  { cause: 'une connexion trop ancienne', answer: json({ code: 'SESSION_EXPIRED' }, 400) },
  { cause: 'une session expirée', answer: json({ code: 'UNAUTHORIZED' }, 401) },
])('supprimer le compte demande de se reconnecter après $cause', async ({ answer }) => {
  remember();
  fetchMock.mockImplementation(answer);
  const { deleteAccount, getAccountState } = await openApp();

  expect(await deleteAccount()).toBe('recent-sign-in-required');
  expect(getAccountState().status).toBe('signed-in');
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

test.each(['signOut', 'deleteAccount'] as const)(
  'une session reçue après %s ne ramène pas le compte',
  async (leave) => {
    remember();
    let answerSession = (_response: Response) => {};
    fetchMock
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerSession = resolve;
        }),
      )
      .mockImplementation(json({ success: true }));
    const account = await openApp();
    const refresh = account.refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    await account[leave]();
    answerSession(await anaSession());
    await refresh;

    expect(account.getAccountState()).toEqual(signedOut);
    expect(localStorage.getItem(KEY)).toBeNull();
  },
);

test("se connecter avec Google suit l'adresse donnée par le serveur", async () => {
  // Une ancre : jsdom sait y aller, contrairement à une autre page.
  const url = new URL('#google', window.location.href).href;
  fetchMock.mockImplementation(json({ url, redirect: true }));
  const { signInWithGoogle } = await openApp();

  expect(await signInWithGoogle('/listes')).toBe('redirecting');

  expect(window.location.href).toBe(url);
  expect(fetchMock).toHaveBeenCalledOnce();
  const [address, request] = fetchMock.mock.calls[0] ?? [];
  expect(String(address)).toBe(`${window.location.origin}/api/auth/sign-in/social`);
  expect(request?.method).toBe('POST');
  expect(JSON.parse(String(request?.body))).toEqual({
    provider: 'google',
    callbackURL: '/listes',
    errorCallbackURL: '/login',
  });
});

test('marche le temps de la visite quand le stockage est bloqué', async () => {
  const blocked = () => {
    throw new DOMException('Stockage bloqué', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
  fetchMock.mockImplementation(anaSession);
  const { getAccountState, refreshAccount, signOut } = await openApp();

  await refreshAccount();
  expect(getAccountState()).toEqual(signedIn('active'));

  fetchMock.mockImplementation(json({ success: true }));
  expect(await signOut()).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
});
