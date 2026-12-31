import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSteady } from './useSteady';

let place = { x: 0, y: 0 };
/** La partie de la page que l'écran montre. Absente de jsdom. */
let shown = { offsetLeft: 0, offsetTop: 0, scale: 1 };
let isSteady = () => false;

function Screen() {
  const button = useRef<HTMLButtonElement>(null);
  isSteady = useSteady(button);
  return (
    <button type="button" ref={button}>
      Supprimer
    </button>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  place = { x: 20, y: 100 };
  shown = { offsetLeft: 0, offsetTop: 0, scale: 1 };
  vi.stubGlobal('visualViewport', shown);
  render(<Screen />);
  vi.spyOn(screen.getByRole('button'), 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(place.x, place.y, 100, 48),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wait = (delay: number) => act(() => vi.advanceTimersByTimeAsync(delay));

test('un élément qui vient d’apparaître n’est pas encore posé', async () => {
  expect(isSteady()).toBe(false);
  await wait(450);
  expect(isSteady()).toBe(false);
  await wait(100);
  expect(isSteady()).toBe(true);
});

test.each([
  ['descendu', { x: 20, y: 101 }],
  ['décalé', { x: 21, y: 100 }],
])(
  '%s, il ne l’est plus pendant 500 ms, même s’il bouge juste avant la question',
  async (_, next) => {
    await wait(5_000);
    expect(isSteady()).toBe(true);

    place = next;
    expect(isSteady()).toBe(false);
    await wait(450);
    expect(isSteady()).toBe(false);
    await wait(100);
    expect(isSteady()).toBe(true);
  },
);

test('parti puis revenu entre deux questions, il a bougé', async () => {
  await wait(5_000);
  place = { x: 20, y: 160 };
  await wait(50);
  place = { x: 20, y: 100 };
  await wait(50);

  expect(isSteady()).toBe(false);
});

// Le clavier du téléphone pousse l'écran, ou la personne agrandit la page : l'élément n'a pas bougé dans celle-ci.
test.each([
  ['poussé vers le haut', { offsetTop: 100 }],
  ['poussé sur le côté', { offsetLeft: 100 }],
  ['agrandi', { scale: 1.5 }],
])('l’écran %s, l’élément n’est plus posé pendant 500 ms', async (_, change) => {
  await wait(5_000);
  expect(isSteady()).toBe(true);

  Object.assign(shown, change);
  expect(isSteady()).toBe(false);
  await wait(450);
  expect(isSteady()).toBe(false);
  await wait(100);
  expect(isSteady()).toBe(true);
});

test('la page descend autant que l’écran : l’élément n’a pas bougé sous le doigt', async () => {
  await wait(5_000);

  place = { x: 20, y: 160 };
  shown.offsetTop = 60;

  expect(isSteady()).toBe(true);
});

test('un élément parti n’est plus surveillé', async () => {
  await wait(1_000);

  cleanup();

  expect(vi.getTimerCount()).toBe(0);
});
