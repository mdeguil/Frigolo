// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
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

/** Seconde par seconde : React ne repart qu'à la fin de chaque `act`. */
async function wait(seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    await act(() => vi.advanceTimersByTimeAsync(1_000));
  }
}

test('après une lecture qui échoue sans toucher la base, relit jusqu’à réussir', async () => {
  vi.useFakeTimers();
  // Aucune table n'est touchée : rien, dans la base, ne relancerait la lecture.
  vi.mocked(getLists).mockRejectedValue(new Error('transaction refusée'));
  render(<ListsPage />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole('alert').textContent).toContain(unreadable);

  await wait(10);
  expect(vi.mocked(getLists).mock.calls.length).toBeGreaterThan(2);
  expect(screen.getByRole('alert').textContent).toContain(unreadable);

  vi.mocked(getLists).mockResolvedValue({ lists: [courses], received: true });
  await wait(3);

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Courses')).toBeTruthy();
});

test('relit après un échec, et garde la saisie en cours', async () => {
  const change = await showLive();
  await change({ fails: true });
  fireEvent.change(newName(), { target: { value: 'Marché' } });

  vi.mocked(getLists).mockResolvedValue({ lists: [courses], received: true });

  await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull(), { timeout: 4_000 });
  expect(newName().value).toBe('Marché');
});

/**
 * Des lectures simulées qui se relancent : chacune lit une vraie table, et `change` y écrit, comme une
 * synchro ou un autre onglet.
 */
async function showLive() {
  const db = openLocalDatabase('ana');
  const source = { lists: [courses], fails: false };
  vi.mocked(getLists).mockImplementation(async () => {
    await db.lists.count();
    if (source.fails) throw new Error('base illisible');
    return { lists: source.lists, received: true };
  });
  render(<ListsPage />);
  await screen.findByRole('textbox', { name: 'Nouvelle liste' });

  async function change(next: Partial<typeof source>) {
    Object.assign(source, next);
    const reads = vi.mocked(getLists).mock.calls.length;
    await act(async () => {
      const id = crypto.randomUUID();
      await db.lists.add({ id, name: 'x', createdAt: '', deletedAt: null, version: 0 });
      await vi.waitFor(() => expect(vi.mocked(getLists).mock.calls.length).toBeGreaterThan(reads));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  return change;
}

afterEach(async () => {
  vi.useRealTimers();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

test('une relecture en échec garde les listes et la saisie, et le dit', async () => {
  const change = await showLive();
  await userEvent.type(newName(), 'Marché');
  await click('Renommer');
  await userEvent.clear(editedName());
  await userEvent.type(editedName(), 'Drive');

  await change({ fails: true });

  expect(screen.getByRole('alert').textContent).toBe(unreadable);
  expect(button('Recharger')).toBeTruthy();
  expect(newName().value).toBe('Marché');
  expect(editedName().value).toBe('Drive');

  await change({ fails: false });

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Recharger' })).toBeNull();
  expect(newName().value).toBe('Marché');
  expect(editedName().value).toBe('Drive');
});

test.each(['Renommer', 'Supprimer'])(
  'liste partie ailleurs pendant « %s » : le focus va sur le titre',
  async (action) => {
    const change = await showLive();
    await click(action);

    await change({ lists: [] });

    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  },
);

test('liste partie ailleurs : le focus resté hors de sa ligne ne bouge pas', async () => {
  const change = await showLive();
  await userEvent.type(newName(), 'Marché');

  await change({ lists: [] });

  expect(screen.queryByRole('listitem')).toBeNull();
  expect(document.activeElement).toBe(newName());
});

test('« Pas encore envoyée » n’apparaît sur une nouvelle liste que si l’envoi tarde', async () => {
  const change = await showLive();
  const market = { id: '2', name: 'Marché', pending: true };

  await change({ lists: [courses, market] });
  expect(screen.getByText('Marché')).toBeTruthy();
  expect(screen.queryByText('Pas encore envoyée')).toBeNull();
  await change({ lists: [courses, { ...market, pending: false }] });
  await act(() => new Promise((resolve) => setTimeout(resolve, 1_100)));
  expect(screen.queryByText('Pas encore envoyée')).toBeNull();

  await change({ lists: [courses, market] });
  await screen.findByText('Pas encore envoyée', {}, { timeout: 2_000 });
});

test('la question de suppression est lue avec ses boutons', async () => {
  await show();

  await click('Supprimer');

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
  await show();
  await click('Renommer');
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
  expect(screen.queryByRole('textbox', { name: 'Nom de la liste' })).toBeNull();
});

test('pendant la suppression : un seul envoi et « Annuler » sans effet', async () => {
  let finish = () => {};
  vi.mocked(deleteList).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await show();
  await click('Supprimer');

  await userEvent.dblClick(button('Supprimer'));
  await click('Annuler');

  expect(deleteList).toHaveBeenCalledOnce();
  expect(screen.getByText(/C'est définitif/)).toBeTruthy();
  await act(async () => finish());
});
