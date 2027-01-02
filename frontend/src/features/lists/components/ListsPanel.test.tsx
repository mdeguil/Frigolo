// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, fireEvent, render as renderPage, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
import { createList } from '../mutations';
import { getLists, type ListItem } from '../queries';
import { ListsPanel } from './ListsPanel';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('../mutations', () => ({ createList: vi.fn() }));
vi.mock('../queries', () => ({ getLists: vi.fn() }));

const courses: ListItem = { id: '1', name: 'Courses', pending: false };
const unreadable = "Tes listes ne s'ouvrent pas sur cet appareil.";

beforeEach(() => {
  vi.useRealTimers();
  vi.mocked(getLists)
    .mockReset()
    .mockResolvedValue({ lists: [courses], received: true });
  vi.mocked(createList).mockReset().mockResolvedValue();
});

function render(panel: ReactElement, path = '/') {
  return renderPage(panel, {
    wrapper: ({ children }) => <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>,
  });
}

async function show(lists: ListItem[] = [courses], received = true) {
  vi.mocked(getLists).mockResolvedValue({ lists, received });
  render(<ListsPanel isBeside={false} />);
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

test('dit que les listes s’ouvrent, sans formulaire', () => {
  vi.mocked(getLists).mockReturnValue(new Promise(() => {}));

  render(<ListsPanel isBeside={false} />);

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

  render(<ListsPanel isBeside={false} />);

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
  render(<ListsPanel isBeside={false} />);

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
});

test('une liste est un lien vers son adresse, marqué quand elle est ouverte', async () => {
  vi.mocked(getLists).mockResolvedValue({
    lists: [courses, { id: '2', name: 'Marché', pending: false }],
    received: true,
  });
  render(<ListsPanel isBeside />, '/lists/2');

  const open = await screen.findByRole('link', { name: 'Marché' });
  expect(open.getAttribute('aria-current')).toBe('page');
  const other = screen.getByRole('link', { name: 'Courses' });
  expect(other.getAttribute('href')).toBe('/lists/1');
  expect(other.getAttribute('aria-current')).toBeNull();
});

test.each([
  [false, 1],
  [true, 2],
])('à côté d’une liste ouverte (%s), son titre est de niveau %i', async (isBeside, level) => {
  render(<ListsPanel isBeside={isBeside} />);

  expect(await screen.findByRole('heading', { level, name: 'Mes listes' })).toBeTruthy();
});

test('quand la liste ouverte se ferme, le focus perdu va sur le titre', async () => {
  const { rerender } = render(<ListsPanel isBeside />);
  await screen.findByRole('link', { name: 'Courses' });

  rerender(<ListsPanel isBeside={false} />);

  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
});

test('quand la liste ouverte se ferme, le focus resté ailleurs ne bouge pas', async () => {
  const { rerender } = render(<ListsPanel isBeside />);
  await screen.findByRole('link', { name: 'Courses' });
  newName().focus();

  rerender(<ListsPanel isBeside={false} />);

  expect(document.activeElement).toBe(newName());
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
  render(<ListsPanel isBeside={false} />);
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
  render(<ListsPanel isBeside={false} />);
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

  await change({ fails: true });

  expect(screen.getByRole('alert').textContent).toBe(unreadable);
  expect(button('Recharger')).toBeTruthy();
  expect(newName().value).toBe('Marché');

  await change({ fails: false });

  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Recharger' })).toBeNull();
  expect(newName().value).toBe('Marché');
});

test('liste partie ailleurs : le focus qui était sur elle va sur le titre', async () => {
  const change = await showLive();
  screen.getByRole('link', { name: 'Courses' }).focus();

  await change({ lists: [] });

  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
});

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
