import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT } from '@/data/local-database';
import { account, failNextWrite, holdWrites, renderItems, settle } from '../render-items';

afterEach(async () => {
  vi.restoreAllMocks();
  await eraseLocalDatabase(account, NO_LIMIT);
});

const milk = { name: 'Lait' };
const eggs = { name: 'Œufs', inCart: true };
const flour = { name: 'Farine', inCart: true };
const tea = { name: 'Thé', inCart: true };
const deletedAt = '2026-12-30T12:00:00.000Z';

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const cartTitle = () => screen.queryByRole('heading', { level: 2 })?.textContent;
/** Sans les espaces insécables. */
const question = () => screen.queryByText(/C'est définitif/)?.textContent?.replace(/\s/g, ' ');
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

// Comme au clavier, qui ne vise pas un endroit.
const press = async (element: Element) => {
  fireEvent.click(element);
  await settle();
};

test('« Vider » n’apparaît qu’avec le panier', async () => {
  await renderItems([milk]);

  expect(screen.queryByRole('button', { name: 'Vider' })).toBeNull();
});

test('« Vider » demande d’abord, « Annuler » à droite avec le focus', async () => {
  const { readKept, scrollIntoView } = await renderItems([milk, eggs, flour, tea]);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  await press(button('Vider'));

  expect(question()).toBe("Supprimer les 3 articles du panier ? C'est définitif.");
  const cart = screen.getByRole('heading', { level: 2 }).closest('section');
  const names = within(cart as HTMLElement).getAllByRole('button', { name: /Vider|Annuler/ });
  expect(names.map(({ textContent }) => textContent)).toEqual(['Vider', 'Annuler']);
  expect(document.activeElement).toBe(button('Annuler'));
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  // Sous la barre d'ajout, la question ne se verrait pas.
  expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });

  await press(button('Annuler'));

  expect(question()).toBeUndefined();
  expect(document.activeElement).toBe(button('Vider'));
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  expect(await readKept()).toHaveLength(4);
});

test('« Vider » supprime les articles du panier, et le focus va au titre', async () => {
  const { readKept, readSent, onFocusLost } = await renderItems([milk, eggs, flour]);

  await press(button('Vider'));
  await press(button('Vider'));

  expect(await readKept()).toEqual(['Lait']);
  expect(await readSent()).toEqual([
    ['Œufs', { deletedAt: expect.any(String) }],
    ['Farine', { deletedAt: expect.any(String) }],
  ]);
  expect(cartTitle()).toBeUndefined();
  expect(onFocusLost).toHaveBeenCalledOnce();
});

test('un article mis dans le panier après la question reste, un article ressorti aussi', async () => {
  const { changeElsewhere, readKept, onFocusLost } = await renderItems([milk, eggs, flour, tea]);
  // Renoncer une première fois ne change pas la suite.
  await press(button('Vider'));
  await press(button('Annuler'));
  await press(button('Vider'));

  await changeElsewhere('Lait', { inCart: true });
  await settle(1_100);
  expect(cartTitle()).toBe('Dans le panier (4)');
  expect(question()).toContain('les 3 articles');

  // Ressorti, il n'est plus compté, même tant que sa ligne n'a pas bougé.
  fireEvent.click(box('Farine'));
  expect(question()).toContain('les 2 articles');
  // Remis dans le panier, il l'est après la question.
  await settle();
  fireEvent.click(box('Farine'));
  expect(question()).toContain('les 2 articles');
  await settle();

  const [confirm] = screen.getAllByRole('button', { name: 'Vider' });
  await press(confirm as HTMLElement);

  expect((await readKept()).sort()).toEqual(['Farine', 'Lait']);
  expect(cartTitle()).toBe('Dans le panier (2)');
  expect(question()).toBeUndefined();
  expect(onFocusLost).toHaveBeenCalledOnce();
});

test('un article coché à l’instant, encore dans « À prendre », n’est pas visé', async () => {
  const { readKept } = await renderItems([milk, eggs]);

  fireEvent.click(box('Lait'));
  fireEvent.click(button('Vider'));

  expect(question()).toBe("Supprimer l'article du panier ? C'est définitif.");
  await press(button('Vider'));
  expect(await readKept()).toEqual(['Lait']);
});

