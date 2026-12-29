import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { confirmAccountSwitch, signInWithGoogle } from '@/data/account';
import { AccountSwitchPage } from './AccountSwitchPage';

vi.mock('@/data/account', () => ({
  confirmAccountSwitch: vi.fn(),
  signInWithGoogle: vi.fn(),
}));

const ana = { id: '1', name: 'Ana', email: 'ana@example.com' };
const ben = { id: '2', name: 'Ben', email: 'ben@example.com' };

beforeEach(() => {
  vi.mocked(confirmAccountSwitch).mockReset().mockResolvedValue('done');
  vi.mocked(signInWithGoogle).mockReset().mockResolvedValue('redirecting');
});

function renderPage(pendingCount: number | null) {
  render(
    <MemoryRouter initialEntries={['/account']}>
      <AccountSwitchPage account={ana} next={ben} pendingCount={pendingCount} />
    </MemoryRouter>,
  );
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

test.each([
  [1, "1 modification d'Ana n'a pas été envoyée.", "L'abandonner"],
  [2, "2 modifications d'Ana n'ont pas été envoyées.", 'Les abandonner'],
  [null, "Des modifications d'Ana n'ont peut-être pas été envoyées.", 'Les abandonner'],
])('dit ce qui attend (%s)', (pendingCount, message, abandon) => {
  renderPage(pendingCount);

  expect(screen.getByRole('alert').textContent).toBe(message);
  expect(button(`${abandon} et continuer avec Ben`)).toBeTruthy();
  // Deux comptes d'une même personne ont le même nom.
  expect(screen.getByText('Tu passes de ana@example.com à ben@example.com.')).toBeTruthy();
});

test('revient au premier compte par Google, sans rien abandonner', async () => {
  renderPage(2);

  await userEvent.click(button("Revenir au compte d'Ana"));

  expect(signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/account', 'ana@example.com');
  expect(confirmAccountSwitch).not.toHaveBeenCalled();
  expect(button("Revenir au compte d'Ana").disabled).toBe(true);
  expect(button('Les abandonner et continuer avec Ben').disabled).toBe(true);
});

test('explique qu’il faut du réseau pour revenir', async () => {
  vi.mocked(signInWithGoogle).mockResolvedValue('unreachable');
  renderPage(2);

  await userEvent.click(button("Revenir au compte d'Ana"));

  expect((await screen.findByText(/Il faut du réseau/)).textContent).toBe(
    'Il faut du réseau pour continuer. Réessaie une fois connecté.',
  );
  expect(button('Les abandonner et continuer avec Ben').disabled).toBe(false);
});

test('abandonne les modifications sur demande', async () => {
  renderPage(2);

  await userEvent.click(button('Les abandonner et continuer avec Ben'));

  expect(confirmAccountSwitch).toHaveBeenCalledOnce();
  expect(signInWithGoogle).not.toHaveBeenCalled();
});

test('dit que rien n’a été effacé quand la base ne répond pas', async () => {
  vi.mocked(confirmAccountSwitch).mockResolvedValue('blocked');
  renderPage(2);

  await userEvent.click(button('Les abandonner et continuer avec Ben'));

  expect(await screen.findByText(/^Rien n'a été effacé/)).toBeTruthy();
  expect(button('Les abandonner et continuer avec Ben').disabled).toBe(false);
});

test('attend la réponse avant de proposer autre chose, puis explique qu’il faut du réseau', async () => {
  let finish = (_result: 'unreachable') => {};
  vi.mocked(confirmAccountSwitch).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  renderPage(2);
  const abandon = button('Les abandonner et continuer avec Ben');

  await userEvent.click(abandon);
  expect(abandon.disabled).toBe(true);
  expect(button("Revenir au compte d'Ana").disabled).toBe(true);

  await act(async () => finish('unreachable'));
  expect(screen.getByText(/Il faut du réseau/)).toBeTruthy();
  expect(abandon.disabled).toBe(false);
});
