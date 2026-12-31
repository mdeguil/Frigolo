import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSteady } from './useSteady';

let place = { x: 0, y: 0 };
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
  render(<Screen />);
  vi.spyOn(screen.getByRole('button'), 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(place.x, place.y, 100, 48),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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
