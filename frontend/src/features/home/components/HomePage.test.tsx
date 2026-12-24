import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { isDatabasePersistent } from '@/data/is-database-persistent';
import { recordOpening } from '../mutations';
import { getOpenCount } from '../queries';
import { HomePage } from './HomePage';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('@/data/is-database-persistent', () => ({ isDatabasePersistent: vi.fn() }));
vi.mock('../mutations', () => ({ recordOpening: vi.fn() }));
vi.mock('../queries', () => ({ getOpenCount: vi.fn() }));

beforeEach(() => {
  vi.mocked(recordOpening).mockResolvedValue();
  vi.mocked(getOpenCount).mockResolvedValue(3);
  vi.mocked(isDatabasePersistent).mockReturnValue(true);
});

test("affiche que la base s'ouvre, puis qu'elle est prête", async () => {
  render(<HomePage />);

  expect(screen.getByText('Ouverture de la base locale…')).toBeTruthy();
  expect(await screen.findByText('Base locale prête')).toBeTruthy();
  expect(screen.getByText('3')).toBeTruthy();
  expect(screen.queryByText(/ne garde pas les données/)).toBeNull();
});

test('prévient quand la base locale ne survivra pas à la fermeture', async () => {
  vi.mocked(isDatabasePersistent).mockReturnValue(false);

  render(<HomePage />);

  expect(await screen.findByText(/ne garde pas les données/)).toBeTruthy();
});

test("affiche l'erreur quand la base locale ne s'ouvre pas", async () => {
  vi.mocked(recordOpening).mockRejectedValue(new Error('OPFS indisponible'));

  render(<HomePage />);

  expect((await screen.findByRole('alert')).textContent).toContain('OPFS indisponible');
  expect(screen.queryByText('Base locale prête')).toBeNull();
});
