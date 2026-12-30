import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { signOut } from '@/data/account';
import { settlePendingChanges } from '@/data/sync';
import { SignOut } from './SignOut';

vi.mock('@/data/account', () => ({ signOut: vi.fn() }));
vi.mock('@/data/sync', () => ({ settlePendingChanges: vi.fn() }));

const two = "2 modifications n'ont pas été envoyées. Elles seront perdues.";

beforeEach(() => {
  vi.mocked(settlePendingChanges).mockReset().mockResolvedValue(0);
  vi.mocked(signOut).mockReset().mockResolvedValue('signed-out');
  render(<SignOut accountId="ana" />);
});

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function click(name: string) {
  return userEvent.click(button(name));
}

test('sans rien en attente, se déconnecte directement', async () => {
  await click('Se déconnecter');

  expect(signOut).toHaveBeenCalledExactlyOnceWith('ana', 0);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('attend le dernier envoi avant de se déconnecter, et le dit', async () => {
  let startSending = () => {};
  let finish = (_count: number) => {};
  vi.mocked(settlePendingChanges).mockImplementation((onSending) => {
    startSending = onSending;
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  let leave = () => {};
  vi.mocked(signOut).mockReturnValue(
    new Promise((resolve) => {
      leave = () => resolve('unreachable');
    }),
  );

  await click('Se déconnecter');
  expect(button('Se déconnecter').disabled).toBe(true);
  // Il n'y a peut-être rien à envoyer.
  expect(screen.queryByRole('status')).toBeNull();

  act(() => startSending());
  expect(screen.getByRole('status').textContent).toBe('Envoi de tes modifications…');
  expect(button('Se déconnecter').disabled).toBe(true);
  expect(signOut).not.toHaveBeenCalled();

  finish(0);
  await vi.waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  expect(screen.queryByRole('status')).toBeNull();
  expect(button('Se déconnecter').disabled).toBe(true);
  leave();
  await screen.findByText(/^Il faut du réseau/);
});

test.each([
  { count: 1, message: "1 modification n'a pas été envoyée. Elle sera perdue." },
  { count: 2, message: two },
  {
    count: null,
    message: "Des modifications n'ont peut-être pas été envoyées. Elles seraient perdues.",
  },
])('demande avant de perdre ce qui attend ($count)', async ({ count, message }) => {
  vi.mocked(settlePendingChanges).mockResolvedValue(count);

  await click('Se déconnecter');

  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(signOut).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button('Annuler'));

  await click('Se déconnecter quand même');

  expect(signOut).toHaveBeenCalledExactlyOnceWith('ana', count);
});

describe('une modification refusée pendant le dernier envoi', () => {
  const refused =
    "Une modification n'a pas pu être enregistrée. Lis le message en haut de l'écran, puis déconnecte-toi.";

  /** Plus long que le temps où un second appui est ignoré. */
  const pause = () => new Promise((resolve) => setTimeout(resolve, 550));

  test('arrête la déconnexion, le dit et rend le focus ; un second appui déconnecte', async () => {
    let finish = (_result: 'refused') => {};
    vi.mocked(settlePendingChanges).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await click('Se déconnecter');
    // Comme un navigateur : un bouton désactivé perd le focus.
    act(() => button('Se déconnecter').blur());

    await act(async () => finish('refused'));

    expect(screen.getByRole('alert').textContent).toBe(refused);
    expect(signOut).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Se déconnecter'));

    await pause();
    await click('Se déconnecter');
    expect(signOut).toHaveBeenCalledExactlyOnceWith('ana', 0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('un double appui ne déconnecte pas avant d’avoir pu lire le message', async () => {
    vi.mocked(settlePendingChanges).mockResolvedValueOnce('refused');

    await click('Se déconnecter');
    await screen.findByText(refused);
    await click('Se déconnecter');

    expect(settlePendingChanges).toHaveBeenCalledOnce();
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(refused);
  });
});

test('« Annuler » garde tout et rend le focus', async () => {
  vi.mocked(settlePendingChanges).mockResolvedValue(2);
  await click('Se déconnecter');

  await click('Annuler');

  expect(signOut).not.toHaveBeenCalled();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.activeElement).toBe(button('Se déconnecter'));
});

test('des modifications ajoutées entre-temps : redemande avec le nouveau nombre', async () => {
  vi.mocked(signOut).mockResolvedValueOnce({ pendingCount: 1 });
  vi.mocked(signOut).mockResolvedValueOnce({ pendingCount: 2 });

  await click('Se déconnecter');
  expect((await screen.findByRole('alert')).textContent).toMatch(/^1 modification /);
  await click('Se déconnecter quand même');

  expect(await screen.findByText(two)).toBeTruthy();
  expect(document.activeElement).toBe(button('Annuler'));
  await click('Se déconnecter quand même');
  expect(vi.mocked(signOut).mock.calls).toEqual([
    ['ana', 0],
    ['ana', 1],
    ['ana', 2],
  ]);
});

test.each([0, 2])('explique qu’il faut du réseau (%s en attente)', async (count) => {
  vi.mocked(settlePendingChanges).mockResolvedValue(count);
  vi.mocked(signOut).mockResolvedValue('unreachable');

  await click('Se déconnecter');
  if (count > 0) await click('Se déconnecter quand même');

  expect(await screen.findByText(/^Il faut du réseau/)).toBeTruthy();
  const retry = button(count > 0 ? 'Se déconnecter quand même' : 'Se déconnecter');
  expect(retry.disabled).toBe(false);
});
