// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
import { reloadApp, useIsUpdateOffered } from '@/features/app-update';
import { getSyncStatus } from '../queries';
import { SyncStatus } from './SyncStatus';

vi.mock('../queries', () => ({ getSyncStatus: vi.fn() }));
vi.mock('@/features/app-update', () => ({ reloadApp: vi.fn(), useIsUpdateOffered: vi.fn() }));

type Status = Awaited<ReturnType<typeof getSyncStatus>>;

beforeEach(() => {
  vi.mocked(reloadApp).mockReset();
  vi.mocked(useIsUpdateOffered).mockReturnValue(false);
});

afterEach(async () => {
  await eraseLocalDatabase('ana', NO_LIMIT);
});

/** `change` écrit dans la base, comme le moteur : la lecture simulée se relance. */
async function show(first: Status | 'unreadable') {
  const db = openLocalDatabase('ana');
  let current = first;
  vi.mocked(getSyncStatus).mockImplementation(async () => {
    await db.lists.count();
    if (current === 'unreadable') throw new Error('base illisible');
    return current;
  });
  render(<SyncStatus />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  return async function change(next: Status) {
    current = next;
    await act(async () => {
      const id = crypto.randomUUID();
      await db.lists.add({ id, name: 'x', createdAt: '', deletedAt: null, version: 0 });
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  };
}

function text() {
  return screen.getByRole('status').textContent;
}

test('montre l’état tout de suite, puis seulement un nouvel état qui dure', async () => {
  const change = await show({ link: 'idle', pending: 0 });
  expect(text()).toBe('À jour');
  expect(screen.queryByRole('button')).toBeNull();

  await change({ link: 'syncing', pending: 0 });
  expect(text()).toBe('À jour');

  await change({ link: 'unreachable', pending: 1 });
  await waitFor(() => expect(text()).toBe('Hors ligne · 1 modification en attente'), {
    timeout: 2_000,
  });
});

test('un nombre qui change sans cesse finit par s’afficher, puis se suit', async () => {
  const change = await show({ link: 'idle', pending: 0 });

  // Une écriture toutes les 400 ms : le texte n'est jamais le même pendant 1 s.
  for (let pending = 1; pending <= 4; pending += 1) {
    await change({ link: 'idle', pending });
    await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
  }
  expect(text()).toBe('4 modifications en attente');

  await change({ link: 'idle', pending: 5 });
  expect(text()).toBe('5 modifications en attente');

  // Tout est parti : « À jour » attend sa seconde, comme tout nouvel état.
  await change({ link: 'idle', pending: 0 });
  expect(text()).toBe('5 modifications en attente');
  await waitFor(() => expect(text()).toBe('À jour'), { timeout: 2_000 });
});

test('quand la base ne se lit pas, ne dit rien', async () => {
  await show('unreadable');

  expect(text()).toBe('');
  expect(screen.queryByRole('button')).toBeNull();
});

test('propose de recharger quand il faut une mise à jour', async () => {
  await show({ link: 'update-required', pending: 0 });
  expect(text()).toBe('Mise à jour nécessaire');

  await userEvent.click(screen.getByRole('button', { name: 'Recharger' }));

  expect(reloadApp).toHaveBeenCalledOnce();
});

test('laisse le bouton au bandeau de mise à jour quand il est affiché', async () => {
  vi.mocked(useIsUpdateOffered).mockReturnValue(true);

  await show({ link: 'update-required', pending: 0 });

  expect(text()).toBe('Mise à jour nécessaire');
  expect(screen.queryByRole('button')).toBeNull();
});
