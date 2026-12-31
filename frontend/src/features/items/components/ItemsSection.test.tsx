// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
import { useIgnoreRepeatedTap } from '@/ui/useIgnoreRepeatedTap';
import { addItem, setInCart } from '../mutations';
import { getItems, type Item } from '../queries';
import { ItemsSection } from './ItemsSection';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('../mutations', () => ({
  addItem: vi.fn(),
  setInCart: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  deleteItems: vi.fn(),
}));
vi.mock('../queries', () => ({ getItems: vi.fn() }));

const unreadable = "Tes articles ne s'ouvrent pas sur cet appareil.";
const notSaved = "L'article n'a pas été enregistré.";
const onFocusLost = vi.fn();
const scrollIntoView = vi.fn();

function item(name: string, other: Partial<Item> = {}): Item {
  return { id: `id-${name}`, name, quantity: '', inCart: false, pending: false, ...other };
}

const milk = item('Lait', { quantity: '2' });
const bread = item('Pain');
const salt = item('Sel');
const eggsInCart = item('Œufs', { inCart: true });

beforeEach(() => {
  vi.mocked(getItems).mockReset().mockResolvedValue([milk]);
  vi.mocked(addItem).mockReset().mockResolvedValue('id-nouveau');
  vi.mocked(setInCart).mockReset().mockResolvedValue();
  onFocusLost.mockReset();
  scrollIntoView.mockReset();
  // jsdom ne fait pas défiler.
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(async () => {
  vi.useRealTimers();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

const section = <ItemsSection listId="courses" onFocusLost={onFocusLost} />;

async function show(items: Item[] = [milk]) {
  vi.mocked(getItems).mockResolvedValue(items);
  render(section);
  await screen.findByRole('textbox', { name: 'Nouvel article' });
}

/**
 * Des lectures simulées qui se relancent : chacune lit une vraie table, et `change` y écrit, comme une
 * synchro ou un autre onglet.
 */
async function showLive(items: Item[], wrapper?: ComponentType<PropsWithChildren>) {
  const db = openLocalDatabase('ana');
  const source = { items, fails: false };
  vi.mocked(getItems).mockImplementation(async () => {
    await db.lists.count();
    if (source.fails) throw new Error('base illisible');
    return source.items;
  });
  render(section, { wrapper });
  await screen.findByRole('textbox', { name: 'Nouvel article' });

  async function change(next: Partial<typeof source>) {
    Object.assign(source, next);
    const reads = vi.mocked(getItems).mock.calls.length;
    await act(async () => {
      const id = crypto.randomUUID();
      await db.lists.add({ id, name: 'x', createdAt: '', deletedAt: null, version: 0 });
      await vi.waitFor(() => expect(vi.mocked(getItems).mock.calls.length).toBeGreaterThan(reads));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  return change;
}

const wait = (delay: number) => act(() => new Promise((resolve) => setTimeout(resolve, delay)));

const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const newName = () => field('Nouvel article');
const newQuantity = () => field('Quantité');
const add = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Ajouter' });
const box = (name: string) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(name) });
const isStruck = (name: string) => screen.getByText(name).className.includes('line-through');

/** Les noms d'une des deux parties de l'écran. */
function names(list: string) {
  const found = screen.queryByRole('list', { name: list });
  if (!found) return [];
  return within(found)
    .getAllByRole('checkbox')
    .map((checkbox) => checkbox.closest('li')?.textContent?.match(/[\p{L}]+/u)?.[0]);
}
const toTake = () => names('À prendre');
const inCart = () => names('Dans le panier (1)');

test('dit que les articles s’ouvrent, sans formulaire', () => {
  vi.mocked(getItems).mockReturnValue(new Promise(() => {}));

  render(section);

  expect(screen.getByRole('status').textContent).toBe('Ouverture de tes articles…');
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('sans article, le dit', async () => {
  await show([]);

  expect(getItems).toHaveBeenCalledWith('courses');
  expect(screen.getByText("Aucun article pour l'instant.")).toBeTruthy();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText(/Dans le panier/)).toBeNull();
});

test('montre les articles à prendre, puis ceux du panier avec leur nombre', async () => {
  await show([milk, item('Œufs', { inCart: true }), bread]);

  expect(toTake()).toEqual(['Lait', 'Pain']);
  expect(inCart()).toEqual(['Œufs']);
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Dans le panier (1)');
  expect([box('Lait').checked, box('Œufs').checked]).toEqual([false, true]);
  expect([isStruck('Lait'), isStruck('Œufs')]).toEqual([false, true]);
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.queryByText("Aucun article pour l'instant.")).toBeNull();
});

test('dit que les articles ne s’ouvrent pas quand la lecture échoue', async () => {
  vi.mocked(getItems).mockRejectedValue(new Error('base illisible'));

  render(section);

  expect((await screen.findByRole('alert')).textContent).toBe(unreadable);
  expect(screen.getByRole('button', { name: 'Recharger' })).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('une relecture en échec garde les articles et la saisie, et le dit', async () => {
  const change = await showLive([milk]);
  await userEvent.type(newName(), 'Farine');
  await userEvent.type(newQuantity(), '500 g');

  await change({ fails: true });

  expect(screen.getByRole('alert').textContent).toBe(unreadable);
  expect(toTake()).toEqual(['Lait']);
  await change({ fails: false, items: [milk, bread] });
  expect(screen.queryByRole('alert')).toBeNull();
  expect(toTake()).toEqual(['Lait', 'Pain']);
  expect([newName().value, newQuantity().value]).toEqual(['Farine', '500 g']);
});

test('ajouter vide les deux champs et ramène le focus sur le nom', async () => {
  await show();
  await userEvent.type(newName(), 'Farine');
  await userEvent.type(newQuantity(), '500 g{Enter}');

  expect(addItem).toHaveBeenCalledExactlyOnceWith('courses', { name: 'Farine', quantity: '500 g' });
  expect([newName().value, newQuantity().value]).toEqual(['', '']);
  expect(document.activeElement).toBe(newName());

  // Sans quantité, avec le bouton.
  await userEvent.type(newName(), 'Pain');
  await userEvent.click(add());

  expect(addItem).toHaveBeenLastCalledWith('courses', { name: 'Pain', quantity: '' });
  expect(document.activeElement).toBe(newName());
});

test('l’article ajouté se montre une fois relu, et une seule fois', async () => {
  const change = await showLive([milk]);
  vi.mocked(addItem).mockResolvedValue(bread.id);
  await userEvent.type(newName(), 'Pain{Enter}');
  expect(scrollIntoView).not.toHaveBeenCalled();

  await change({ items: [milk, bread] });

  expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  expect(scrollIntoView.mock.contexts[0]).toBe(box('Pain').closest('li'));

  await change({ items: [milk, bread, salt] });
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test('un ajout qui échoue le dit et garde la saisie', async () => {
  vi.mocked(addItem).mockRejectedValueOnce(new Error('disque plein'));
  await show();

  await userEvent.type(newQuantity(), '500 g');
  await userEvent.type(newName(), 'Farine{Enter}');

  expect((await screen.findByRole('alert')).textContent).toBe(notSaved);
  expect([newName().value, newQuantity().value]).toEqual(['Farine', '500 g']);
  expect(document.activeElement).toBe(newName());

  await userEvent.click(add());

  expect(screen.queryByRole('alert')).toBeNull();
  expect([newName().value, newQuantity().value]).toEqual(['', '']);
});

test('n’ajoute pas deux fois, et garde seulement ce qui est tapé pendant l’écriture', async () => {
  let finish = () => {};
  vi.mocked(addItem).mockReturnValue(
    new Promise((resolve) => {
      finish = () => resolve('id-nouveau');
    }),
  );
  await show();

  await userEvent.type(newName(), 'Lait{Enter}{Enter}');
  // L'article suivant, tapé à la suite : le premier nom n'a pas encore quitté le champ.
  await userEvent.type(newName(), 'Pain{Enter}');
  await act(async () => finish());

  expect(addItem).toHaveBeenCalledOnce();
  expect(newName().value).toBe('Pain');
});

test.each(['', '   '])('n’ajoute pas avec le nom %j', async (name) => {
  await show();
  if (name) await userEvent.type(newName(), name);
  await userEvent.type(newQuantity(), '2{Enter}');

  expect(add().disabled).toBe(true);
  expect(addItem).not.toHaveBeenCalled();
  expect(newQuantity().value).toBe('2');
});

test('limite la saisie, et la touche Entrée du téléphone valide', async () => {
  await show();

  expect([newName().maxLength, newQuantity().maxLength]).toEqual([200, 50]);
  // Sans ce choix, le clavier d'Android propose « Suivant », qui n'ajoute rien.
  const hints = [newName(), newQuantity()].map((input) => input.getAttribute('enterkeyhint'));
  expect(hints).toEqual(['done', 'done']);
});

test('cocher se voit tout de suite, sans attendre la base, et ne bloque pas les autres', async () => {
  vi.mocked(setInCart).mockReturnValue(new Promise(() => {}));
  await show([milk, bread, salt]);

  fireEvent.click(box('Lait'));
  fireEvent.click(box('Sel'));

  expect(vi.mocked(setInCart).mock.calls).toEqual([
    [milk.id, true],
    [salt.id, true],
  ]);
  expect(['Lait', 'Pain', 'Sel'].map((name) => box(name).checked)).toEqual([true, false, true]);
  expect(isStruck('Lait')).toBe(true);
  expect(toTake()).toEqual(['Lait', 'Pain', 'Sel']);
});

test('entre l’appui et la relecture, l’affichage ne revient jamais en arrière', async () => {
  const change = await showLive([milk, bread]);
  const seen: boolean[] = [];
  const record = () => seen.push(box('Lait').checked);
  const observer = new MutationObserver(record);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });

  fireEvent.click(box('Lait'));
  record();
  // L'écriture est finie, la base pas encore relue ; puis une relecture partie avant elle arrive.
  await wait(50);
  record();
  await change({ items: [milk, bread] });
  record();
  await change({ items: [{ ...milk, inCart: true }, bread] });
  record();
  await wait(1_100);
  record();
  observer.disconnect();

  expect(seen).not.toContain(false);
  expect(inCart()).toEqual(['Lait']);

  // L'appui oublié, l'écran suit de nouveau la base : décoché sur un autre appareil.
  await change({ items: [milk, bread] });
  expect(box('Lait').checked).toBe(false);
});

test('coché puis décoché avant la fin de l’écriture, garde le dernier choix', async () => {
  const change = await showLive([milk]);

  fireEvent.click(box('Lait'));
  fireEvent.click(box('Lait'));

  expect(vi.mocked(setInCart).mock.calls).toEqual([
    [milk.id, true],
    [milk.id, false],
  ]);
  // La relecture de la première écriture.
  await change({ items: [{ ...milk, inCart: true }] });
  expect(box('Lait').checked).toBe(false);
});

test('un cochage qui échoue le dit et décoche la case', async () => {
  vi.mocked(setInCart).mockRejectedValueOnce(new Error('disque plein'));
  await show([milk]);
  await userEvent.type(newName(), 'Far');

  fireEvent.click(box('Lait'));

  expect((await screen.findByRole('alert')).textContent).toBe(
    "Le changement n'a pas été enregistré.",
  );
  expect(box('Lait').checked).toBe(false);
  expect(newName().value).toBe('Far');

  await act(async () => {
    fireEvent.click(box('Lait'));
  });

  expect(screen.queryByRole('alert')).toBeNull();
  expect(box('Lait').checked).toBe(true);
});

test('un seul message d’échec, le plus récent ; l’autre revient tant que son action n’est pas refaite', async () => {
  const message = () => screen.queryByRole('alert')?.textContent;
  await show([milk]);
  vi.mocked(addItem).mockRejectedValueOnce(new Error('disque plein'));
  await userEvent.type(newName(), 'Farine{Enter}');
  expect(message()).toBe(notSaved);

  vi.mocked(setInCart).mockRejectedValueOnce(new Error('disque plein'));
  await act(async () => void fireEvent.click(box('Lait')));
  expect(message()).toBe("Le changement n'a pas été enregistré.");

  await act(async () => void fireEvent.click(box('Lait')));
  expect(message()).toBe(notSaved);

  await userEvent.click(add());
  expect(message()).toBeUndefined();
});

test('la ligne qui a le focus change de place : le focus va à la suivante, sinon à la précédente', async () => {
  const change = await showLive([milk, bread, salt]);
  box('Pain').focus();
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  await change({ items: [milk, { ...bread, inCart: true }, salt] });
  expect(document.activeElement).toBe(box('Pain'));
  await wait(1_050);

  expect(inCart()).toEqual(['Pain']);
  expect(document.activeElement).toBe(box('Sel'));
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  focus.mockRestore();

  // Deux lignes partent ensemble : la voisine est celle qui reste.
  box('Sel').focus();
  await change({ items: [milk, { ...bread, inCart: true }] });
  expect(document.activeElement).toBe(box('Lait'));
  expect(onFocusLost).not.toHaveBeenCalled();
});

test('la voisine est une ligne qui reste, quand plusieurs partent ensemble', async () => {
  const eggs = item('Œufs');
  const change = await showLive([milk, bread, salt, eggs]);
  box('Pain').focus();

  await change({ items: [milk, eggs] });

  expect(document.activeElement).toBe(box('Œufs'));
});

test('la ligne qui a le focus part sans voisine : prévient l’écran', async () => {
  const change = await showLive([milk, item('Œufs', { inCart: true })]);
  box('Lait').focus();

  await change({ items: [item('Œufs', { inCart: true })] });

  expect(onFocusLost).toHaveBeenCalledOnce();
});

test('une ligne qui part sans le focus ne le déplace pas', async () => {
  const change = await showLive([milk, bread]);
  newName().focus();

  await change({ items: [bread] });

  expect(document.activeElement).toBe(newName());
  expect(onFocusLost).not.toHaveBeenCalled();
});

test('le repère d’envoi a toujours sa place, et un texte pour un lecteur d’écran', async () => {
  await show([milk, item('Pain', { pending: true })]);

  const marks = screen.getAllByTestId('pending-mark');
  expect(marks.map(({ textContent }) => textContent)).toEqual(['', 'Pas encore envoyé']);
  expect(new Set(marks.map(({ className }) => className)).size).toBe(1);
});

test('le repère n’apparaît sur un nouvel article que si l’envoi tarde', async () => {
  const change = await showLive([milk]);
  const pending = { ...bread, pending: true };

  await change({ items: [milk, pending] });
  expect(toTake()).toEqual(['Lait', 'Pain']);
  expect(screen.queryByText('Pas encore envoyé')).toBeNull();
  await screen.findByText('Pas encore envoyé', {}, { timeout: 2_000 });

  // Passé dans le panier, il garde son repère sans clignoter.
  await change({ items: [milk, { ...pending, inCart: true }] });
  await vi.waitFor(() => expect(inCart()).toEqual(['Pain']), { timeout: 2_000, interval: 5 });
  expect(screen.getByText('Pas encore envoyé')).toBeTruthy();
});

const tap = (name: string) =>
  fireEvent.click(screen.getByText(name), { detail: 1, clientX: 50, clientY: 50 });

test.each([
  ['le titre du panier', () => screen.getByRole('heading', { level: 2 })],
  ['le vide sous la liste', () => document.body],
])('un appui commencé sur %s ne coche pas la ligne arrivée dessous', async (_, start) => {
  const change = await showLive([milk, item('Œufs', { inCart: true }), bread]);

  fireEvent.pointerDown(start());
  await change({ items: [item('Œufs', { inCart: true }), bread] });
  tap('Œufs');

  expect(setInCart).not.toHaveBeenCalled();
  expect(box('Œufs').checked).toBe(true);
});

test('après un appui fini ailleurs, un lecteur d’écran coche toujours', async () => {
  await show([milk]);
  await userEvent.click(newName());

  // Un lecteur d'écran clique sans début d'appui.
  tap('Lait');

  expect(box('Lait').checked).toBe(true);
});

test('un appui commencé sur une ligne ne coche pas celle qui a pris sa place', async () => {
  const change = await showLive([milk, bread]);

  fireEvent.pointerDown(screen.getByText('Lait'));
  // Supprimé ailleurs pendant l'appui : « Pain » remonte sous le doigt.
  await change({ items: [bread] });
  tap('Pain');

  expect(setInCart).not.toHaveBeenCalled();
  expect(box('Pain').checked).toBe(false);

  // Un appui entier sur la même ligne, ou sans début connu (lecteur d'écran), la coche.
  await wait(300);
  fireEvent.pointerDown(screen.getByText('Pain'));
  tap('Pain');
  expect(box('Pain').checked).toBe(true);
  tap('Pain');
  expect(box('Pain').checked).toBe(false);

  // Un défilement commencé sur une ligne n'est pas un appui.
  await change({ items: [bread, salt] });
  fireEvent.pointerDown(screen.getByText('Pain'));
  fireEvent.pointerCancel(screen.getByText('Pain'));
  tap('Sel');
  expect(box('Sel').checked).toBe(true);

  // Un appui parti ailleurs sans clic ne bloque pas le clavier.
  fireEvent.pointerDown(screen.getByText('Pain'));
  fireEvent.click(box('Sel'));
  expect(box('Sel').checked).toBe(false);
});

test('un appui coche sans donner le focus à la case : l’écran défilerait', async () => {
  await show([milk, bread]);
  await userEvent.click(newName());

  await userEvent.click(screen.getByText('Lait'));

  expect(box('Lait').checked).toBe(true);
  expect(setInCart).toHaveBeenCalledOnce();
  // Le champ le perd quand même : le clavier du téléphone se ferme.
  expect(document.activeElement).toBe(document.body);
});

// L'horloge des gardes n'avance qu'à la demande. Les attentes de la base et de l'écran restent réelles.
const freezeClock = () => vi.useFakeTimers({ toFake: ['performance'] });

/** Le temps qu'un article coché ou décoché change de place. */
const showsPlaces = () => wait(1_050);

/** Un appui entier, au doigt ou à la souris, avec le focus que le navigateur donne à ce qu'il touche. */
const tapWhole = (name: string) => userEvent.click(screen.getByText(name));

test('un article passé dans le panier : l’appui qui suit de moins de 300 ms ne coche pas la ligne remontée', async () => {
  freezeClock();
  await show([milk, bread, salt]);
  await userEvent.click(newName());
  fireEvent.click(box('Lait'));
  await showsPlaces();
  expect(inCart()).toEqual(['Lait']);

  await tapWhole('Pain');
  vi.advanceTimersByTime(299);
  await tapWhole('Pain');
  expect(box('Pain').checked).toBe(false);
  // L'appui refusé n'interrompt pas une saisie.
  expect(document.activeElement).toBe(newName());

  vi.advanceTimersByTime(1);
  await tapWhole('Pain');
  expect(box('Pain').checked).toBe(true);
  expect(vi.mocked(setInCart).mock.calls).toEqual([
    [milk.id, true],
    [bread.id, true],
  ]);
});

test.each([
  ['supprimé au-dessus', [milk, bread, salt], [bread, salt], 'Sel'],
  // Tout en bas de la page, le navigateur fait alors redescendre les autres.
  ['supprimé en dernier', [milk, bread], [milk], 'Lait'],
  ['ajouté au-dessus', [bread, salt], [milk, bread, salt], 'Sel'],
  ['ajouté en dernier, au-dessus du panier', [milk, eggsInCart], [milk, bread, eggsInCart], 'Œufs'],
  ['passé sous le titre du panier', [milk, bread], [milk, { ...bread, inCart: true }], 'Pain'],
  [
    'sorti du panier',
    [milk, eggsInCart, bread],
    [milk, { ...eggsInCart, inCart: false }, bread],
    'Pain',
  ],
  ['remplacé par un nouveau', [milk], [bread], 'Pain'],
])(
  'un article %s ailleurs : l’appui qui suit de moins de 300 ms ne compte pas',
  async (_, before, after, name) => {
    freezeClock();
    const change = await showLive(before);
    await change({ items: after });
    await showsPlaces();
    const { checked } = box(name);

    await tapWhole(name);
    vi.advanceTimersByTime(299);
    await tapWhole(name);
    expect(box(name).checked).toBe(checked);
    expect(setInCart).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await tapWhole(name);
    expect(box(name).checked).toBe(!checked);
  },
);

test.each([
  ['le premier affichage', [milk, eggsInCart], [milk, eggsInCart], 'Lait'],
  ['un ajout en dernier, panier vide', [milk], [milk, bread], 'Lait'],
  ['un premier article dans le panier', [milk], [milk, eggsInCart], 'Lait'],
  [
    'un nom, une quantité ou un envoi',
    [milk],
    [{ ...milk, name: 'Lait bio', quantity: '3', pending: true }],
    'Lait bio',
  ],
])('%s ne déplace rien : l’appui compte aussitôt', async (_, before, after, name) => {
  freezeClock();
  const change = await showLive(before);
  await change({ items: after });

  await tapWhole(name);

  expect(box(name).checked).toBe(true);
});

test('juste après un déplacement, ✎ et « Vider » ne répondent pas non plus au doigt', async () => {
  freezeClock();
  const change = await showLive([milk, bread, eggsInCart]);
  await userEvent.click(newName());
  await change({ items: [bread, eggsInCart] });
  const edit = screen.getByRole('button', { name: 'Modifier Pain' });
  const empty = screen.getByRole('button', { name: 'Vider' });

  await userEvent.click(edit);
  await userEvent.click(empty);
  expect(screen.queryByRole('form', { name: 'Modifier Pain' })).toBeNull();
  expect(screen.queryByText(/C'est définitif/)).toBeNull();
  expect(document.activeElement).toBe(newName());

  vi.advanceTimersByTime(300);
  await userEvent.click(empty);
  expect(screen.getByText(/C'est définitif/)).toBeTruthy();
});

test('juste après un déplacement, le clavier et un lecteur d’écran cochent toujours', async () => {
  freezeClock();
  const change = await showLive([milk, bread, salt]);
  await change({ items: [bread, salt] });

  box('Pain').focus();
  await userEvent.keyboard(' ');
  expect(box('Pain').checked).toBe(true);
  // Un lecteur d'écran clique sans début d'appui.
  tap('Sel');
  expect(box('Sel').checked).toBe(true);
});

test('un appui commencé avant un déplacement et fini sur la même ligne compte', async () => {
  freezeClock();
  const change = await showLive([milk, eggsInCart]);

  fireEvent.pointerDown(screen.getByText('Lait'));
  await change({ items: [milk, bread, eggsInCart] });
  tap('Lait');

  expect(box('Lait').checked).toBe(true);
});

test('un clic droit n’est pas un début d’appui', async () => {
  await show([milk, bread]);

  // Le menu avale la suite.
  fireEvent.pointerDown(screen.getByText('Pain'), { button: 2 });
  tap('Lait');

  expect(box('Lait').checked).toBe(true);
});

test('un appui arrêté compte comme le premier d’un double appui', async () => {
  const change = await showLive([milk, bread], ({ children }) => (
    <div {...useIgnoreRepeatedTap()}>{children}</div>
  ));

  fireEvent.pointerDown(screen.getByText('Lait'));
  await change({ items: [bread] });
  // Le déplacement n'est plus récent : seul le double appui peut arrêter le second.
  await wait(300);
  tap('Pain');
  fireEvent.pointerDown(screen.getByText('Pain'));
  tap('Pain');

  expect(setInCart).not.toHaveBeenCalled();
  expect(box('Pain').checked).toBe(false);
});

test('dans la zone des lignes, l’étiquette d’un champ de texte lui donne toujours le focus', async () => {
  await show([milk]);
  // Un formulaire à la place d'une ligne.
  const label = document.createElement('label');
  label.htmlFor = 'nom';
  label.textContent = 'Article';
  const input = document.createElement('input');
  input.id = 'nom';
  screen.getByRole('list', { name: 'À prendre' }).append(label, input);

  await userEvent.click(label);

  expect(document.activeElement).toBe(input);
  input.remove();
  label.remove();
});
