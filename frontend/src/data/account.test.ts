import 'fake-indexeddb/auto';
import { EXPECTED_ACCOUNT_HEADER } from '@frigolo/shared';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AccountState } from './account';

const KEY = 'frigolo.account';
const DEPARTURES_KEY = 'frigolo.departures';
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
const chloe = {
  id: 'c7d2e5b8-1f64-4b0a-9c3e-5a8d2f6b7e10',
  name: 'Chloé',
  email: 'chloe@example.com',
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

/** Laisse finir ce que les réponses déjà reçues ont lancé. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const sentTo = (route: string) =>
  fetchMock.mock.calls.filter(([address]) => String(address).endsWith(route)).length;

/** Recharge le module, comme à l'ouverture de l'app. */
const openApp = () => import('./account');

const remember = () => localStorage.setItem(KEY, JSON.stringify(ana));

const keyOf = (state: AccountState) => ('databaseKey' in state ? state.databaseKey : undefined);

/** La base ouverte par l'app. */
const localDatabase = async () => (await import('./local-database')).getLocalDatabase();

const nameOf = (account: typeof ana) => `frigolo-${account.id}`;
const databaseNames = async () => (await Dexie.getDatabaseNames()).sort();

/** La base du compte est ouverte, et c'est la seule de l'appareil. */
async function expectOnlyDatabase(account: typeof ana) {
  const database = await localDatabase();
  expect(database.name).toBe(nameOf(account));
  expect(await database.lists.count()).toBe(0);
  expect(await databaseNames()).toEqual([nameOf(account)]);
}

const heldDatabases: IDBDatabase[] = [];

/** Un autre onglet qui ne ferme pas sa connexion : la base ne peut pas être effacée. */
function holdDatabase(account: typeof ana) {
  // Dexie signale chaque effacement bloqué dans la console.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(nameOf(account));
    request.onsuccess = () => {
      heldDatabases.push(request.result);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

const heldLocks: (() => void)[] = [];

/** L'écriture d'un autre onglet, en cours jusqu'à l'appel de la fonction rendue. */
function holdWriteLock(account: typeof ana) {
  let finish = () => {};
  const written = new Promise<void>((resolve) => {
    finish = resolve;
  });
  heldLocks.push(finish);
  const writing = navigator.locks.request(nameOf(account), { mode: 'shared' }, () => written);
  return () => {
    finish();
    return writing;
  };
}

/** Ajoute des modifications en attente au compte affiché. */
async function addPendingChanges(count: number) {
  const { outbox, clientId } = await localDatabase();
  for (let added = 0; added < count; added += 1) {
    const rowId = crypto.randomUUID();
    await outbox.add({
      clientId,
      table: 'lists',
      rowId,
      op: 'update',
      fields: { name: 'Courses' },
    });
  }
}

/** Retient chaque comptage de la file. `release` laisse finir le plus ancien. */
async function holdCounts() {
  const { outbox } = await localDatabase();
  const actual = await outbox.count();
  const waiting: (() => void)[] = [];
  vi.spyOn(outbox, 'count').mockImplementation(
    () =>
      new Dexie.Promise<number>((resolve) => {
        waiting.push(() => resolve(actual));
      }) as ReturnType<typeof outbox.count>,
  );
  const started = () => vi.waitFor(() => expect(waiting).not.toHaveLength(0));
  const release = async () => {
    await started();
    waiting.shift()?.();
  };
  return { started, release };
}

/** Se déconnecte dans un autre onglet, dont l'événement `storage` n'est pas encore arrivé. */
function signOutInAnotherTab() {
  localStorage.setItem(DEPARTURES_KEY, crypto.randomUUID());
  localStorage.removeItem(KEY);
}

/** Un autre onglet change le stockage : ici, la valeur a déjà changé quand l'événement arrive. */
function changeInOtherTab(value: string | null, key: string | null = KEY) {
  if (value === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, value);
  window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
}

const spyOnListeners = () => vi.spyOn(window, 'addEventListener');
let addListener: ReturnType<typeof spyOnListeners>;

beforeEach(() => {
  addListener = spyOnListeners();
  vi.resetModules();
  localStorage.clear();
  window.location.hash = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  vi.useRealTimers();
  // Chaque ouverture du module ajoute son écoute : sans ce retrait, les anciennes répondraient aussi.
  for (const [type, listener] of addListener.mock.calls) window.removeEventListener(type, listener);
  vi.restoreAllMocks();
  (await import('./local-database')).closeLocalDatabase();
  // Même après un échec : sinon, l'effacement attendrait sans fin.
  for (const database of heldDatabases.splice(0)) database.close();
  for (const finish of heldLocks.splice(0)) finish();
  await Promise.all([ana, ben].map((account) => Dexie.delete(nameOf(account))));
  vi.unstubAllGlobals();
});

test("ouvre l'app sans attendre le réseau quand le compte est connu", async () => {
  remember();
  fetchMock.mockReturnValue(new Promise(() => {}));
  const { getAccountState, refreshAccount } = await openApp();

  void refreshAccount();

  expect(getAccountState()).toEqual(signedIn('unknown'));
});

test('attend le serveur quand aucun compte est connu', async () => {
  const { getAccountState } = await openApp();

  expect(getAccountState()).toEqual({ status: 'checking' });
});

const signedOut = { status: 'signed-out' };
const signedIn = (session: string, account = ana) => ({
  status: 'signed-in',
  account,
  session,
  databaseKey: expect.any(Number),
});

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

  expect(await signOut(ana.id, 0)).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
  expect(localStorage.getItem(KEY)).toBeNull();
});

test.each(unreadable)('sans réponse lisible ($server), rien ne change', async ({ answer }) => {
  remember();
  fetchMock.mockImplementation(answer);
  const { deleteAccount, getAccountState, signInWithGoogle, signOut } = await openApp();

  expect(await signOut(ana.id, 0)).toBe('unreachable');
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

  changeInOtherTab(JSON.stringify(ana));
  const leaving = signOut(ana.id, 0);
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

describe("ne supprime pas le compte de Ben, connecté ailleurs, pendant qu'Ana est affichée", () => {
  test.each([
    { change: 'une réponse plus récente arrive', interrupt: 'refresh' },
    { change: "un autre onglet s'en va", interrupt: 'departure' },
  ])('$change pendant le comptage', async ({ interrupt }) => {
    remember();
    answerWith({ sessions: [benSession], action: success });
    const { deleteAccount, refreshAccount } = await openApp();
    await addPendingChanges(2);
    const { release, started } = await holdCounts();
    const deletion = deleteAccount(ana.id);
    await started();

    let refresh: Promise<void> | undefined;
    if (interrupt === 'departure') signOutInAnotherTab();
    else {
      refresh = refreshAccount();
      await vi.waitFor(() => expect(sentTo('/get-session')).toBe(2));
      await settled();
    }
    await release();

    expect(await deletion).toBe('account-changed');
    expect(sentTo('/delete-user')).toBe(0);
    if (refresh) await Promise.all([release(), refresh]);
  });

  test("la réponse d'Ana arrive pendant le comptage qui suit celle de Ben", async () => {
    remember();
    const oldSession = delayed(anaSession);
    answerWith({ sessions: [oldSession.answer, benSession], action: success });
    const { deleteAccount, getAccountState, refreshAccount } = await openApp();
    await addPendingChanges(2);
    const { release, started } = await holdCounts();
    const deletion = deleteAccount(ana.id);
    await vi.waitFor(() => expect(sentTo('/get-session')).toBe(1));
    const refresh = refreshAccount();
    await started();

    oldSession.arrive();

    expect(await deletion).toBe('account-changed');
    expect(sentTo('/delete-user')).toBe(0);
    await Promise.all([release(), refresh]);
    expect(getAccountState()).toMatchObject({ status: 'switching', pendingCount: 2 });
  });

  test("Ana revient d'un autre onglet pendant que sa base s'efface", async () => {
    remember();
    answerWith({ sessions: [benSession, offline], action: success });
    const { deleteAccount, getAccountState } = await openApp();
    await (await localDatabase()).open();
    const blocking = await holdDatabase(ana);
    const deletion = deleteAccount(ana.id);
    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active', ben)));

    changeInOtherTab(JSON.stringify(ana));
    blocking.close();

    // La session relue était celle de Ben, même si Ana est de nouveau affichée.
    expect(await deletion).toBe('account-changed');
    expect(getAccountState()).toEqual(signedIn('unknown'));
    expect(sentTo('/delete-user')).toBe(0);
  });

  test('le serveur refuse : le compte connecté est relu', async () => {
    remember();
    const refused = json({ code: 'ACCOUNT_CHANGED' }, 409);
    answerWith({ sessions: [anaSession, benSession], action: refused });
    const { deleteAccount, getAccountState } = await openApp();

    expect(await deleteAccount(ana.id)).toBe('account-changed');

    const [, request] =
      fetchMock.mock.calls.find(([url]) => String(url).endsWith('/delete-user')) ?? [];
    expect(new Headers(request?.headers).get(EXPECTED_ACCOUNT_HEADER)).toBe(ana.id);
    expect(getAccountState()).toEqual(signedIn('active', ben));
  });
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

    await account[leave](ana.id, 0);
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

describe('la base locale', () => {
  const switching = (pendingCount: number | null) => ({
    status: 'switching',
    account: ana,
    next: ben,
    pendingCount,
  });

  /** Ana est connue et a des modifications en attente, mais la session est celle de Ben. */
  async function openWithBenSession(pendingCount: number) {
    remember();
    fetchMock.mockImplementation(benSession);
    const app = await openApp();
    await addPendingChanges(pendingCount);
    await app.refreshAccount();
    return app;
  }

  async function createDatabase(account: typeof ana) {
    const database = new Dexie(nameOf(account));
    database.version(1).stores({ outbox: '++seq' });
    await database.open();
    database.close();
  }

  test('au démarrage, celle du compte est ouverte et les autres sont effacées', async () => {
    await createDatabase(ben);
    remember();
    await openApp();

    await vi.waitFor(() => expectOnlyDatabase(ana));
  });

  test('une connexion ouvre celle du compte', async () => {
    fetchMock.mockImplementation(anaSession);
    const { refreshAccount } = await openApp();

    await refreshAccount();

    await expectOnlyDatabase(ana);
  });

  test.each(['signOut', 'deleteAccount'] as const)(
    '%s : effacée, puis déconnecté',
    async (leave) => {
      remember();
      answerWith({ sessions: [anaSession], action: success });
      const account = await openApp();
      await addPendingChanges(1);
      await account.refreshAccount();
      let namesOnceSignedOut: Promise<string[]> | undefined;
      account.subscribeToAccount(() => {
        namesOnceSignedOut = databaseNames();
      });

      await account[leave](ana.id, 1);

      expect(account.getAccountState()).toEqual(signedOut);
      expect(await namesOnceSignedOut).toEqual([]);
    },
  );

  test("bloquée par un autre onglet, elle n'empêche pas de se déconnecter", async () => {
    remember();
    answerWith({ sessions: [noSession], action: success });
    const { getAccountState, signOut } = await openApp();
    await (await localDatabase()).open();
    const blocking = await holdDatabase(ana);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const leaving = signOut(ana.id, 0);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(getAccountState()).toEqual(signedIn('unknown'));
    await vi.advanceTimersByTimeAsync(1);
    expect(await leaving).toBe('signed-out');
    expect(getAccountState()).toEqual(signedOut);
    blocking.close();
  });

  test('restée après une déconnexion, elle part au démarrage suivant', async () => {
    await createDatabase(ana);
    signOutInAnotherTab();

    await openApp();

    await vi.waitFor(async () => expect(await databaseNames()).toEqual([]));
  });

  test("reste quand le compte de l'appareil est devenu illisible", async () => {
    signOutInAnotherTab(); // un départ plus ancien
    remember();
    await openApp();
    await addPendingChanges(2);

    localStorage.setItem(KEY, '{"id":');
    for (const session of [offline, anaSession]) {
      vi.resetModules();
      fetchMock.mockImplementation(session);
      const { refreshAccount } = await openApp();
      await refreshAccount();
    }

    expect(await (await localDatabase()).outbox.count()).toBe(2);
  });

  test('reste quand la session a expiré', async () => {
    remember();
    fetchMock.mockImplementation(noSession);
    const { getAccountState, refreshAccount } = await openApp();
    await addPendingChanges(2);

    await refreshAccount();

    expect(getAccountState()).toEqual(signedIn('expired'));
    expect(await (await localDatabase()).outbox.count()).toBe(2);
  });

  test('un autre compte sans rien à envoyer : effacée, et la sienne est ouverte', async () => {
    const { getAccountState } = await openWithBenSession(0);

    expect(getAccountState()).toEqual(signedIn('active', ben));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
    await expectOnlyDatabase(ben);
  });

  test('un autre compte, avec des modifications en attente : tout est gardé', async () => {
    let app = await openWithBenSession(2);

    expect(app.getAccountState()).toEqual(switching(2));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
    expect(await databaseNames()).toEqual([nameOf(ana)]);

    // Recharger la page redonne le même choix.
    vi.resetModules();
    app = await openApp();
    expect(app.getAccountState()).toEqual(signedIn('unknown'));
    await app.refreshAccount();
    expect(app.getAccountState()).toEqual(switching(2));
    expect(await (await localDatabase()).outbox.count()).toBe(2);
  });

  test("abandonner les modifications efface la base de l'ancien compte", async () => {
    const { confirmAccountSwitch, getAccountState } = await openWithBenSession(2);

    await confirmAccountSwitch();

    expect(getAccountState()).toEqual(signedIn('active', ben));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
    await expectOnlyDatabase(ben);
  });

  test('la file a grandi depuis le choix : le nouveau nombre est affiché, rien ne part', async () => {
    const { confirmAccountSwitch, getAccountState } = await openWithBenSession(2);
    await addPendingChanges(1);

    expect(await confirmAccountSwitch()).toBe('done');

    expect(getAccountState()).toEqual(switching(3));
    expect(await (await localDatabase()).outbox.count()).toBe(3);

    // Ce nombre-là est accepté.
    await confirmAccountSwitch();
    expect(getAccountState()).toEqual(signedIn('active', ben));
  });

  test('un nombre inconnu est recompté dès que la base répond', async () => {
    remember();
    fetchMock.mockImplementation(benSession);
    const { confirmAccountSwitch, getAccountState, refreshAccount } = await openApp();
    await addPendingChanges(2);
    const { outbox } = await localDatabase();
    vi.spyOn(outbox, 'count').mockReturnValueOnce(
      Dexie.Promise.reject(new Error('illisible')) as ReturnType<typeof outbox.count>,
    );
    await refreshAccount();
    expect(getAccountState()).toEqual(switching(null));

    // Accepter l'inconnu n'est pas accepter ces deux-là.
    expect(await confirmAccountSwitch()).toBe('done');
    expect(getAccountState()).toEqual(switching(2));
    expect(await outbox.count()).toBe(2);

    await confirmAccountSwitch();
    expect(getAccountState()).toEqual(signedIn('active', ben));
    await expectOnlyDatabase(ben);
  });

  test.each([
    { now: "celle d'Ana", session: anaSession, result: 'done', state: signedIn('active') },
    {
      now: 'celle de Chloé',
      session: sessionOf(chloe),
      result: 'done',
      state: { ...switching(2), next: chloe },
    },
    { now: 'fermée', session: noSession, result: 'done', state: signedIn('expired') },
    { now: 'illisible', session: offline, result: 'unreachable', state: switching(2) },
  ])(
    "à la confirmation, la session est $now : rien n'est effacé",
    async ({ session, result, state }) => {
      const { confirmAccountSwitch, getAccountState } = await openWithBenSession(2);

      fetchMock.mockImplementation(session);

      expect(await confirmAccountSwitch()).toBe(result);
      expect(getAccountState()).toEqual(state);
      expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
      expect(await (await localDatabase()).outbox.count()).toBe(2);
    },
  );

  test("une écriture bloquée ailleurs : l'abandon le dit, puis passe quand tout est accepté", async () => {
    const { confirmAccountSwitch, getAccountState } = await openWithBenSession(2);
    const finishWriting = holdWriteLock(ana);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    // Deux modifications acceptées, mais la file ne peut pas être recomptée.
    const first = confirmAccountSwitch();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await first).toBe('blocked');
    expect(getAccountState()).toEqual(switching(null));
    expect(await (await localDatabase()).outbox.count()).toBe(2);

    // Le nombre affiché est maintenant inconnu : tout est accepté.
    const second = confirmAccountSwitch();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await second).toBe('done');
    vi.useRealTimers();
    expect(getAccountState()).toEqual(signedIn('active', ben));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
    expect(await databaseNames()).toContain(nameOf(ana));

    await finishWriting();
    vi.resetModules();
    await openApp();
    await expectOnlyDatabase(ben);
  });

  test("confirmer sans changement en cours n'efface rien", async () => {
    remember();
    const { confirmAccountSwitch, getAccountState } = await openApp();
    await addPendingChanges(1);

    await confirmAccountSwitch();

    expect(getAccountState()).toEqual(signedIn('unknown'));
    expect(await (await localDatabase()).outbox.count()).toBe(1);
  });

  test.each([
    { next: 'sa session revient', session: anaSession, state: signedIn('active') },
    { next: 'plus personne n’est connecté', session: noSession, state: signedIn('expired') },
    { next: 'le serveur ne répond plus', session: offline, state: switching(2) },
  ])('pendant le choix, $next : la file est intacte', async ({ session, state }) => {
    const { getAccountState, refreshAccount } = await openWithBenSession(2);

    fetchMock.mockImplementation(session);
    await refreshAccount();

    expect(getAccountState()).toEqual(state);
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
    expect(await (await localDatabase()).outbox.count()).toBe(2);
  });

  test('illisible : elle ne passe pas pour vide', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('Accès refusé', 'SecurityError');
    });
    remember();
    fetchMock.mockImplementation(benSession);
    const { getAccountState, refreshAccount } = await openApp();

    await refreshAccount();

    expect(getAccountState()).toEqual(switching(null));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
  });

  test('muette pendant 2 secondes : elle ne passe pas pour vide', async () => {
    remember();
    fetchMock.mockImplementation(benSession);
    const { getAccountState, refreshAccount } = await openApp();
    const database = await localDatabase();
    vi.spyOn(database.outbox, 'count').mockReturnValue(
      new Dexie.Promise<number>(() => {}) as ReturnType<typeof database.outbox.count>,
    );

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const refreshed = refreshAccount();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(getAccountState()).toEqual(signedIn('unknown'));
    await vi.advanceTimersByTimeAsync(1);
    await refreshed;

    expect(getAccountState()).toEqual(switching(null));
  });

  test("la déconnexion d'un autre onglet pendant la lecture de la file l'emporte", async () => {
    remember();
    fetchMock.mockImplementation(benSession);
    const { getAccountState, refreshAccount } = await openApp();
    const database = await localDatabase();
    let answer = (_count: number) => {};
    const count = vi.spyOn(database.outbox, 'count').mockReturnValue(
      new Dexie.Promise<number>((resolve) => {
        answer = resolve;
      }) as ReturnType<typeof database.outbox.count>,
    );
    const refreshed = refreshAccount();
    await vi.waitFor(() => expect(count).toHaveBeenCalledOnce());

    signOutInAnotherTab();
    answer(0);
    await refreshed;

    expect(localStorage.getItem(KEY)).toBeNull();
    expect(getAccountState()).toEqual(signedIn('unknown'));
  });

  test("ne supprime pas le compte de Ben quand Ana doit d'abord choisir", async () => {
    remember();
    answerWith({ sessions: [benSession], action: success });
    const { deleteAccount, getAccountState } = await openApp();
    await addPendingChanges(2);

    expect(await deleteAccount(ana.id)).toBe('account-changed');

    expect(sentTo('/delete-user')).toBe(0);
    expect(getAccountState()).toEqual(switching(2));
  });

  test.each([
    { old: 'la session de Ben', session: benSession },
    { old: 'aucune session', session: noSession },
  ])('une réponse ancienne ($old) ne remplace pas une plus récente', async ({ session }) => {
    remember();
    const oldSession = delayed(session);
    answerWith({ sessions: [oldSession.answer, anaSession] });
    const { getAccountState, refreshAccount } = await openApp();
    const oldRefresh = refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    await refreshAccount();

    oldSession.arrive();
    await oldRefresh;

    expect(getAccountState()).toEqual(signedIn('active'));
    expect(await databaseNames()).toEqual([nameOf(ana)]);
  });

  test("une réponse ancienne, encore en comptage au retour d'Ana, n'efface rien", async () => {
    remember();
    answerWith({ sessions: [benSession, anaSession] });
    const { getAccountState, refreshAccount } = await openApp();
    const { release, started } = await holdCounts();
    const oldRefresh = refreshAccount();
    await started();
    await refreshAccount();

    await release();
    await oldRefresh;

    expect(getAccountState()).toEqual(signedIn('active'));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
    await expectOnlyDatabase(ana);
  });

  test('effacée par un autre onglet, elle ne renaît pas avec une session encore active', async () => {
    remember();
    fetchMock.mockImplementation(anaSession);
    const { refreshAccount } = await openApp();
    await (await localDatabase()).open();
    signOutInAnotherTab();
    await Dexie.delete(nameOf(ana));

    await refreshAccount();

    expect((await localDatabase()).hasBeenClosed()).toBe(true);
    expect(await databaseNames()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test.each([
    { wake: 'ses événements arrivent', session: offline },
    { wake: 'la session est relue', session: anaSession },
    { wake: 'le serveur est injoignable', session: offline },
  ])(
    "Ana s'est déconnectée puis reconnectée ailleurs, $wake : elle se rouvre",
    async ({ wake, session }) => {
      remember();
      fetchMock.mockImplementation(session);
      const { getAccountState, refreshAccount } = await openApp();
      await (await localDatabase()).open();
      const before = keyOf(getAccountState());
      signOutInAnotherTab();
      await Dexie.delete(nameOf(ana));
      remember();

      // L'onglet était suspendu : quand il se réveille, le stockage contient déjà Ana.
      if (wake === 'ses événements arrivent') changeInOtherTab(JSON.stringify(ana));
      else await refreshAccount();

      await expectOnlyDatabase(ana);
      expect(getAccountState()).toMatchObject({ status: 'signed-in', account: ana });
      // Une autre clé : les écrans déjà affichés se remontent (voir RequireAccount).
      await vi.waitFor(() => expect(keyOf(getAccountState())).not.toBe(before));
    },
  );

  test('une ouverture ratée est retentée, et les écrans ne se remontent que si elle réussit', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('Accès refusé', 'SecurityError');
    });
    remember();
    fetchMock.mockImplementation(anaSession);
    const { getAccountState, refreshAccount } = await openApp();
    const before = keyOf(getAccountState());
    for (let failure = 1; failure <= 3; failure += 1) {
      const database = await localDatabase();
      await vi.waitFor(() => expect(database.hasFailed()).toBe(true));
      await settled();
      expect(open).toHaveBeenCalledTimes(failure);
      expect(keyOf(getAccountState())).toBe(before);
      if (failure === 3) open.mockRestore();
      await refreshAccount();
    }

    await expectOnlyDatabase(ana);
    await vi.waitFor(() => expect(keyOf(getAccountState())).not.toBe(before));
  });

  test('le ménage du démarrage épargne la base du compte arrivé entre-temps', async () => {
    remember();
    const actual = indexedDB.databases.bind(indexedDB);
    const listing = vi.spyOn(indexedDB, 'databases').mockImplementationOnce(async () => {
      // Pendant ce temps, un autre onglet passe à Ben.
      localStorage.setItem(KEY, JSON.stringify(ben));
      await createDatabase(ben);
      return actual();
    });

    await openApp();

    await vi.waitFor(() => expect(listing).toHaveBeenCalled());
    await settled();
    expect(await databaseNames()).toContain(nameOf(ben));
  });

  test.each([
    { leave: 'signOut', accepted: null },
    { leave: 'deleteAccount', accepted: 0 },
  ] as const)(
    'une écriture bloquée ailleurs ne retient pas $leave : la base part au démarrage',
    async ({ leave, accepted }) => {
      remember();
      answerWith({ sessions: [anaSession], action: success });
      const account = await openApp();
      const database = await localDatabase();
      await database.open();
      const finishWriting = holdWriteLock(ana);

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const leaving = account[leave](ana.id, accepted);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await leaving).toBe(leave === 'signOut' ? 'signed-out' : 'deleted');
      vi.useRealTimers();
      await finishWriting();

      expect(account.getAccountState()).toEqual(signedOut);
      expect(database.hasBeenClosed()).toBe(true);

      vi.resetModules();
      await openApp();
      await vi.waitFor(async () => expect(await databaseNames()).toEqual([]));
    },
  );

  test('compte supprimé : recharger pendant une écriture bloquée ailleurs ne le ramène pas', async () => {
    remember();
    answerWith({ sessions: [anaSession], action: success });
    const { deleteAccount } = await openApp();
    await (await localDatabase()).open();
    const finishWriting = holdWriteLock(ana);
    const deletion = deleteAccount(ana.id);
    await vi.waitFor(() => expect(sentTo('/delete-user')).toBe(1));
    await settled();

    vi.resetModules();
    const reloaded = await openApp();
    expect(reloaded.getAccountState()).toEqual({ status: 'checking' });
    // Le démarrage efface la base sans attendre.
    await vi.waitFor(async () => expect(await databaseNames()).toEqual([]));

    await finishWriting();
    expect(await deletion).toBe('deleted');
  });

  test('un autre onglet se déconnecte en même temps : celui-ci aussi', async () => {
    remember();
    answerWith({ sessions: [noSession], action: success });
    const { getAccountState, signOut } = await openApp();
    await (await localDatabase()).open();
    const blocking = await holdDatabase(ana);
    const leaving = signOut(ana.id, 0);
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());

    signOutInAnotherTab();
    blocking.close();
    await leaving;

    expect(getAccountState()).toEqual(signedOut);
  });

  test('un autre onglet se déconnecte : elle est fermée, sans renaître', async () => {
    remember();
    const { getAccountState } = await openApp();
    const database = await localDatabase();
    await database.open();

    changeInOtherTab(null);
    await Dexie.delete(nameOf(ana));

    expect(getAccountState()).toEqual(signedOut);
    expect(database.hasBeenClosed()).toBe(true);
    await expect(localDatabase()).rejects.toThrow('Aucune base locale ouverte.');
    expect(await databaseNames()).toEqual([]);
  });

  describe('page restaurée par le bouton « Retour »', () => {
    /** Gelée, la page n'a pas reçu les événements `storage`. Dexie a fermé la base, prêt à la rouvrir. */
    async function restorePage({ persisted }: { persisted: boolean }) {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
      await settled();
    }

    test.each([
      { change: 'le compte est parti', stored: null, expected: signedOut, names: [] },
      {
        change: 'Ben est arrivé',
        stored: ben,
        expected: { status: 'signed-in', account: ben },
        names: [nameOf(ben)],
      },
    ])('$change entre-temps : elle le voit', async ({ stored, expected, names }) => {
      remember();
      fetchMock.mockImplementation(offline);
      const { getAccountState } = await openApp();
      const database = await localDatabase();
      await database.open();
      database.close({ disableAutoOpen: false });
      signOutInAnotherTab();
      if (stored) localStorage.setItem(KEY, JSON.stringify(stored));
      await Dexie.delete(nameOf(ana));

      await restorePage({ persisted: true });

      expect(getAccountState()).toMatchObject(expected);
      await expect(database.lists.count()).rejects.toThrow('closed');
      expect(await databaseNames()).toEqual(names);
    });

    test('rien n’a changé : le compte reste', async () => {
      remember();
      const { getAccountState } = await openApp();

      await restorePage({ persisted: true });

      expect(getAccountState()).toEqual(signedIn('unknown'));
      await expectOnlyDatabase(ana);
    });

    test('un premier affichage n’est pas un retour', async () => {
      const { getAccountState } = await openApp();

      await restorePage({ persisted: false });

      expect(getAccountState()).toEqual({ status: 'checking' });
    });
  });

  test('un autre onglet change de compte : la nouvelle est ouverte', async () => {
    const { getAccountState } = await openWithBenSession(2);

    changeInOtherTab(JSON.stringify(ben));

    expect(getAccountState()).toEqual(signedIn('unknown', ben));
    expect((await localDatabase()).name).toBe(nameOf(ben));
  });

  test("une session lue avant la déconnexion d'un autre onglet ne ramène pas le compte", async () => {
    remember();
    const oldSession = delayed(anaSession);
    answerWith({ sessions: [oldSession.answer] });
    const { refreshAccount } = await openApp();
    const refreshed = refreshAccount();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    signOutInAnotherTab();
    oldSession.arrive();
    await refreshed;

    expect(localStorage.getItem(KEY)).toBeNull();
  });

  test('un compte arrivé pendant l’effacement remplace la déconnexion', async () => {
    remember();
    answerWith({ sessions: [offline], action: success });
    const { getAccountState, signOut } = await openApp();
    await (await localDatabase()).open();
    const blocking = await holdDatabase(ana);
    const leaving = signOut(ana.id, 0);
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());

    changeInOtherTab(JSON.stringify(ben));
    blocking.close();
    await leaving;

    expect(getAccountState()).toEqual(signedIn('unknown', ben));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
    await expectOnlyDatabase(ben);
  });

  test('une session demandée pendant l’effacement est suivie juste après', async () => {
    remember();
    answerWith({ sessions: [benSession], action: success });
    const { getAccountState, refreshAccount, signOut } = await openApp();
    await (await localDatabase()).open();
    const blocking = await holdDatabase(ana);
    const leaving = signOut(ana.id, 0);
    await vi.waitFor(() => expect(localStorage.getItem(KEY)).toBeNull());

    const refreshed = refreshAccount();
    await vi.waitFor(() => expect(sentTo('/get-session')).toBe(1));
    expect(getAccountState()).toEqual(signedIn('unknown'));
    blocking.close();
    await Promise.all([leaving, refreshed]);

    expect(getAccountState()).toEqual(signedIn('active', ben));
    await expectOnlyDatabase(ben);
  });

  describe('se déconnecter avec des modifications en attente', () => {
    async function openWithPending(count: number, action: Answer) {
      remember();
      answerWith({ sessions: [noSession], action });
      const app = await openApp();
      await addPendingChanges(count);
      return app;
    }

    /** Le compte et ses modifications sont encore là. La session, elle, est fermée. */
    async function expectKept(
      { getAccountState }: Awaited<ReturnType<typeof openApp>>,
      count: number,
    ) {
      expect(getAccountState()).toEqual(signedIn('expired'));
      expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ana));
      expect(await (await localDatabase()).outbox.count()).toBe(count);
    }

    test('ajoutées pendant la demande : rien n’est effacé, le nouveau nombre est rendu', async () => {
      const answer = delayed(success);
      const app = await openWithPending(1, answer.answer);
      const leaving = app.signOut(ana.id, 1);
      await vi.waitFor(() => expect(sentTo('/sign-out')).toBe(1));

      await addPendingChanges(2);
      answer.arrive();

      expect(await leaving).toEqual({ pendingCount: 3 });
      await expectKept(app, 3);

      // Ce nombre-là est accepté.
      expect(await app.signOut(ana.id, 3)).toBe('signed-out');
      expect(app.getAccountState()).toEqual(signedOut);
      expect(await databaseNames()).toEqual([]);
    });

    test('recharger la page après ce refus retrouve le compte et la file', async () => {
      const app = await openWithPending(2, success);
      expect(await app.signOut(ana.id, 0)).toEqual({ pendingCount: 2 });

      vi.resetModules();
      const reloaded = await openApp();
      await reloaded.refreshAccount();

      await expectKept(reloaded, 2);
    });

    test('file illisible : le nombre est inconnu, puis recompté dès qu’elle répond', async () => {
      const app = await openWithPending(2, success);
      const { outbox } = await localDatabase();
      vi.spyOn(outbox, 'count').mockReturnValueOnce(
        Dexie.Promise.reject(new Error('illisible')) as ReturnType<typeof outbox.count>,
      );

      expect(await app.signOut(ana.id, 0)).toEqual({ pendingCount: null });
      await expectKept(app, 2);

      // Accepter l'inconnu n'est pas accepter ces deux-là.
      expect(await app.signOut(ana.id, null)).toEqual({ pendingCount: 2 });
      await expectKept(app, 2);
    });

    test('un autre onglet se déconnecte pendant l’attente du verrou : celui-ci le suit', async () => {
      const app = await openWithPending(1, success);
      const finishWriting = holdWriteLock(ana);
      const leaving = app.signOut(ana.id, 1);
      await vi.waitFor(() => expect(sentTo('/sign-out')).toBe(1));
      await settled();

      signOutInAnotherTab();
      await finishWriting();

      expect(await leaving).toBe('signed-out');
      expect(app.getAccountState()).toEqual(signedOut);
    });

    test.each([1, null])(
      'un autre compte arrive pendant l’attente du verrou (%s acceptées) : il reste, avec sa base',
      async (acceptedLoss) => {
        const app = await openWithPending(1, success);
        answerWith({ sessions: [benSession], action: success });
        const finishWriting = holdWriteLock(ana);
        const leaving = app.signOut(ana.id, acceptedLoss);
        await vi.waitFor(() => expect(sentTo('/sign-out')).toBe(1));
        await settled();

        changeInOtherTab(JSON.stringify(ben));
        await finishWriting();

        expect(await leaving).toBe('signed-out');
        await vi.waitFor(() => expect(app.getAccountState()).toEqual(signedIn('active', ben)));
        expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
        expect((await localDatabase()).name).toBe(nameOf(ben));
      },
    );

    test('le compte affiché a changé avant la demande : rien ne part', async () => {
      const app = await openWithPending(0, success);
      changeInOtherTab(JSON.stringify(ben));

      expect(await app.signOut(ana.id, 0)).toBe('signed-out');

      expect(sentTo('/sign-out')).toBe(0);
      expect(app.getAccountState()).toMatchObject({ status: 'signed-in', account: ben });
    });

    test('un choix de compte est en cours : la file de l’ancien compte reste', async () => {
      const app = await openWithBenSession(2);
      answerWith({ sessions: [benSession], action: success });

      expect(await app.signOut(ana.id, 2)).toBe('signed-out');

      expect(sentTo('/sign-out')).toBe(0);
      expect(app.getAccountState()).toEqual(switching(2));
      expect(await (await localDatabase()).outbox.count()).toBe(2);
    });
  });

  test('un compte arrivé pendant la déconnexion garde sa base', async () => {
    remember();
    const signOutAnswer = delayed(success);
    answerWith({ sessions: [benSession], action: signOutAnswer.answer });
    const { getAccountState, signOut } = await openApp();
    const leaving = signOut(ana.id, 0);
    await vi.waitFor(() => expect(sentTo('/sign-out')).toBe(1));

    changeInOtherTab(JSON.stringify(ben));
    signOutAnswer.arrive();
    expect(await leaving).toBe('signed-out');

    await vi.waitFor(() => expect(getAccountState()).toEqual(signedIn('active', ben)));
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify(ben));
    expect((await localDatabase()).name).toBe(nameOf(ben));
  });
});

test('se connecter peut proposer un compte à Google', async () => {
  const url = new URL('#google', window.location.href).href;
  fetchMock.mockImplementation(json({ url, redirect: true }));
  const { signInWithGoogle } = await openApp();

  expect(await signInWithGoogle('/', ana.email)).toBe('redirecting');

  const [, request] = fetchMock.mock.calls[0] ?? [];
  expect(JSON.parse(String(request?.body))).toMatchObject({ loginHint: ana.email });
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
  expect(await signOut(ana.id, 0)).toBe('signed-out');
  expect(getAccountState()).toEqual(signedOut);
});
