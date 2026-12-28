import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const KEY = 'frigolo.account';
const ana = {
  id: '6f1c0c3e-5b0a-4a53-9d2e-2f6f0d1a7b11',
  name: 'Ana',
  email: 'ana@example.com',
};
const ben = {
  id: 'b1f0a7de-3c55-4c0e-8a39-6f1f7a0c9e24',
  name: 'Ben',
  email: 'ben@example.com',
};

// Seul fetch est remplacé : le client Better Auth est le vrai.
const fetchMock = vi.fn<typeof fetch>();

type Answer = () => Promise<Response>;

const json =
  (body: unknown, status = 200): Answer =>
  async () =>
    Response.json(body, { status });
const sessionOf = (user: typeof ana) =>
  json({ session: { id: 'session-1' }, user: { ...user, emailVerified: true } });
const anaSession = sessionOf(ana);
const benSession = sessionOf(ben);
const noSession = json(null);
const success = json({ success: true });
const offline: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const badGateway = json({ message: 'Bad Gateway' }, 502);
const htmlPage: Answer = async () =>
  new Response('<h1>Portail Wi-Fi</h1>', { headers: { 'Content-Type': 'text/html' } });

const unreadable = [
  { server: 'rien, réseau coupé', answer: offline },
  { server: 'un statut 502', answer: badGateway },
  { server: 'une page HTML', answer: htmlPage },
];

/** `sessions` : les réponses de get-session, la dernière se répète. `action` : les autres routes. */
function answerWith({ sessions, action }: { sessions: Answer[]; action?: Answer }) {
  const remaining = [...sessions];
  const nextSession = () => (remaining.length > 1 ? remaining.shift() : remaining[0]);
  fetchMock.mockImplementation((address) => {
    const answer = String(address).endsWith('/get-session') ? nextSession() : action;
    return answer?.() ?? Promise.reject(new Error(`Demande inattendue : ${address}`));
  });
}

/** Une réponse qui n'arrive qu'à l'appel de `arrive`. */
function delayed(answer: Answer) {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { answer: () => arrived.then(answer), arrive };
}

const sentTo = (route: string) =>
  fetchMock.mock.calls.filter(([address]) => String(address).endsWith(route)).length;

/** Recharge le module, comme à l'ouverture de l'app. */
const openApp = () => import('./account');

const remember = () => localStorage.setItem(KEY, JSON.stringify(ana));

/** Un autre onglet change le stockage : ici, la valeur a déjà changé quand l'événement arrive. */
function changeInOtherTab(value: string | null, key: string | null = KEY) {
  if (value === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, value);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
}

const addListener = vi.spyOn(window, 'addEventListener');

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  window.location.hash = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  // Chaque ouverture du module ajoute son écoute : sans ce retrait, les anciennes répondraient aussi.
  for (const [type, listener] of addListener.mock.calls) window.removeEventListener(type, listener);
  addListener.mockClear();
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
const signedIn = (session: string, account = ana) => ({ status: 'signed-in', account, session });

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
  fetchMock.mockImplementation(success);
  const { getAccountState, signOut } = await openApp();

  expect(await signOut()).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each(unreadable)('sans réponse lisible ($server), rien ne change', async ({ answer }) => {
  remember();
  fetchMock.mockImplementation(answer);
  const { deleteAccount, getAccountState, signInWithGoogle, signOut } = await openApp();

  expect(await signOut()).toBe('unreachable');
  expect(await deleteAccount(ana.id)).toBe('unreachable');
  expect(await signInWithGoogle('/')).toBe('unreachable');
  expect(sentTo('/delete-user')).toBe(0);
  expect(getAccountState()).toEqual(signedIn('unknown'));
  expect(localStorage.getItem(KEY)).not.toBeNull();
  expect(window.location.hash).toBe('');
});

