import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  eraseLocalDatabase,
  type LocalDatabase,
  NO_LIMIT,
  openLocalDatabase,
} from '@/data/local-database';
import { ListPage } from './ListPage';
import { ListsLayout } from './ListsLayout';

let db: LocalDatabase;

beforeEach(() => {
  db = openLocalDatabase('ana');
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

const courses = '00000000-0000-4000-8000-000000000001';
const garden = '00000000-0000-4000-8000-000000000002';

const row = (id: string, name: string) => ({
  id,
  name,
  createdAt: '2026-12-29T10:00:00.000Z',
  deletedAt: null,
  version: 1,
});

async function addLists() {
  await db.lists.bulkAdd([row(courses, 'Courses'), row(garden, 'Jardin')]);
  await db.device.update('device', { pulledAt: '2026-12-29T10:00:00.000Z' });
}

function show(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <ListsLayout />,
        children: [
          { path: '/', element: null },
          { path: '/lists/:listId', element: <ListPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const title = (name: string) => screen.findByRole('heading', { level: 1, name });
// `fireEvent.click`, sans position comme le clavier : sinon deux boutons seraient « au même endroit ».
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** La base change avant que l'écriture rende la main : l'écran la relit entre les deux. */
function delayWrites() {
  const request = navigator.locks.request.bind(navigator.locks) as (...args: unknown[]) => unknown;
  vi.spyOn(navigator.locks, 'request').mockImplementation((async (...args: unknown[]) => {
    await request(...args);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }) as never);
}

/** Le focus arrive juste après l'affichage. */
const expectFocus = async (name: string) => {
  const heading = await title(name);
  await vi.waitFor(() => expect(document.activeElement).toBe(heading));
};

test('sans liste ouverte, invite à en choisir une, sous le titre « Mes listes »', async () => {
  show('/');

  expect(await title('Mes listes')).toBeTruthy();
  expect(screen.getByText('Choisis une liste pour voir ses articles.')).toBeTruthy();
});

test('ouvre la liste de l’adresse, seule en titre principal', async () => {
  await addLists();

  show(`/lists/${courses}`);

  await expectFocus('Courses');
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 2, name: 'Mes listes' })).toBeTruthy();
  expect(screen.queryByText('Choisis une liste pour voir ses articles.')).toBeNull();
});

test('charge, puis dit après 5 s que la liste ne s’ouvre pas', async () => {
  vi.useFakeTimers();
  vi.spyOn(db, 'transaction').mockReturnValue(new Promise(() => {}) as never);

  show(`/lists/${courses}`);

  expect(screen.getByText('Ouverture de ta liste…').getAttribute('role')).toBe('status');
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(screen.getByText("Ta liste ne s'ouvre pas sur cet appareil.")).toBeTruthy();
  expect(screen.queryByText('Ouverture de ta liste…')).toBeNull();
});

test('une lecture en échec le dit et propose de recharger', async () => {
  vi.spyOn(db, 'transaction').mockRejectedValue(new Error('base illisible'));

  show(`/lists/${courses}`);

  expect(await screen.findByText("Ta liste ne s'ouvre pas sur cet appareil.")).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Recharger' })).not.toHaveLength(0);
});

test('avant la première réception, dit que la liste arrive, puis la montre', async () => {
  show(`/lists/${courses}`);

  expect(await screen.findByText('Récupération de ta liste…')).toBeTruthy();
  expect(screen.queryByText("Cette liste n'existe plus.")).toBeNull();

  await act(addLists);

  expect(await title('Courses')).toBeTruthy();
});

test('une liste inconnue le dit et ramène à « Mes listes »', async () => {
  await addLists();
  const router = show('/lists/inconnue');

  await expectFocus("Cette liste n'existe plus.");

  fireEvent.click(screen.getByRole('link', { name: 'Mes listes' }));

  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/'));
  await expectFocus('Mes listes');
});

test('changer de liste remet l’écran à zéro', async () => {
  await addLists();
  const router = show(`/lists/${courses}`);
  await title('Courses');
  click('Options de la liste');
  click('Renommer');

  await act(() => router.navigate(`/lists/${garden}`));

  expect(await title('Jardin')).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Nom de la liste' })).toBeNull();
});

test.each(['Renommer', 'Supprimer la liste'])(
  'supprimée ailleurs pendant « %s » : le dit, avec le focus',
  async (action) => {
    await addLists();
    show(`/lists/${courses}`);
    await title('Courses');
    click('Options de la liste');
    click(action);

    await act(() => db.lists.update(courses, { deletedAt: '2026-12-30T10:00:00.000Z' }));

    await expectFocus("Cette liste n'existe plus.");
  },
);

test('une relecture en échec garde la liste et la saisie, et le dit', async () => {
  await addLists();
  show(`/lists/${courses}`);
  await title('Courses');
  click('Options de la liste');
  click('Renommer');
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Nom de la liste' });
  fireEvent.change(field, { target: { value: 'Drive' } });
  const reading = vi.spyOn(db, 'transaction').mockRejectedValue(new Error('base illisible'));

  await act(() => db.lists.update(courses, { name: 'Marché' }));

  expect(await screen.findByText("Ta liste ne s'ouvre pas sur cet appareil.")).toBeTruthy();
  expect(field.value).toBe('Drive');

  reading.mockRestore();

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Marché' }, { timeout: 4_000 }),
  ).toBeTruthy();
  await vi.waitFor(() =>
    expect(screen.queryByText("Ta liste ne s'ouvre pas sur cet appareil.")).toBeNull(),
  );
  expect(field.value).toBe('Drive');
}, 10_000);

test('supprimée ici : arrive sur « Mes listes » sans voir « n’existe plus »', async () => {
  await addLists();
  const router = show(`/lists/${courses}`);
  await title('Courses');
  const seen = vi.fn();
  const observer = new MutationObserver(() => {
    if (document.body.textContent?.includes("Cette liste n'existe plus.")) seen();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  delayWrites();

  click('Options de la liste');
  click('Supprimer la liste');
  click('Supprimer');

  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/'));
  await expectFocus('Mes listes');
  observer.disconnect();
  expect(seen).not.toHaveBeenCalled();
  expect((await db.lists.get(courses))?.deletedAt).not.toBeNull();
  // Retour en arrière : pas de retour sur la liste supprimée.
  expect(router.state.historyAction).toBe('REPLACE');
});

test('une suppression qui finit après l’ouverture d’une autre liste y laisse la personne', async () => {
  await addLists();
  const router = show(`/lists/${courses}`);
  await title('Courses');
  delayWrites();
  click('Options de la liste');
  click('Supprimer la liste');
  click('Supprimer');

  await act(() => router.navigate(`/lists/${garden}`));
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

  expect((await db.lists.get(courses))?.deletedAt).not.toBeNull();
  expect(router.state.location.pathname).toBe(`/lists/${garden}`);
});

const newItem = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Nouvel article' });

test('changer de liste avec une saisie en cours n’ajoute rien, puis ajoute à la liste ouverte', async () => {
  // jsdom ne fait pas défiler.
  Element.prototype.scrollIntoView = vi.fn();
  await addLists();
  const router = show(`/lists/${courses}`);
  fireEvent.change(await newItem(), { target: { value: 'Lait' } });

  await act(() => router.navigate(`/lists/${garden}`));
  await title('Jardin');
  const field = await newItem();
  expect(field.value).toBe('');
  expect(await db.items.count()).toBe(0);
  fireEvent.change(field, { target: { value: 'Terreau' } });
  fireEvent.submit(field);

  expect(await screen.findByRole('checkbox', { name: 'Terreau' })).toBeTruthy();
  expect(await db.items.toArray()).toMatchObject([{ name: 'Terreau', listId: garden }]);
});

test('le dernier article parti avec le focus le laisse au titre, sans faire défiler', async () => {
  await addLists();
  const milk = '00000000-0000-4000-8000-000000000003';
  await db.items.add({ ...row(milk, 'Lait'), listId: courses, quantity: '', inCart: false });
  show(`/lists/${courses}`);
  (await screen.findByRole('checkbox', { name: 'Lait' })).focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  await act(() => db.items.delete(milk));

  await expectFocus('Courses');
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
});

test('ignore un second appui au même endroit, sur tout l’écran', async () => {
  await addLists();
  show(`/lists/${courses}`);
  await title('Courses');
  const options = screen.getByRole('button', { name: 'Options de la liste' });
  const at = { clientX: 300, clientY: 100, detail: 1 };

  act(() => {
    options.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...at }));
  });
  act(() => {
    options.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...at }));
  });

  expect(options.getAttribute('aria-expanded')).toBe('true');
});
