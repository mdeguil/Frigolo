import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DangerButton } from './DangerButton';

const onPress = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  onPress.mockReset();
  render(<DangerButton onPress={onPress}>Supprimer</DangerButton>);
  await act(() => vi.advanceTimersByTimeAsync(600));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const button = () => screen.getByRole('button', { name: 'Supprimer' });

function tap() {
  fireEvent.pointerDown(button());
  fireEvent.click(button(), { detail: 1 });
}

test('un appui sur le bouton compte, et lui donne le focus sans défiler', () => {
  const focus = vi.spyOn(button(), 'focus');

  tap();

  expect(onPress).toHaveBeenCalledOnce();
  expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
});

test('un appui à côté, attiré par Chromium, ne compte pas', () => {
  vi.spyOn(document, 'elementFromPoint').mockReturnValueOnce(document.body);
  tap();
  expect(onPress).not.toHaveBeenCalled();

  // Un lecteur d'écran clique ensuite sans début d'appui.
  fireEvent.click(button(), { detail: 1 });
  expect(onPress).toHaveBeenCalledOnce();
});

test('un appui juste après un déplacement ne compte pas, le clavier si', () => {
  vi.spyOn(button(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 100, 48));

  tap();
  expect(onPress).not.toHaveBeenCalled();

  fireEvent.click(button(), { detail: 0 });
  expect(onPress).toHaveBeenCalledOnce();
});
