import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { checkLocalDatabase } from '@/data/check-local-database';
import { HomePage } from './HomePage';

// Le mock remplace tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('@/data/check-local-database', () => ({ checkLocalDatabase: vi.fn() }));

afterEach(cleanup);

test('affiche que la base locale est prête', async () => {
  vi.mocked(checkLocalDatabase).mockResolvedValue({ openCount: 3, persistent: true });

  render(<HomePage />);

  expect(await screen.findByText('Base locale prête')).toBeTruthy();
  expect(screen.getByText('3')).toBeTruthy();
  expect(screen.queryByText(/ne garde pas les données/)).toBeNull();
});

test('prévient quand la base locale ne survivra pas à la fermeture', async () => {
  vi.mocked(checkLocalDatabase).mockResolvedValue({ openCount: 1, persistent: false });

  render(<HomePage />);

  expect(await screen.findByText(/ne garde pas les données/)).toBeTruthy();
});

test("affiche l'erreur quand la base locale ne s'ouvre pas", async () => {
  vi.mocked(checkLocalDatabase).mockRejectedValue(new Error('OPFS indisponible'));

  render(<HomePage />);

  expect((await screen.findByRole('alert')).textContent).toContain('OPFS indisponible');
  expect(screen.queryByText('Base locale prête')).toBeNull();
});
