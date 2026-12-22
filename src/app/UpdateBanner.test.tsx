import { useRegisterSW } from 'virtual:pwa-register/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { UpdateBanner } from './UpdateBanner';

vi.mock('virtual:pwa-register/react', () => ({ useRegisterSW: vi.fn() }));

afterEach(cleanup);

function mockRegistration({ needRefresh }: { needRefresh: boolean }) {
  const updateServiceWorker = vi.fn();
  vi.mocked(useRegisterSW).mockReturnValue({
    needRefresh: [needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker,
  });
  return updateServiceWorker;
}

test("n'affiche rien quand l'app est à jour", () => {
  mockRegistration({ needRefresh: false });

  render(<UpdateBanner />);

  expect(screen.queryByText('Nouvelle version disponible')).toBeNull();
});

test('propose de recharger, puis applique la nouvelle version', async () => {
  const updateServiceWorker = mockRegistration({ needRefresh: true });

  render(<UpdateBanner />);
  expect(screen.getByText('Nouvelle version disponible')).toBeTruthy();
  expect(updateServiceWorker).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', { name: 'Recharger' }));

  expect(updateServiceWorker).toHaveBeenCalledOnce();
});
