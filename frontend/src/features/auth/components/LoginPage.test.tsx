import { render, screen } from '@testing-library/react';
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

  expect(signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/');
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

test('renvoie vers l’accueil quand le compte est actif', () => {
  vi.mocked(getAccountState).mockReturnValue({ status: 'signed-in', account, session: 'active' });
  renderAt('/login');

  expect(screen.getByText('Accueil protégé')).toBeTruthy();
});

test.each(['unknown', 'expired'] as const)('reste affichée avec une session %s', (session) => {
  vi.mocked(getAccountState).mockReturnValue({ status: 'signed-in', account, session });
  renderAt('/login');

  expect(button()).toBeTruthy();
});
