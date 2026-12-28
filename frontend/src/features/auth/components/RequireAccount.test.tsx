import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { type AccountState, getAccountState, subscribeToAccount } from '@/data/account';
import { RequireAccount } from './RequireAccount';
import { SessionExpiredBanner } from './SessionExpiredBanner';

vi.mock('@/data/account', () => ({
  getAccountState: vi.fn(),
  subscribeToAccount: vi.fn(),
  signInWithGoogle: vi.fn(),
}));

const account = { id: '1', name: 'Ana Exemple', email: 'ana@example.com' };
let state: AccountState;
const listeners = new Set<() => void>();

beforeEach(() => {
  vi.mocked(getAccountState).mockImplementation(() => state);
  vi.mocked(subscribeToAccount).mockImplementation((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
});

const mounted = vi.fn();
function Screen() {
  useEffect(() => mounted(), []);
  return <p>Écran protégé</p>;
}

// Comme dans le routeur : le bandeau accompagne l'écran protégé.
function renderRoutes() {
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<RequireAccount />}>
          <Route
            path="/"
            element={
              <>
                <SessionExpiredBanner />
                <Screen />
              </>
            }
          />
        </Route>
        <Route path="/login" element={<p>Page de connexion</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const banner = 'Reconnecte-toi pour synchroniser.';

test('affiche le texte d’attente pendant la vérification', () => {
  state = { status: 'checking' };
  renderRoutes();

  expect(screen.getByRole('status').textContent).toBe('Ouverture de Frigolo…');
  expect(screen.queryByText('Écran protégé')).toBeNull();
});

test('renvoie vers la connexion sans compte', () => {
  state = { status: 'signed-out' };
  renderRoutes();

  expect(screen.getByText('Page de connexion')).toBeTruthy();
});

test.each(['unknown', 'active'] as const)('affiche l’écran sans bandeau (%s)', (session) => {
  state = { status: 'signed-in', account, session };
  renderRoutes();

  expect(screen.getByText('Écran protégé')).toBeTruthy();
  expect(screen.queryByText(banner)).toBeNull();
});

test('affiche l’écran et le bandeau quand la session a expiré', () => {
  state = { status: 'signed-in', account, session: 'expired' };
  renderRoutes();

  expect(screen.getByText('Écran protégé')).toBeTruthy();
  expect(screen.getByText(banner)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Se reconnecter' })).toBeTruthy();
});

test('garde l’écran monté quand l’état de la session change', () => {
  mounted.mockClear();
  state = { status: 'signed-in', account, session: 'unknown' };
  renderRoutes();

  for (const session of ['active', 'expired'] as const) {
    act(() => {
      state = { status: 'signed-in', account, session };
      for (const listener of listeners) listener();
    });
  }

  expect(screen.getByText(banner)).toBeTruthy();
  expect(mounted).toHaveBeenCalledOnce();
});
