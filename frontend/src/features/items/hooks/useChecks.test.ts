import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setInCart } from '../mutations';
import type { Item } from '../queries';
import { useChecks } from './useChecks';

vi.mock('../mutations', () => ({ setInCart: vi.fn() }));

const onFailedChange = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  onFailedChange.mockReset();
  vi.mocked(setInCart).mockReset().mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

const milk: Item = { id: 'lait', name: 'Lait', quantity: '', inCart: false, pending: false };

function show() {
  const view = renderHook(({ items }) => useChecks(items, onFailedChange), {
    initialProps: { items: [milk] },
  });
  return {
    isInCart: () => view.result.current.items[0]?.inCart,
    check: (inCart: boolean) => act(async () => void view.result.current.check(milk.id, inCart)),
    save: (inCart: boolean) => view.rerender({ items: [{ ...milk, inCart }] }),
  };
}

const wait = (delay: number) => act(() => vi.advanceTimersByTimeAsync(delay));

test('la fin d’un premier appui n’efface pas le suivant', async () => {
  const { isInCart, check, save } = show();
  await check(true);
  save(true);
  await wait(900);

  // Son écriture est lente : la base dit encore « dans le panier ».
  vi.mocked(setInCart).mockReturnValue(new Promise(() => {}));
  await check(false);
  await wait(5_000);

  expect(isInCart()).toBe(false);
});

test('l’échec d’un premier appui ne compte plus après un second', async () => {
  const { isInCart, check } = show();
  let fail = () => {};
  vi.mocked(setInCart).mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = () => reject(new Error('disque plein'));
    }),
  );
  await check(true);
  await check(false);
  await check(true);

  await act(async () => fail());

  expect(isInCart()).toBe(true);
  expect(onFailedChange).not.toHaveBeenCalledWith(true);
});
