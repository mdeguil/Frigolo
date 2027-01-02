import { useRegisterSW } from 'virtual:pwa-register/react';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';

const opened = vi.hoisted(() => vi.fn());

vi.mock('virtual:pwa-register/react', () => ({ useRegisterSW: vi.fn() }));
// Sans JSX : une fabrique passe avant les imports du fichier.
vi.mock('./router', async () => {
  const { createElement } = await import('react');
  const { createMemoryRouter } = await import('react-router');
  const element = createElement('button', { type: 'button', onClick: opened }, 'Écran');
  return { router: createMemoryRouter([{ path: '/', element }]) };
});

const update = vi.fn();

beforeEach(() => {
  opened.mockReset();
  update.mockReset();
  vi.mocked(useRegisterSW).mockReturnValue({
    needRefresh: [true, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: update,
  });
});

/** Toujours au même endroit, comme un doigt. */
function tap(name: string) {
  const at = { bubbles: true, cancelable: true, clientX: 300, clientY: 100, detail: 1 };
  const button = screen.getByRole('button', { name });
  act(() => void button.dispatchEvent(new MouseEvent('click', at)));
}

test('ignore un second appui au même endroit, sur l’écran', () => {
  render(<App />);

  tap('Écran');
  tap('Écran');

  expect(opened).toHaveBeenCalledOnce();
});

test('un double appui sur un bandeau n’atteint pas l’écran monté à sa place', () => {
  render(<App />);

  tap('Recharger');
  tap('Écran');

  expect(update).toHaveBeenCalledOnce();
  expect(opened).not.toHaveBeenCalled();
});
