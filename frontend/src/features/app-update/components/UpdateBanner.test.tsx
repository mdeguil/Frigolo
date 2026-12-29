import { useRegisterSW } from 'virtual:pwa-register/react';
import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { useIsUpdateOffered } from '../hooks/useIsUpdateOffered';
import { UpdateBanner } from './UpdateBanner';

vi.mock('virtual:pwa-register/react', () => ({ useRegisterSW: vi.fn() }));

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

test('fait savoir qu’il propose déjà de recharger', () => {
  const offered = renderHook(useIsUpdateOffered);
  expect(offered.result.current).toBe(false);
  mockRegistration({ needRefresh: true });

  const banner = render(<UpdateBanner />);
  offered.rerender();
  expect(offered.result.current).toBe(true);

  banner.unmount();
  offered.rerender();
  expect(offered.result.current).toBe(false);
});
