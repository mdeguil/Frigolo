import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { getAccountState, signInWithGoogle } from '@/data/account';
import { LoginPage } from './LoginPage';

vi.mock('@/data/account', () => ({
  getAccountState: vi.fn(),
  subscribeToAccount: vi.fn(() => () => {}),
  signInWithGoogle: vi.fn(),
}));

const account = { id: '1', name: 'Ana Exemple', email: 'ana@example.com' };
const signedOut = { status: 'signed-out' } as const;
const signedIn = (session: 'unknown' | 'active' | 'expired') =>
  ({ status: 'signed-in', account, session, databaseKey: 1 }) as const;

beforeEach(() => {
  vi.mocked(getAccountState).mockReturnValue(signedOut);
  vi.mocked(signInWithGoogle).mockReset().mockResolvedValue('redirecting');
});

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<p>Accueil protégé</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function button() {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Continuer avec Google' });
}

test('lance la connexion et désactive le bouton', async () => {
  renderAt('/login');
  expect(screen.getByRole('heading', { name: 'Frigolo' })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();

  await userEvent.click(button());

  expect(signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/', undefined);
  expect(button().disabled).toBe(true);
});

test('explique qu’il faut du réseau et réactive le bouton', async () => {
  vi.mocked(signInWithGoogle).mockResolvedValue('unreachable');
  renderAt('/login');

  await userEvent.click(button());

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Il faut du réseau pour continuer. Réessaie une fois connecté.',
  );
  expect(button().disabled).toBe(false);
});

test.each([
  ['access_denied', 'Connexion annulée.'],
  ['state_mismatch', "La connexion avec Google n'a pas abouti. Réessaie."],
])('explique l’erreur %s', (error, message) => {
  renderAt(`/login?error=${error}`);

  expect(screen.getByRole('alert').textContent).toBe(message);
});

/** Le navigateur réaffiche la page : depuis son cache arrière/avant si `persisted`. */
function showPage(persisted: boolean) {
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
  });
}

test('réactive le bouton quand on revient de Google avec « Retour »', async () => {
  renderAt('/login');
  await userEvent.click(button());

  showPage(false);
  expect(button().disabled).toBe(true);

  showPage(true);
  expect(button().disabled).toBe(false);
});

test('n’écoute plus la page une fois démontée', () => {
  const added = vi.spyOn(window, 'addEventListener');
  const removed = vi.spyOn(window, 'removeEventListener');
  renderAt('/login');
  const listener = added.mock.calls.find(([type]) => type === 'pageshow')?.[1];

  cleanup();

  expect(listener).toBeDefined();
  expect(removed).toHaveBeenCalledWith('pageshow', listener);
  vi.restoreAllMocks();
});

function homeLink() {
  return screen.queryByRole('link', { name: "Retour à l'accueil" });
}

test.each([
  ['access_denied', 'Connexion annulée.'],
  ['state_mismatch', "La connexion avec Google n'a pas abouti. Réessaie."],
])('garde le message %s et une issue avec un compte actif', (error, message) => {
  vi.mocked(getAccountState).mockReturnValue(signedIn('active'));
  renderAt(`/login?error=${error}`);

  expect(screen.getByRole('alert').textContent).toBe(message);
  expect(homeLink()?.getAttribute('href')).toBe('/');
});

test('propose de revenir à l’accueil quand la session a expiré', () => {
  vi.mocked(getAccountState).mockReturnValue(signedIn('expired'));
  renderAt('/login?error=access_denied');

  expect(homeLink()).toBeTruthy();
});

test('ne propose pas l’accueil sans compte', () => {
  renderAt('/login?error=access_denied');

  expect(homeLink()).toBeNull();
});

test('renvoie vers l’accueil quand le compte est actif', () => {
  vi.mocked(getAccountState).mockReturnValue(signedIn('active'));
  renderAt('/login');

  expect(screen.getByText('Accueil protégé')).toBeTruthy();
});

const switching = {
  status: 'switching',
  account,
  next: { id: '2', name: 'Ben Exemple', email: 'ben@example.com' },
  pendingCount: 2,
} as const;

test('renvoie vers le choix du compte quand des modifications attendent', () => {
  vi.mocked(getAccountState).mockReturnValue(switching);
  renderAt('/login');

  expect(screen.getByText('Accueil protégé')).toBeTruthy();
});

test('garde une issue vers le choix du compte après une connexion annulée', () => {
  vi.mocked(getAccountState).mockReturnValue(switching);
  renderAt('/login?error=access_denied');

  expect(screen.getByRole('alert').textContent).toBe('Connexion annulée.');
  expect(homeLink()).toBeTruthy();
});

test.each(['unknown', 'expired'] as const)('reste affichée avec une session %s', (session) => {
  vi.mocked(getAccountState).mockReturnValue(signedIn(session));
  renderAt('/login');

  expect(button()).toBeTruthy();
});
