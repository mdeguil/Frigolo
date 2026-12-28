import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteAccount, getAccountState, signInWithGoogle, signOut } from '@/data/account';
import { AccountPage } from './AccountPage';

vi.mock('@/data/account', () => ({
  getAccountState: vi.fn(),
  subscribeToAccount: vi.fn(() => () => {}),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(),
  deleteAccount: vi.fn(),
}));

const signedIn = {
  status: 'signed-in',
  account: { id: '1', name: 'Ana Exemple', email: 'ana@example.com' },
  session: 'active',
} as const;
const offline = 'Il faut du réseau pour continuer. Réessaie une fois connecté.';
const warning = 'Ton compte et toutes tes listes seront effacés définitivement.';

beforeEach(() => {
  vi.mocked(getAccountState).mockReturnValue(signedIn);
  vi.mocked(signInWithGoogle).mockReset().mockResolvedValue('redirecting');
  vi.mocked(signOut).mockReset().mockResolvedValue('signed-out');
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

test('affiche le nom et l’email', () => {
  expect(screen.getByText('Ana Exemple')).toBeTruthy();
  expect(screen.getByText('ana@example.com')).toBeTruthy();
});

test('se déconnecte', async () => {
  await click('Se déconnecter');

  expect(signOut).toHaveBeenCalledOnce();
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

  expect(deleteAccount).toHaveBeenCalledOnce();
});

test('« Annuler » ne supprime rien et rend le focus', async () => {
  await click('Supprimer mon compte');

  await click('Annuler');

  expect(deleteAccount).not.toHaveBeenCalled();
  expect(screen.queryByText(warning)).toBeNull();
  expect(document.activeElement).toBe(button('Supprimer mon compte'));
});

test('explique qu’il faut du réseau pour supprimer', async () => {
  vi.mocked(deleteAccount).mockResolvedValue('unreachable');
  await click('Supprimer mon compte');

  await click('Supprimer définitivement');

  expect((await screen.findByRole('alert')).textContent).toBe(offline);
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

  expect(signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/account');
});
