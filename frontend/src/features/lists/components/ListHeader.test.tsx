// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteList, renameList } from '../mutations';
import type { ListItem } from '../queries';
import { ListHeader } from './ListHeader';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('../mutations', () => ({ renameList: vi.fn(), deleteList: vi.fn() }));

const courses: ListItem = { id: '1', name: 'Courses', pending: false };
const onDeleted = vi.fn();
const onDeleting = vi.fn();

beforeEach(() => {
  vi.mocked(renameList).mockReset().mockResolvedValue();
  vi.mocked(deleteList).mockReset().mockResolvedValue();
  onDeleted.mockReset();
  onDeleting.mockReset();
});

function Header({ list }: { list: ListItem }) {
  const title = useRef<HTMLHeadingElement>(null);
  return <ListHeader list={list} titleRef={title} onDeleted={onDeleted} onDeleting={onDeleting} />;
}

function show(list: ListItem = courses) {
  return render(<Header list={list} />);
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function click(name: string) {
  return userEvent.click(button(name));
}

const options = 'Options de la liste';
const title = () => screen.getByRole('heading', { level: 1 });
const isMenuOpen = () => button(options).getAttribute('aria-expanded') === 'true';

async function choose(action: string) {
  await click(options);
  await click(action);
}

/** Rend la main quand un appui sur « Supprimer » compte. */
async function askToDelete() {
  await choose('Supprimer la liste');
  await act(() => new Promise((resolve) => setTimeout(resolve, 550)));
}

function editedName() {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Nom de la liste' });
}

function describedBy(element: Element) {
  const id = element.getAttribute('aria-describedby') ?? '';
  return document.getElementById(id)?.textContent?.replace(/\s/g, ' ');
}

test('montre le nom en titre, qui prend le focus à l’ouverture', () => {
  show();

  expect(title().textContent).toBe('Courses');
  expect(document.activeElement).toBe(title());
  expect(screen.queryByText('Pas encore envoyée')).toBeNull();
});

test('à l’ouverture, ne prend pas le focus à une saisie en cours', () => {
  const field = document.body.appendChild(document.createElement('input'));
  field.focus();

  show();

  expect(document.activeElement).toBe(field);
  field.remove();
});

test('dit à côté du titre que la liste n’est pas encore envoyée', () => {
  show({ ...courses, pending: true });

  expect(screen.getByText('Pas encore envoyée')).toBeTruthy();
});

test('⋯ ouvre et ferme le menu', async () => {
  show();
  expect(isMenuOpen()).toBe(false);
  expect(screen.queryByRole('button', { name: 'Renommer' })).toBeNull();
  expect(describedBy(button(options))).toBe('Courses');

  await click(options);
  expect(isMenuOpen()).toBe(true);
  expect(button('Renommer')).toBeTruthy();
  expect(button('Supprimer la liste')).toBeTruthy();

  await click(options);
  expect(isMenuOpen()).toBe(false);
});

test('au clavier : Entrée ouvre, Tab atteint les choix, Échap ferme et rend le focus', async () => {
  show();
  await userEvent.tab();
  expect(document.activeElement).toBe(button(options));
  await userEvent.keyboard('{Enter}');
  await userEvent.tab();
  expect(document.activeElement).toBe(button('Renommer'));

  await userEvent.keyboard('{Escape}');

  expect(isMenuOpen()).toBe(false);
  expect(document.activeElement).toBe(button(options));
});

test('un appui ailleurs ferme le menu et rend le focus à ⋯', async () => {
  show();
  await click(options);

  fireEvent.click(screen.getByTestId('menu-backdrop'));

  expect(isMenuOpen()).toBe(false);
  expect(document.activeElement).toBe(button(options));
});

test('le menu se ferme quand le focus clavier le quitte', async () => {
  show();
  const next = document.body.appendChild(document.createElement('button'));
  await click(options);

  await userEvent.tab();
  await userEvent.tab();
  expect(isMenuOpen()).toBe(true);
  await userEvent.tab();

  expect(document.activeElement).toBe(next);
  expect(isMenuOpen()).toBe(false);
  next.remove();
});

test('renomme, puis rend le focus à ⋯', async () => {
  show();
  await choose('Renommer');
  expect(editedName().value).toBe('Courses');
  expect(editedName().maxLength).toBe(200);
  expect(document.activeElement).toBe(editedName());
  expect(screen.queryByRole('button', { name: options })).toBeNull();
  expect(title().textContent).toBe('Courses');

  await userEvent.clear(editedName());
  expect(button('Enregistrer').disabled).toBe(true);
  await userEvent.type(editedName(), '  Marché ');
  await click('Enregistrer');

  expect(renameList).toHaveBeenCalledExactlyOnceWith('1', 'Marché');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.activeElement).toBe(button(options));
});

test('Tab puis Entrée après le nom enregistre, comme pour un article', async () => {
  show();
  await choose('Renommer');

  await userEvent.keyboard('Marché{Tab}{Enter}');

  expect(renameList).toHaveBeenCalledExactlyOnceWith('1', 'Marché');
  expect(screen.queryByRole('textbox')).toBeNull();
});