test('des articles supprimés ailleurs ne sont plus comptés ; à zéro, la question se ferme', async () => {
  const { changeElsewhere, onFocusLost } = await renderItems([milk, eggs, flour]);
  await press(button('Vider'));

  await changeElsewhere('Farine', { deletedAt });
  expect(question()).toBe("Supprimer l'article du panier ? C'est définitif.");
  await changeElsewhere('Lait', { inCart: true });
  await settle(1_100);

  await changeElsewhere('Œufs', { deletedAt });

  expect(question()).toBeUndefined();
  expect(cartTitle()).toBe('Dans le panier (1)');
  expect(onFocusLost).toHaveBeenCalledOnce();
  // La question ne revient pas avec un nouvel article.
  expect(button('Vider')).toBeTruthy();
});

test('le panier vidé ailleurs emporte la question, et le focus va au titre', async () => {
  const { changeElsewhere, onFocusLost } = await renderItems([milk, eggs]);
  await press(button('Vider'));

  await changeElsewhere('Œufs', { deletedAt });

  expect(cartTitle()).toBeUndefined();
  expect(onFocusLost).toHaveBeenCalledOnce();
});

test('la question qui part ne reprend pas le focus à une saisie', async () => {
  const { changeElsewhere, onFocusLost } = await renderItems([milk, eggs]);
  await press(button('Vider'));
  // Le panier reste, avec un article que la question ne vise pas.
  await changeElsewhere('Lait', { inCart: true });
  await settle(1_100);
  const field = screen.getByRole('textbox', { name: 'Nouvel article' });
  field.focus();

  await changeElsewhere('Œufs', { deletedAt });

  expect(question()).toBeUndefined();
  expect(document.activeElement).toBe(field);
  expect(onFocusLost).not.toHaveBeenCalled();
});

test('un échec le dit, garde la question et remet le focus sur « Annuler »', async () => {
  const { readKept } = await renderItems([milk, eggs]);
  await press(button('Vider'));
  failNextWrite();

  await press(button('Vider'));

  expect(screen.getByRole('alert').textContent).toBe("Le panier n'a pas été vidé.");
  expect(question()).toBeTruthy();
  expect(document.activeElement).toBe(button('Annuler'));
  expect(await readKept()).toEqual(['Lait', 'Œufs']);

  await press(button('Annuler'));
  expect(screen.queryByRole('alert')).toBeNull();

  await press(button('Vider'));
  await press(button('Vider'));
  expect(await readKept()).toEqual(['Lait']);
});

test('pendant la suppression, un second appui et « Annuler » sont sans effet', async () => {
  const { readKept, readSent } = await renderItems([milk, eggs]);
  await press(button('Vider'));
  const finish = holdWrites();

  await press(button('Vider'));
  await press(button('Vider'));
  await press(button('Annuler'));
  expect(question()).toBeTruthy();
  expect(navigator.locks.request).toHaveBeenCalledOnce();

  finish();
  await settle();
  expect(await readKept()).toEqual(['Lait']);
  expect(await readSent()).toHaveLength(1);
});

test('« Vider » ignore un appui juste après l’arrivée de la question', async () => {
  const { readKept } = await renderItems([milk, eggs]);
  const tap = () => {
    fireEvent.pointerDown(button('Vider'));
    fireEvent.click(button('Vider'), { detail: 1 });
  };
  tap();
  expect(question()).toBeTruthy();

  tap();
  await settle();
  expect(await readKept()).toEqual(['Lait', 'Œufs']);

  await settle(550);
  tap();
  await settle();
  expect(await readKept()).toEqual(['Lait']);
});

test('un appui refusé sur « Vider » laisse le focus sur « Annuler »', async () => {
  const { readKept } = await renderItems([milk, eggs]);
  await press(button('Vider'));

  await userEvent.click(button('Vider'));
  expect(document.activeElement).toBe(button('Annuler'));
  await userEvent.keyboard('{Enter}');
  await settle();

  expect(question()).toBeUndefined();
  expect(await readKept()).toEqual(['Lait', 'Œufs']);
});

test('un appui commencé dans le vide ne touche pas « Vider » arrivé dessous', async () => {
  await renderItems([milk, eggs]);

  fireEvent.pointerDown(document.body);
  fireEvent.click(button('Vider'), { detail: 1 });

  expect(question()).toBeUndefined();
});

test('un appui sur la question, attiré par Chromium vers l’article du dessous, ne le décoche pas', async () => {
  await renderItems([milk, eggs]);
  await press(button('Vider'));
  await settle(550);

  vi.spyOn(document, 'elementFromPoint').mockReturnValueOnce(screen.getByText(/C'est définitif/));
  fireEvent.pointerDown(screen.getByText('Œufs'));
  fireEvent.click(screen.getByText('Œufs'), { detail: 1 });

  expect(box('Œufs').checked).toBe(true);
});
