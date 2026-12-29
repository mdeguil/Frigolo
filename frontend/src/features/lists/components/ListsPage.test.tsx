// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { createList, deleteList, renameList } from '../mutations';
import { getLists, type ListItem } from '../queries';
import { ListsPage } from './ListsPage';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('../mutations', () => ({ createList: vi.fn(), renameList: vi.fn(), deleteList: vi.fn() }));
vi.mock('../queries', () => ({ getLists: vi.fn() }));

const courses: ListItem = { id: '1', name: 'Courses', pending: false };
const unreadable = "Tes listes ne s'ouvrent pas sur cet appareil.";

beforeEach(() => {
  vi.useRealTimers();
  vi.mocked(getLists)
    .mockReset()
    .mockResolvedValue({ lists: [courses], received: true });
  vi.mocked(createList).mockReset().mockResolvedValue();
  vi.mocked(renameList).mockReset().mockResolvedValue();
  vi.mocked(deleteList).mockReset().mockResolvedValue();
});

async function show(lists: ListItem[] = [courses], received = true) {
  vi.mocked(getLists).mockResolvedValue({ lists, received });
  render(<ListsPage />);
  await screen.findByRole('textbox', { name: 'Nouvelle liste' });
}

function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function click(name: string) {
  return userEvent.click(button(name));
}

function newName() {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Nouvelle liste' });
}

function editedName() {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Nom de la liste' });
}

