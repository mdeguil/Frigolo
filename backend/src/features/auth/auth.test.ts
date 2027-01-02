import { randomUUID } from 'node:crypto';
import { EXPECTED_ACCOUNT_HEADER } from '@frigolo/shared';
import { count, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { testDatabaseUrl } from '../../../test/global-setup.ts';
import { createSignedInUser, createTestAuth, testAppUrl } from '../../../test/signed-in-user.ts';
import { createDatabase } from '../../db/client.ts';
import { account, session, user as userTable } from './schema.ts';

const appUrl = testAppUrl;
const database = createDatabase(testDatabaseUrl);
const { db } = database;
const auth = createTestAuth(db);

let user: { id: string; email: string };
let headers: Headers;

beforeEach(async () => {
  ({ user, headers } = await createSignedInUser(auth, 'Ana'));
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await database.close();
});

function get(path: string, sent: Headers = new Headers()) {
  return auth.handler(new Request(`${appUrl}/api/auth${path}`, { headers: sent }));
}

function post(path: string, body: object, sent: Headers = new Headers(), origin = appUrl) {
  const all = new Headers(sent);
  all.set('origin', origin);
  all.set('content-type', 'application/json');
  const request = new Request(`${appUrl}/api/auth${path}`, {
    method: 'POST',
    headers: all,
    body: JSON.stringify(body),
  });
  return auth.handler(request);
}

type SessionBody = {
  user: { id: string; name: string; email: string };
  session: { expiresAt: string };
} | null;

async function getSession(sent: Headers) {
  const response = await get('/get-session', sent);
  expect(response.status).toBe(200);
  return (await response.json()) as SessionBody;
}

function signOut(sent: Headers, origin?: string) {
  return post('/sign-out', {}, sent, origin);
}

/** `expected` : le compte que l'app affiche, envoyé avec la demande. */
function deleteUser(sent: Headers, expected: string | null = user.id) {
  const all = new Headers(sent);
  if (expected !== null) all.set(EXPECTED_ACCOUNT_HEADER, expected);
  return post('/delete-user', {}, all);
}

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000);
}

async function countRows(userId: string) {
  const [users] = await db.select({ n: count() }).from(userTable).where(eq(userTable.id, userId));
  const [sessions] = await db
    .select({ n: count() })
    .from(session)
    .where(eq(session.userId, userId));
  const [accounts] = await db
    .select({ n: count() })
    .from(account)
    .where(eq(account.userId, userId));
  return { users: users?.n, sessions: sessions?.n, accounts: accounts?.n };
}

async function cookieFor(url: string) {
  const instance = createTestAuth(db, url);
  const context = await instance.$context;
  const [cookie] = await context.test.getCookies({
    userId: user.id,
    domain: new URL(url).hostname,
  });
  return cookie;
}

/** Les en-têtes d'un navigateur qui renvoie les cookies reçus dans cette réponse. */
function withCookiesOf(response: Response) {
  const cookies = response.headers.getSetCookie().map((value) => value.split(';')[0]);
  return new Headers({ cookie: cookies.join('; ') });
}

/** Lance la connexion avec Google : l'adresse où aller, et les cookies à renvoyer au retour. */
async function signInWithGoogle() {
  const response = await post('/sign-in/social', {
    provider: 'google',
    callbackURL: '/account',
    errorCallbackURL: '/login',
  });
  expect(response.status).toBe(200);
  const { url } = (await response.json()) as { url: string };
  const googleUrl = new URL(url);
  const state = googleUrl.searchParams.get('state') ?? '';
  return { googleUrl, state, headers: withCookiesOf(response) };
}

/** La réponse de Google qui dit qui est la personne. La signature du jeton n'est pas vérifiée. */
function googleTokens(profile: object) {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  return Response.json({
    access_token: 'jeton',
    token_type: 'Bearer',
    id_token: `${encode({ alg: 'RS256' })}.${encode(profile)}.signature`,
  });
}

describe('session', () => {
  test('rend le compte connecté', async () => {
    const body = await getSession(headers);
    expect(body?.user).toMatchObject({ id: user.id, name: 'Ana', email: user.email });
  });

  test('rend null sans session', async () => {
    expect(await getSession(new Headers())).toBeNull();
  });

  test('garde la session 90 jours', async () => {
    const body = await getSession(headers);
    const days = (Date.parse(body?.session.expiresAt ?? '') - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);
  });

  test('prolonge une session utilisée après plus d’un jour', async () => {
    await db
      .update(session)
      .set({ expiresAt: daysFromNow(80) })
      .where(eq(session.userId, user.id));

    const response = await get('/get-session', headers);

    const [row] = await db.select().from(session).where(eq(session.userId, user.id));
    expect(row?.expiresAt.getTime()).toBeGreaterThan(daysFromNow(89.9).getTime());
    // Le vrai cookie renvoyé : celui de `testUtils` complète lui-même les valeurs absentes.
    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith('better-auth.session_token='));
    const attributes = cookie?.split('; ');
    expect(attributes).toEqual(
      expect.arrayContaining(['Max-Age=7776000', 'HttpOnly', 'SameSite=Lax']),
    );
  });

  test('ne prolonge pas une session prolongée depuis moins d’un jour', async () => {
    const expiresAt = daysFromNow(89.5);
    await db.update(session).set({ expiresAt }).where(eq(session.userId, user.id));

    await getSession(headers);

    const [row] = await db.select().from(session).where(eq(session.userId, user.id));
    expect(row?.expiresAt).toEqual(expiresAt);
  });

  test('protège le cookie, et le réserve à HTTPS quand l’adresse est en HTTPS', async () => {
    expect(await cookieFor('http://localhost:5173')).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      secure: false,
    });
    expect(await cookieFor('https://frigolo.example')).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      secure: true,
    });
  });
});

