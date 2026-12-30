import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Item } from '../queries';
import { usePlacement } from './usePlacement';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const item = (id: string, inCart = false): Item => ({
  id,
  name: id,
  quantity: '',
  inCart,
  pending: false,
});

function show(first: Item[], heldId?: string) {
  const view = renderHook(
    ({ items, held }: { items: Item[]; held: string | undefined }) => usePlacement(items, held),
    { initialProps: { items: first, held: heldId } },
  );
  let current = { items: first, held: heldId };
  const change = (next: Partial<typeof current>) => {
    current = { ...current, ...next };
    view.rerender(current);
  };
  const places = () => {
    const { toTake, inCart } = view.result.current;
    return [toTake, inCart].map((group) => group.map(({ id }) => id).join(' '));
  };
  return { change, places, view };
}

const wait = (delay: number) => act(() => vi.advanceTimersByTimeAsync(delay));

test('place les premiers articles tout de suite, dans leur ordre', () => {
  const { places } = show([item('lait'), item('œufs', true), item('pain'), item('sel', true)]);

  expect(places()).toEqual(['lait pain', 'œufs sel']);
});

test('un article coché garde sa place 1 s, puis passe dans le panier', async () => {
  const { change, places, view } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  // Coché tout de suite, mais à la même place.
  expect(view.result.current.toTake[0]?.inCart).toBe(true);
  await wait(999);
  expect(places()).toEqual(['lait pain', '']);
  await wait(1);
  expect(places()).toEqual(['pain', 'lait']);

  change({ items: [item('lait'), item('pain')] });
  await wait(999);
  expect(places()).toEqual(['pain', 'lait']);
  await wait(1);
  expect(places()).toEqual(['lait pain', '']);
});

test('un autre cochage relance l’attente de tous', async () => {
  const { change, places } = show([item('lait'), item('pain'), item('sel')]);

  change({ items: [item('lait', true), item('pain'), item('sel')] });
  await wait(900);
  change({ items: [item('lait', true), item('pain', true), item('sel')] });
  await wait(999);
  expect(places()).toEqual(['lait pain sel', '']);
  await wait(1);
  expect(places()).toEqual(['sel', 'lait pain']);
});

test('coché puis décoché dans la seconde, un article ne bouge pas', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  await wait(500);
  change({ items: [item('lait'), item('pain')] });
  await wait(5_000);

  expect(places()).toEqual(['lait pain', '']);
});

test('un nouvel article prend sa place tout de suite, sans relancer l’attente', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  await wait(600);
  change({ items: [item('lait', true), item('pain'), item('sel'), item('œufs', true)] });
  expect(places()).toEqual(['lait pain sel', 'œufs']);
  await wait(400);

  expect(places()).toEqual(['pain sel', 'lait œufs']);
});

test('une relecture sans cochage ne relance pas l’attente', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  await wait(600);
  change({ items: [{ ...item('lait', true), pending: true }, item('pain')] });
  await wait(400);

  expect(places()).toEqual(['pain', 'lait']);
});

test('un article supprimé part tout de suite, et son retour vaut un nouvel article', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  change({ items: [item('pain')] });
  expect(places()).toEqual(['pain', '']);

  change({ items: [item('lait', true), item('pain')] });
  expect(places()).toEqual(['pain', 'lait']);
});

test('un article en cours de modification garde sa place, pas les autres', async () => {
  const { change, places } = show([item('lait'), item('pain'), item('sel')], 'lait');

  change({ items: [item('lait', true), item('pain', true), item('sel')] });
  await wait(5_000);
  expect(places()).toEqual(['lait sel', 'pain']);

  // Une fois modifié, il suit après la même seconde.
  change({ held: undefined });
  await wait(999);
  expect(places()).toEqual(['lait sel', 'pain']);
  await wait(1);
  expect(places()).toEqual(['sel', 'lait pain']);
});

test('rien ne bouge pendant un appui', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  await wait(950);
  document.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
  await wait(5_000);
  expect(places()).toEqual(['lait pain', '']);

  document.dispatchEvent(new PointerEvent('pointerup'));
  await wait(999);
  expect(places()).toEqual(['lait pain', '']);
  await wait(1);
  expect(places()).toEqual(['pain', 'lait']);

  // Un appui devenu défilement ne se relâche pas : il est annulé.
  change({ items: [item('lait'), item('pain')] });
  document.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
  document.dispatchEvent(new PointerEvent('pointercancel'));
  await wait(1_000);
  expect(places()).toEqual(['lait pain', '']);
});

test('un clic droit n’arrête pas l’attente : son menu peut avaler la fin de l’appui', async () => {
  const { change, places } = show([item('lait'), item('pain')]);

  change({ items: [item('lait', true), item('pain')] });
  await wait(500);
  document.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }));
  await wait(500);

  expect(places()).toEqual(['pain', 'lait']);
});
