import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useSettled } from './useSettled';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function show(first: string | undefined, initial?: string) {
  const view = renderHook(({ value }) => useSettled(value, initial), {
    initialProps: { value: first },
  });
  const change = (value: string | undefined) => view.rerender({ value });
  return { view, change };
}

function wait(delay: number) {
  return act(() => vi.advanceTimersByTimeAsync(delay));
}

test('montre le premier état tout de suite, même après une attente', () => {
  expect(show('a').view.result.current).toBe('a');

  const { view, change } = show(undefined);
  change('b');

  expect(view.result.current).toBe('b');
});

test('ne montre un nouvel état que s’il dure 1 s', async () => {
  const { view, change } = show('a');

  change('b');
  await wait(999);
  expect(view.result.current).toBe('a');
  await wait(1);
  expect(view.result.current).toBe('b');
});

test('ignore un état passager, et compte la seconde depuis le dernier changement', async () => {
  const { view, change } = show('a');

  change('b');
  await wait(600);
  change('a');
  await wait(2_000);
  expect(view.result.current).toBe('a');

  change('b');
  await wait(600);
  change('c');
  await wait(600);
  expect(view.result.current).toBe('a');
  await wait(400);
  expect(view.result.current).toBe('c');
});

test('part de l’état donné, et non de la première valeur', async () => {
  const { view } = show('b', 'a');

  expect(view.result.current).toBe('a');
  await wait(1_000);
  expect(view.result.current).toBe('b');
});
