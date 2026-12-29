import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  type DeletionResult,
  deleteAccount,
  getAccountState,
  signInWithGoogle,
  signOut,
  subscribeToAccount,
} from '@/data/account';
import { settlePendingChanges } from '@/data/sync';
import { AccountPage } from './AccountPage';

vi.mock('@/data/account', () => ({
  getAccountState: vi.fn(),
  subscribeToAccount: vi.fn(() => () => {}),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock('@/data/sync', () => ({ settlePendingChanges: vi.fn() }));

const signedIn = {
  status: 'signed-in',
  account: { id: '1', name: 'Ana Exemple', email: 'ana@example.com' },
  session: 'active',
  databaseKey: 1,
} as const;
const ben = { id: '2', name: 'Ben Exemple', email: 'ben@example.com' };
const offline = 'Il faut du réseau pour continuer. Réessaie une fois connecté.';
const warning =
  "Ton compte et toutes tes listes seront effacés définitivement, du serveur et de cet appareil. Un autre appareil où tu es connecté garde sa copie jusqu'à la prochaine connexion.";

beforeEach(() => {
  vi.mocked(getAccountState).mockReturnValue(signedIn);
  vi.mocked(subscribeToAccount).mockClear();
  vi.mocked(signInWithGoogle).mockReset().mockResolvedValue('redirecting');
  vi.mocked(signOut).mockReset().mockResolvedValue('signed-out');
  vi.mocked(settlePendingChanges).mockReset().mockResolvedValue(0);
  vi.mocked(deleteAccount).mockReset().mockResolvedValue('deleted');
  render(
    <MemoryRouter>
      <AccountPage />
    </MemoryRouter>,
  );
});

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function click(name: string) {
  return userEvent.click(button(name));
}

/** Ben s'est connecté dans un autre onglet : `@/data/account` prévient cette page. */
function switchToBen() {
  vi.mocked(getAccountState).mockReturnValue({ ...signedIn, account: ben });
  act(() => {
    for (const [listener] of vi.mocked(subscribeToAccount).mock.calls) listener();
  });
}

test('affiche le nom et l’email', () => {
  expect(screen.getByText('Ana Exemple')).toBeTruthy();
  expect(screen.getByText('ana@example.com')).toBeTruthy();
});

test('se déconnecte', async () => {
  await click('Se déconnecter');

  expect(signOut).toHaveBeenCalledExactlyOnceWith('1', 0);
});

test('explique qu’il faut du réseau pour se déconnecter', async () => {
  vi.mocked(signOut).mockResolvedValue('unreachable');

  await click('Se déconnecter');

  expect((await screen.findByRole('alert')).textContent).toBe(offline);
  expect(button('Se déconnecter').disabled).toBe(false);
});

test('ne supprime qu’après confirmation', async () => {
  await click('Supprimer mon compte');
  expect(screen.getByText(warning)).toBeTruthy();
  expect(deleteAccount).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button('Annuler'));

  await click('Supprimer définitivement');

  expect(deleteAccount).toHaveBeenCalledExactlyOnceWith('1');
});

test('« Annuler » ne supprime rien et rend le focus', async () => {
  await click('Supprimer mon compte');

  await click('Annuler');

  expect(deleteAccount).not.toHaveBeenCalled();
  expect(screen.queryByText(warning)).toBeNull();
  expect(document.activeElement).toBe(button('Supprimer mon compte'));
});

test.each([
  ['unreachable', offline],
  ['unconfirmed', 'Impossible de savoir si ton compte a été effacé. Réessaie avec du réseau.'],
] as const)('explique une suppression qui n’aboutit pas (%s)', async (result, message) => {
  vi.mocked(deleteAccount).mockResolvedValue(result);
  await click('Supprimer mon compte');

  await click('Supprimer définitivement');

  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(button('Supprimer définitivement').disabled).toBe(false);
  expect(document.activeElement).toBe(button('Annuler'));
});

test('demande de se reconnecter quand la connexion est trop ancienne', async () => {
  vi.mocked(deleteAccount).mockResolvedValue('recent-sign-in-required');
  await click('Supprimer mon compte');

  await click('Supprimer définitivement');

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Par sécurité, reconnecte-toi avant de supprimer ton compte.',
  );
  expect(document.activeElement).toBe(button('Se reconnecter'));

  await click('Se reconnecter');

  expect(signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/account', undefined);
});

test('ne supprime pas le compte arrivé pendant la confirmation', async () => {
  vi.mocked(deleteAccount).mockResolvedValue('account-changed');
  await click('Supprimer mon compte');
  switchToBen();
  expect(screen.getByText('Ben Exemple')).toBeTruthy();

  await click('Supprimer définitivement');

  expect(deleteAccount).toHaveBeenCalledExactlyOnceWith('1');
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Le compte connecté a changé. Vérifie le nom affiché avant de recommencer.',
  );
  expect(screen.queryByText(warning)).toBeNull();
  expect(document.activeElement).toBe(button('Supprimer mon compte'));

  // Recommencer porte sur le compte maintenant affiché.
  await click('Supprimer mon compte');
  expect(screen.queryByRole('alert')).toBeNull();
  await click('Supprimer définitivement');

  expect(deleteAccount).toHaveBeenLastCalledWith('2');
});

test('referme la confirmation si un autre compte arrive pendant la suppression', async () => {
  let finish = (_result: DeletionResult) => {};
  vi.mocked(deleteAccount).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await click('Supprimer mon compte');
  await click('Supprimer définitivement');
  switchToBen();

  await act(async () => finish('deleted'));

  expect(screen.queryByText(warning)).toBeNull();
  expect(button('Supprimer mon compte').disabled).toBe(false);
});