test.each(['Annuler', 'Échap'])('« %s » annule le renommage et rend le focus', async (way) => {
  show();
  await choose('Renommer');
  await userEvent.type(editedName(), 'Marché');

  if (way === 'Annuler') await click('Annuler');
  else fireEvent.keyDown(editedName(), { key: 'Escape' });

  expect(renameList).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.activeElement).toBe(button(options));
});

test('un nom inchangé n’écrit rien', async () => {
  show();
  await choose('Renommer');

  await userEvent.type(editedName(), ' {Enter}');

  expect(renameList).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button(options));
});

test('un renommage qui échoue le dit et garde le texte', async () => {
  vi.mocked(renameList).mockRejectedValue(new Error('disque plein'));
  show();
  await choose('Renommer');

  await userEvent.clear(editedName());
  await userEvent.type(editedName(), 'Marché{Enter}');

  expect((await screen.findByRole('alert')).textContent).toBe("La liste n'a pas été enregistrée.");
  expect(editedName().value).toBe('Marché');
  expect(document.activeElement).toBe(editedName());
});

test('une synchro pendant la saisie ne l’écrase pas', async () => {
  const { rerender } = show();
  await choose('Renommer');
  await userEvent.clear(editedName());
  await userEvent.type(editedName(), 'Marché');

  rerender(<Header list={{ ...courses, name: 'Drive' }} />);

  expect(editedName().value).toBe('Marché');
  expect(document.activeElement).toBe(editedName());
  expect(title().textContent).toBe('Drive');
});

test('ne supprime qu’après confirmation, puis le signale', async () => {
  show();

  await askToDelete();

  expect(screen.getByText("Supprimer « Courses » ? C'est définitif.")).toBeTruthy();
  expect(document.activeElement).toBe(button('Annuler'));
  expect(deleteList).not.toHaveBeenCalled();

  await click('Supprimer');

  expect(deleteList).toHaveBeenCalledExactlyOnceWith('1');
  expect(onDeleting.mock.calls).toEqual([[true]]);
  expect(onDeleted).toHaveBeenCalledOnce();
});

test('« Supprimer » ignore un appui juste après son arrivée, pas le clavier', async () => {
  show();
  await choose('Supprimer la liste');

  await click('Supprimer');
  expect(deleteList).not.toHaveBeenCalled();
  expect(onDeleting).not.toHaveBeenCalled();
  // L'appui refusé laisse le focus sur le choix sans risque.
  expect(document.activeElement).toBe(button('Annuler'));

  await userEvent.tab({ shift: true });
  await userEvent.keyboard('{Enter}');
  expect(deleteList).toHaveBeenCalledExactlyOnceWith('1');
});

test('« Annuler » ne supprime rien et rend le focus à ⋯', async () => {
  show();
  await choose('Supprimer la liste');

  await click('Annuler');

  expect(deleteList).not.toHaveBeenCalled();
  expect(screen.queryByText(/C'est définitif/)).toBeNull();
  expect(document.activeElement).toBe(button(options));
});

test('une suppression qui échoue le dit', async () => {
  vi.mocked(deleteList).mockRejectedValue(new Error('disque plein'));
  show();
  await askToDelete();

  await click('Supprimer');

  expect((await screen.findByRole('alert')).textContent).toBe("La liste n'a pas été supprimée.");
  expect(onDeleting.mock.calls).toEqual([[true], [false]]);
  expect(onDeleted).not.toHaveBeenCalled();
  expect(button('Supprimer').disabled).toBe(false);
  expect(document.activeElement).toBe(button('Annuler'));
});

test('la question de suppression est lue avec ses boutons', async () => {
  show();

  await choose('Supprimer la liste');

  for (const name of ['Annuler', 'Supprimer']) {
    const describedBy = button(name).getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent?.replace(/\s/g, ' ')).toBe(
      "Supprimer « Courses » ? C'est définitif.",
    );
  }
});

test('pendant le renommage : un seul envoi, champ figé, « Annuler » et Échap sans effet', async () => {
  let finish = () => {};
  vi.mocked(renameList).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  show();
  await choose('Renommer');
  await userEvent.clear(editedName());
  await userEvent.type(editedName(), 'Marché');

  await userEvent.dblClick(button('Enregistrer'));
  await userEvent.type(editedName(), ' bio{Enter}');
  await click('Annuler');
  fireEvent.keyDown(editedName(), { key: 'Escape' });

  expect(renameList).toHaveBeenCalledOnce();
  expect(editedName().readOnly).toBe(true);
  expect(editedName().value).toBe('Marché');

  await act(async () => finish());
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('pendant la suppression : un seul envoi et « Annuler » sans effet', async () => {
  let finish = () => {};
  vi.mocked(deleteList).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  show();
  await askToDelete();

  await userEvent.dblClick(button('Supprimer'));
  await click('Annuler');

  expect(deleteList).toHaveBeenCalledOnce();
  expect(screen.getByText(/C'est définitif/)).toBeTruthy();
  await act(async () => finish());
});