describe('connexion avec Google', () => {
  test('envoie vers Google avec la bonne adresse de retour', async () => {
    const { googleUrl } = await signInWithGoogle();
    expect(googleUrl.origin).toBe('https://accounts.google.com');
    expect(googleUrl.searchParams.get('redirect_uri')).toBe(`${appUrl}/api/auth/callback/google`);
  });

  test('un retour réussi crée le compte et sa session, puis ouvre la page demandée', async () => {
    const email = `ben-${randomUUID()}@example.com`;
    const signIn = await signInWithGoogle();
    // Le seul appel vers Google : le code reçu contre l'identité. Rien ne part vers l'extérieur.
    const google = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        googleTokens({ sub: randomUUID(), name: 'Ben', email, email_verified: true }),
      )
      .mockRejectedValue(new Error('Appel sortant inattendu'));

    const query = new URLSearchParams({ code: 'code', state: signIn.state });
    const response = await get(`/callback/google?${query}`, signIn.headers);

    expect(google.mock.calls.map(([url]) => String(url))).toEqual([
      'https://oauth2.googleapis.com/token',
    ]);
    expect([response.status, response.headers.get('location')]).toEqual([302, '/account']);
    const created = await db.select().from(userTable).where(eq(userTable.email, email));
    expect(created).toMatchObject([{ name: 'Ben', email }]);
    const id = created[0]?.id ?? '';
    expect(await countRows(id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
    const accounts = await db.select().from(account).where(eq(account.userId, id));
    expect(accounts).toMatchObject([{ providerId: 'google' }]);
    expect((await getSession(withCookiesOf(response)))?.user.id).toBe(id);
  });

  test('une connexion annulée revient sur la page de connexion', async () => {
    const signIn = await signInWithGoogle();
    const query = new URLSearchParams({ error: 'access_denied', state: signIn.state });

    const cancelled = await get(`/callback/google?${query}`, signIn.headers);

    expect(cancelled.status).toBe(302);
    expect(cancelled.headers.get('location')).toBe('/login?error=access_denied');
  });

  test('un retour de Google inconnu revient sur la page de connexion', async () => {
    const unknownState = await get('/callback/google?code=code&state=inconnu');
    expect(unknownState.status).toBe(302);
    expect(unknownState.headers.get('location')).toBe(`${appUrl}/login?error=state_mismatch`);
  });
});

describe('compte', () => {
  test("refuse une demande venue d'un autre site", async () => {
    expect((await signOut(headers, 'https://evil.example')).status).toBe(403);
    expect((await countRows(user.id)).sessions).toBe(1);
  });

  test('supprime le compte et tout ce qui en dépend', async () => {
    expect(await countRows(user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
    expect((await deleteUser(headers)).status).toBe(200);
    expect(await countRows(user.id)).toEqual({ users: 0, sessions: 0, accounts: 0 });
  });

  test('ne supprime rien sans session', async () => {
    expect((await deleteUser(new Headers())).status).toBe(401);
    expect(await countRows(user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
  });

  test("ne supprime rien du compte d'une autre personne", async () => {
    const ben = await createSignedInUser(auth, 'Ben');

    expect((await deleteUser(headers)).status).toBe(200);

    expect((await countRows(user.id)).users).toBe(0);
    expect(await countRows(ben.user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
  });

  test("ne supprime rien quand la demande vise un autre compte, ou n'en nomme aucun", async () => {
    const ben = await createSignedInUser(auth, 'Ben');

    // La page d'Ana, avec le cookie de Ben, connecté depuis dans un autre onglet.
    for (const expected of [user.id, null]) {
      const response = await deleteUser(ben.headers, expected);
      const { code } = (await response.json()) as { code: string };
      expect([response.status, code]).toEqual([409, 'ACCOUNT_CHANGED']);
    }

    expect(await countRows(ben.user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
    expect(await countRows(user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
  });

  test('ne supprime rien quand la suppression échoue en route', async () => {
    // Une table qui retient la ligne du compte : sa suppression échoue dans PostgreSQL.
    await db.execute(sql`create table deletion_blocker (user_id uuid references "user" (id))`);
    try {
      await db.execute(sql`insert into deletion_blocker values (${user.id})`);

      // L'erreur attendue est affichée même avec le journal coupé.
      const silenced = vi.spyOn(console, 'error').mockImplementation(() => {});
      expect((await deleteUser(headers)).status).toBe(500);
      silenced.mockRestore();
      expect(await countRows(user.id)).toEqual({ users: 1, sessions: 1, accounts: 1 });
    } finally {
      // « user » d'abord, comme une suppression de compte : dans l'autre ordre, celle d'un autre fichier de
      // test, lancé en même temps, peut se bloquer avec celle-ci.
      await db.transaction(async (tx) => {
        await tx.execute(sql`lock table "user"`);
        await tx.execute(sql`drop table deletion_blocker`);
      });
    }
  });

  test('demande une connexion récente pour supprimer le compte', async () => {
    await db
      .update(session)
      .set({ createdAt: daysFromNow(-2) })
      .where(eq(session.userId, user.id));

    const response = await deleteUser(headers);

    const { code } = (await response.json()) as { code: string };
    expect([response.status, code]).toEqual([400, 'SESSION_EXPIRED']);
    expect((await countRows(user.id)).users).toBe(1);
  });
});