test('dit que les listes s’ouvrent, sans formulaire', () => {
  vi.mocked(getLists).mockReturnValue(new Promise(() => {}));

  render(<ListsPage />);

  expect(screen.getByRole('heading', { level: 1, name: 'Mes listes' })).toBeTruthy();
  expect(screen.getByRole('status').textContent).toBe('Ouverture de tes listes…');
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('avant la première réception, dit qu’il récupère les listes', async () => {
  await show([], false);

  expect(screen.getByRole('status').textContent).toBe('Récupération de tes listes…');
  expect(screen.queryByText("Tu n'as pas encore de liste.")).toBeNull();
});

test('après une réception sans liste, le dit', async () => {
  await show([]);

  expect(screen.getByText("Tu n'as pas encore de liste.")).toBeTruthy();
  expect(screen.queryByRole('status')).toBeNull();
});

test('montre les listes, et celles qui ne sont pas encore envoyées', async () => {
  await show([courses, { id: '2', name: 'Marché', pending: true }], false);

  const [first, second] = screen.getAllByRole('listitem');
  expect(first?.textContent).toContain('Courses');
  expect(first?.textContent).not.toContain('Pas encore envoyée');
  expect(second?.textContent).toContain('Marché');
  expect(second?.textContent).toContain('Pas encore envoyée');
  expect(screen.queryByRole('status')).toBeNull();
});

test('dit que les listes ne s’ouvrent pas quand la lecture échoue', async () => {
  vi.mocked(getLists).mockRejectedValue(new Error('base illisible'));

  render(<ListsPage />);

  expect((await screen.findByRole('alert')).textContent).toContain(unreadable);
  expect(button('Recharger')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(getLists).toHaveBeenCalledOnce();
});

test('après 5 s sans réponse, le dit, puis montre les listes si la base répond', async () => {
  vi.useFakeTimers();
  let answer = () => {};
  vi.mocked(getLists).mockReturnValue(
    new Promise((resolve) => {
      answer = () => resolve({ lists: [courses], received: true });
    }),
  );
  render(<ListsPage />);

  await act(() => vi.advanceTimersByTimeAsync(4_999));
  expect(screen.queryByRole('alert')).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByRole('alert').textContent).toContain(unreadable);
  expect(button('Recharger')).toBeTruthy();

  await act(async () => {
    answer();
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Courses')).toBeTruthy();
});

test('créer vide le champ et y garde le focus', async () => {
  await show();
  await userEvent.type(newName(), 'Marché');

  await click('Créer');

  expect(createList).toHaveBeenCalledExactlyOnceWith('Marché');
  expect(newName().value).toBe('');
  expect(document.activeElement).toBe(newName());
});

test('une création qui échoue le dit et garde le texte', async () => {
  vi.mocked(createList).mockRejectedValueOnce(new Error('disque plein'));
  await show();

  await userEvent.type(newName(), 'Marché{Enter}');

  expect((await screen.findByRole('alert')).textContent).toBe("La liste n'a pas été enregistrée.");
  expect(newName().value).toBe('Marché');
  expect(document.activeElement).toBe(newName());

  await click('Créer');

  expect(screen.queryByRole('alert')).toBeNull();
  expect(newName().value).toBe('');
});

test('ne crée pas deux fois, et garde ce qui est tapé pendant l’écriture', async () => {
  let finish = () => {};
  vi.mocked(createList).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await show();

  await userEvent.type(newName(), 'Marché{Enter}{Enter}');
  await userEvent.type(newName(), ' bio');
  await act(async () => finish());

  expect(createList).toHaveBeenCalledOnce();
  expect(newName().value).toBe('Marché bio');
});

test.each(['', '   '])('ne crée pas avec le nom %j', async (name) => {
  await show();
  if (name) await userEvent.type(newName(), name);

  expect(button('Créer').disabled).toBe(true);
  await userEvent.type(newName(), '{Enter}');
  expect(createList).not.toHaveBeenCalled();
});

test('limite la saisie à la longueur d’un nom', async () => {
  await show();

  expect(newName().maxLength).toBe(200);
  await click('Renommer');
  expect(editedName().maxLength).toBe(200);
});

test('renomme dans la ligne, puis rend le focus', async () => {
  await show();
  await click('Renommer');
  expect(editedName().value).toBe('Courses');
  expect(document.activeElement).toBe(editedName());

  await userEvent.clear(editedName());
  expect(button('Enregistrer').disabled).toBe(true);
  await userEvent.type(editedName(), '  Marché ');
  await click('Enregistrer');

  expect(renameList).toHaveBeenCalledExactlyOnceWith('1', 'Marché');
  expect(screen.queryByRole('textbox', { name: 'Nom de la liste' })).toBeNull();
  expect(document.activeElement).toBe(button('Renommer'));
});

test.each(['Annuler', 'Échap'])('« %s » annule le renommage et rend le focus', async (way) => {
  await show();
  await click('Renommer');
  await userEvent.type(editedName(), 'Marché');

  if (way === 'Annuler') await click('Annuler');
  else fireEvent.keyDown(editedName(), { key: 'Escape' });

  expect(renameList).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox', { name: 'Nom de la liste' })).toBeNull();
  expect(document.activeElement).toBe(button('Renommer'));
});

test('un nom inchangé n’écrit rien', async () => {
  await show();
  await click('Renommer');

  await userEvent.type(editedName(), ' {Enter}');

  expect(renameList).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(button('Renommer'));
});

test('un renommage qui échoue le dit et garde le texte', async () => {
  vi.mocked(renameList).mockRejectedValue(new Error('disque plein'));
  await show();
  await click('Renommer');

  await userEvent.clear(editedName());
  await userEvent.type(editedName(), 'Marché{Enter}');

  expect((await screen.findByRole('alert')).textContent).toBe("La liste n'a pas été enregistrée.");
  expect(editedName().value).toBe('Marché');
  expect(document.activeElement).toBe(editedName());
});

test('ne supprime qu’après confirmation, puis place le focus sur le titre', async () => {
  await show();

  await click('Supprimer');

  expect(screen.getByText("Supprimer « Courses » ? C'est définitif.")).toBeTruthy();
  expect(document.activeElement).toBe(button('Annuler'));
  expect(deleteList).not.toHaveBeenCalled();

  await click('Supprimer');

  expect(deleteList).toHaveBeenCalledExactlyOnceWith('1');
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
});

test('« Annuler » ne supprime rien et rend le focus', async () => {
  await show();
  await click('Supprimer');

  await click('Annuler');

  expect(deleteList).not.toHaveBeenCalled();
  expect(screen.queryByText(/C'est définitif/)).toBeNull();
  expect(document.activeElement).toBe(button('Supprimer'));
});

test('une suppression qui échoue le dit', async () => {
  vi.mocked(deleteList).mockRejectedValue(new Error('disque plein'));
  await show();
  await click('Supprimer');

  await click('Supprimer');

  expect((await screen.findByRole('alert')).textContent).toBe("La liste n'a pas été supprimée.");
  expect(button('Supprimer').disabled).toBe(false);
  expect(document.activeElement).toBe(button('Annuler'));
});
