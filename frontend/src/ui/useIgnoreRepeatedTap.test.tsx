import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useIgnoreRepeatedTap } from './useIgnoreRepeatedTap';

let now = 0;
const clicked = vi.fn();

const record = (event: Event) => clicked((event.target as Element).tagName);

function Screen() {
  return (
    <div {...useIgnoreRepeatedTap()}>
      <button type="button">Bouton</button>
      <label htmlFor="case">
        <span>Lait</span>
      </label>
      <input type="checkbox" id="case" />
      {/* La case dans son étiquette. */}
      <label>
        <input type="checkbox" aria-label="Pain" />
        <span>Pain</span>
      </label>
    </div>
  );
}

beforeEach(() => {
  now = 10_000;
  clicked.mockReset();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  render(<Screen />);
  // Au-dessus de React : un appui arrêté n'arrive pas jusqu'au document.
  document.addEventListener('click', record);
});

afterEach(() => {
  document.removeEventListener('click', record);
  vi.restoreAllMocks();
});

/** Un clic de souris ou de doigt. Rend `false` s'il a été arrêté. */
function tap(element: Element, x = 100, y = 100, detail = 1) {
  return fireEvent(element, createEvent.click(element, { clientX: x, clientY: y, detail }));
}

const button = () => screen.getByRole('button');

test('ignore un second appui au même endroit en moins de 500 ms', () => {
  expect(tap(button())).toBe(true);
  now += 499;

  expect(tap(button(), 116, 116)).toBe(false);

  expect(clicked).toHaveBeenCalledOnce();
});

test('un double appui de Chromium, `detail` à 2, est ignoré aussi', () => {
  tap(button());

  expect(tap(button(), 100, 100, 2)).toBe(false);
});

test('accepte le même endroit après 500 ms', () => {
  tap(button());
  now += 500;

  expect(tap(button())).toBe(true);
  expect(clicked).toHaveBeenCalledTimes(2);
});

test('un appui ignoré ne repousse pas le suivant', () => {
  tap(button());
  now += 300;
  tap(button());
  now += 300;

  expect(tap(button())).toBe(true);
});

test.each([
  [125, 100],
  [100, 125],
  [118, 118],
])('accepte un autre endroit, à plus de 24 px (%i, %i)', (x, y) => {
  tap(button());

  expect(tap(button(), x, y)).toBe(true);
  expect(clicked).toHaveBeenCalledTimes(2);
});

test('laisse passer le clavier, qui n’a pas de position', () => {
  tap(button(), 0, 0, 0);
  tap(button(), 0, 0, 0);
  tap(button(), 0, 0);

  expect(clicked).toHaveBeenCalledTimes(3);
});

test('un appui sur une étiquette et le clic qu’il envoie à la case ne comptent qu’une fois', () => {
  // jsdom envoie lui-même le clic à la case, sans la position de l'appui ; Chromium la lui donne :
  // c'est ce que rejoue le second essai.
  const label = screen.getByText('Lait');
  tap(label);
  now += 600;
  clicked.mockReset();

  const chromium = createEvent.click(label, { clientX: 5, clientY: 5, detail: 1 });
  chromium.preventDefault(); // sans le clic automatique de jsdom
  fireEvent(label, chromium);
  expect(tap(screen.getByRole('checkbox', { name: 'Lait' }), 5, 5)).toBe(true);
  expect(clicked.mock.calls).toEqual([['SPAN'], ['INPUT']]);

  // Un appui de plus sur la case, lui, est ignoré.
  expect(tap(screen.getByRole('checkbox', { name: 'Lait' }), 5, 5)).toBe(false);
});

test('un second appui sur une étiquette ne change pas la case', () => {
  const label = screen.getByText('Lait');
  tap(label);
  tap(label);

  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Lait' }).checked).toBe(true);
});

const bread = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Pain' });

test.each([
  ['la case', () => bread()],
  ['le texte', () => screen.getByText('Pain')],
])('case dans son étiquette : un appui sur %s la coche une fois, un double aussi', (_, target) => {
  tap(target());
  expect(bread().checked).toBe(true);

  tap(target());

  expect(bread().checked).toBe(true);
});

test('après un clic relayé sans `detail` (WebKit), un appui sur la case à côté est ignoré', () => {
  const label = screen.getByText('Lait');
  const first = createEvent.click(label, { clientX: 100, clientY: 100, detail: 1 });
  first.preventDefault(); // sans le clic automatique de jsdom
  fireEvent(label, first);
  const box = screen.getByRole('checkbox', { name: 'Lait' });
  tap(box, 100, 100, 0);

  expect(tap(box, 119, 100)).toBe(false);
});