test("n'attend pas plus de 10 secondes un serveur qui ne répond jamais", async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(
    (_address, request) =>
      new Promise((_resolve, reject) => {
        const signal = request?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  const { getAccountState, refreshAccount, signOut } = await openApp();

  void refreshAccount();
  await vi.advanceTimersByTimeAsync(9_999);
  expect(getAccountState()).toEqual({ status: 'checking' });
  await vi.advanceTimersByTimeAsync(1);
  expect(getAccountState()).toEqual(signedOut);

  const leaving = signOut();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await leaving).toBe('unreachable');
});

test('supprimer le compte oublie le compte', async () => {
  remember();
  answerWith({ sessions: [anaSession], action: success });
  const { deleteAccount, getAccountState } = await openApp();

  expect(await deleteAccount(ana.id)).toBe('deleted');
  expect(sentTo('/delete-user')).toBe(1);
  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test('ne supprime rien sans session', async () => {
  remember();
  answerWith({ sessions: [noSession], action: success });
  const { deleteAccount, getAccountState } = await openApp();

  expect(await deleteAccount(ana.id)).toBe('recent-sign-in-required');
  expect(sentTo('/delete-user')).toBe(0);
  expect(getAccountState()).toEqual(signedIn('expired'));
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

test("ne supprime pas le compte d'une autre personne", async () => {
  remember();
  // Ana est affichée, mais Ben s'est connecté depuis dans un autre onglet.
  const oldSession = delayed(anaSession);
  answerWith({ sessions: [oldSession.answer, benSession], action: success });
  const { deleteAccount, getAccountState, refreshAccount } = await openApp();
  const refresh = refreshAccount();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

  expect(await deleteAccount(ana.id)).toBe('account-changed');

  expect(sentTo('/delete-user')).toBe(0);
  expect(getAccountState()).toEqual(signedIn('active', ben));
  // Une réponse demandée avant le changement ne ramène pas Ana.
  oldSession.arrive();
  await refresh;
  expect(getAccountState()).toEqual(signedIn('active', ben));
  expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
});

test.each([
  { cause: 'une connexion trop ancienne', answer: json({ code: 'SESSION_EXPIRED' }, 400) },
  { cause: 'une session expirée', answer: json({ code: 'UNAUTHORIZED' }, 401) },
])('supprimer le compte demande de se reconnecter après $cause', async ({ answer }) => {
  remember();
  answerWith({ sessions: [anaSession], action: answer });
  const { deleteAccount, getAccountState } = await openApp();

  expect(await deleteAccount(ana.id)).toBe('recent-sign-in-required');
  expect(getAccountState().status).toBe('signed-in');
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

describe.each(unreadable)('réponse à la suppression perdue ($server)', ({ answer }) => {
  test.each([
    { next: 'aucune session', session: noSession, result: 'deleted', state: signedOut },
    {
      next: "la session d'Ana",
      session: anaSession,
      result: 'unreachable',
      state: signedIn('active'),
    },
    { next: 'rien', session: offline, result: 'unconfirmed', state: signedIn('active') },
    {
      next: 'la session de Ben',
      session: benSession,
      result: 'account-changed',
      state: signedIn('active', ben),
    },
  ])('puis $next : $result', async ({ session, result, state }) => {
    remember();
    answerWith({ sessions: [anaSession, session], action: answer });
    const { deleteAccount, getAccountState } = await openApp();

    expect(await deleteAccount(ana.id)).toBe(result);

    expect(sentTo('/get-session')).toBe(2);
    expect(sentTo('/delete-user')).toBe(1);
    expect(getAccountState()).toEqual(state);
    const stored = localStorage.getItem(KEY);
    expect(stored && JSON.parse(stored)).toEqual('account' in state ? state.account : null);
  });
});

test.each(['signOut', 'deleteAccount'] as const)(
  'une session reçue après %s ne ramène pas le compte',
  async (leave) => {
    remember();
    const oldSession = delayed(anaSession);
    answerWith({ sessions: [oldSession.answer, anaSession], action: success });
    const account = await openApp();
    const refresh = account.refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    await account[leave](ana.id);
    oldSession.arrive();
    await refresh;

    expect(account.getAccountState()).toEqual(signedOut);
    expect(localStorage.getItem(KEY)).toBeNull();
  },
);

describe('un autre onglet', () => {
  test.each([
    { change: 'retire le compte', value: null, key: KEY },
    { change: 'vide le stockage', value: null, key: null },
    { change: 'écrit une valeur illisible', value: '{"id":', key: KEY },
  ])('$change : cet onglet se déconnecte sans rien réécrire', async ({ value, key }) => {
    remember();
    const oldSession = delayed(anaSession);
    answerWith({ sessions: [oldSession.answer] });
    const { getAccountState, refreshAccount } = await openApp();
    const refresh = refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    changeInOtherTab(value, key);

    expect(getAccountState()).toEqual(signedOut);
    oldSession.arrive();
    await refresh;
    expect(getAccountState()).toEqual(signedOut);
    expect(localStorage.getItem(KEY)).toBe(value);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test('change de compte : cet onglet le suit, puis interroge le serveur', async () => {
    remember();
    const oldSession = delayed(anaSession);
    const newSession = delayed(benSession);
    answerWith({ sessions: [oldSession.answer, newSession.answer] });
    const { getAccountState, refreshAccount } = await openApp();
    const refresh = refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    changeInOtherTab(JSON.stringify(ben));

    expect(getAccountState()).toEqual(signedIn('unknown', ben));
    oldSession.arrive();
    await refresh;
    expect(getAccountState()).toEqual(signedIn('unknown', ben));
    newSession.arrive();
    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active', ben)));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
  });

  test('se connecte : cet onglet le suit', async () => {
    answerWith({ sessions: [noSession, anaSession] });
    const { getAccountState, refreshAccount } = await openApp();
    await refreshAccount();

    changeInOtherTab(JSON.stringify(ana));

    expect(getAccountState()).toEqual(signedIn('unknown'));
    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active')));
  });

  test.each([
    { change: 'réécrit le même compte', value: ana, key: KEY },
    { change: 'change une autre clé', value: ben, key: 'autre' },
  ])("$change : rien ne change, même l'objet rendu", async ({ value, key }) => {
    remember();
    const { getAccountState } = await openApp();
    const before = getAccountState();

    changeInOtherTab(JSON.stringify(value), key);

    expect(getAccountState()).toBe(before);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('change de compte pendant la confirmation : rien ne part', async () => {
    remember();
    answerWith({ sessions: [benSession], action: success });
    const { deleteAccount, getAccountState } = await openApp();

    changeInOtherTab(JSON.stringify(ben));

    expect(await deleteAccount(ana.id)).toBe('account-changed');
    expect(sentTo('/delete-user')).toBe(0);
    expect(getAccountState()).toEqual(signedIn('active', ben));
  });

  test.each([
    { change: 'passe à Ben', values: [ben], session: benSession, account: ben },
    {
      change: 'déconnecte puis reconnecte Ana',
      values: [null, ana],
      session: anaSession,
      account: ana,
    },
  ])('$change pendant la vérification : rien ne part', async ({ values, session, account }) => {
    remember();
    const oldSession = delayed(anaSession);
    answerWith({ sessions: [oldSession.answer, session], action: success });
    const { deleteAccount, getAccountState } = await openApp();
    const deletion = deleteAccount(ana.id);
    await vi.waitFor(() => expect(sentTo('/get-session')).toBe(1));

    for (const value of values) changeInOtherTab(value && JSON.stringify(value));
    oldSession.arrive();

    expect(await deletion).toBe('account-changed');
    expect(sentTo('/delete-user')).toBe(0);
    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active', account)));
  });

  test('change de compte pendant la suppression : le nouveau compte reste', async () => {
    remember();
    const deletionAnswer = delayed(success);
    answerWith({ sessions: [anaSession, benSession], action: deletionAnswer.answer });
    const { deleteAccount, getAccountState } = await openApp();
    const deletion = deleteAccount(ana.id);
    await vi.waitFor(() => expect(sentTo('/delete-user')).toBe(1));

    changeInOtherTab(JSON.stringify(ben));
    deletionAnswer.arrive();

    expect(await deletion).toBe('deleted');
    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active', ben)));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
  });
});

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

  fetchMock.mockImplementation(success);
  expect(await signOut()).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
});
