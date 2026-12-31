import 'fake-indexeddb/auto';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT } from '@/data/local-database';
import { useIgnoreRepeatedTap } from '@/ui/useIgnoreRepeatedTap';
import { account, failNextWrite, holdWrites, renderItems, settle } from '../render-items';

afterEach(async () => {
  vi.restoreAllMocks();
  await eraseLocalDatabase(account, NO_LIMIT);
});

const milk = { name: 'Lait', quantity: '2' };
const bread = { name: 'Pain' };
const salt = { name: 'Sel' };
const deletedAt = '2026-12-30T12:00:00.000Z';

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const edit = (name: string) => button(`Modifier ${name}`);
const box = (name: string) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: new RegExp(name) });
const form = (name: string) => screen.getByRole('form', { name: `Modifier ${name}` });
const field = (item: string, name: 'Article' | 'Quantité') =>
  within(form(item)).getByRole<HTMLInputElement>('textbox', { name });
const newName = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Nouvel article' });
const boxesOf = (list: string) =>
  within(screen.getByRole('list', { name: list })).queryAllByRole('checkbox').length;

// Comme au clavier, sans position : deux boutons ne sont jamais « au même endroit ».
const press = async (element: Element) => {
  fireEvent.click(element);
  await settle();
};

async function type(input: HTMLInputElement, text: string) {
  await userEvent.clear(input);
  await userEvent.type(input, text);
}

/** Un appui entier, au doigt ou à la souris. */
function tap(element: Element, x = 50, y = 50) {
  fireEvent.pointerDown(element);
  fireEvent.click(element, { detail: 1, clientX: x, clientY: y });
}

test('✎ met à la place de la ligne un formulaire rempli, qui prend le focus et se montre', async () => {
  const { scrollIntoView } = await renderItems([milk, bread]);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');

  await press(edit('Lait'));

  expect(field('Lait', 'Article').value).toBe('Lait');
  expect(field('Lait', 'Quantité').value).toBe('2');
  expect(document.activeElement).toBe(field('Lait', 'Article'));
  expect(field('Lait', 'Article').selectionEnd).toBe(4);
  expect(screen.queryByRole('checkbox', { name: /Lait/ })).toBeNull();
  expect(edit('Pain')).toBeTruthy();
  // Un seul défilement : celui du formulaire entier.
  expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
  expect(scrollIntoView.mock.contexts[0]).toBe(form('Lait'));
});

test.each([
  ['Article', ' Lait bio ', { name: 'Lait bio' }, 'Lait bio'],
  ['Quantité', '3', { quantity: '3' }, 'Lait'],
  ['Quantité', ' ', { quantity: '' }, 'Lait'],
] as const)(
  '%s, %j puis Entrée : seul ce champ part, et le focus revient à ✎',
  async (name, text, fields, newName) => {
    const { readSent } = await renderItems([milk, bread]);
    await press(edit('Lait'));

    await type(field('Lait', name), `${text}{Enter}`);
    await settle();

    expect(await readSent()).toEqual([['Lait', fields]]);
    expect(screen.queryByRole('form', { name: /Modifier/ })).toBeNull();
    expect(document.activeElement).toBe(edit(newName));
  },
);

test('les touches qui ajoutent un article enregistrent aussi une modification', async () => {
  const { readSent, readKept } = await renderItems([milk, bread]);
  await press(edit('Lait'));

  await userEvent.keyboard('Lait bio{Tab}3{Tab}{Enter}');
  await settle();

  expect(await readKept()).toEqual(['Lait bio', 'Pain']);
  expect(await readSent()).toEqual([['Lait', { name: 'Lait bio', quantity: '3' }]]);
});

test('« Supprimer » vient en dernier, au clavier comme pour un lecteur d’écran', async () => {
  await renderItems([milk]);
  await press(edit('Lait'));

  const buttons = within(form('Lait')).getAllByRole('button');

  expect(buttons.map(({ textContent }) => textContent)).toEqual([
    'Enregistrer',
    'Annuler',
    'Supprimer',
  ]);
});

test('un champ non touché n’écrase pas un changement venu d’ailleurs', async () => {
  const { changeElsewhere, readSent } = await renderItems([milk]);
  await press(edit('Lait'));
  await changeElsewhere('Lait', { name: 'Lait bio', quantity: '4' });
  expect(field('Lait bio', 'Article').value).toBe('Lait');

  await type(field('Lait bio', 'Quantité'), '3');
  await press(button('Enregistrer'));

  expect(await readSent()).toEqual([['Lait', { quantity: '3' }]]);
  expect(box('Lait bio')).toBeTruthy();
});

test.each([
  ['sans changement', '2'],
  ['avec des espaces en plus', ' 2 '],
  ['avec la valeur arrivée d’ailleurs', '4'],
])('%s, enregistrer ferme sans rien écrire', async (_, quantity) => {
  const { changeElsewhere, readSent } = await renderItems([milk]);
  await press(edit('Lait'));
  await changeElsewhere('Lait', { quantity: '4' });
  await type(field('Lait', 'Quantité'), quantity);

  await press(button('Enregistrer'));

  expect(await readSent()).toEqual([]);
  expect(document.activeElement).toBe(edit('Lait'));
});

test.each(['', '   '])('le nom %j ne s’enregistre pas', async (name) => {
  const { readSent } = await renderItems([milk]);
  await press(edit('Lait'));

  await userEvent.clear(field('Lait', 'Article'));
  await userEvent.type(field('Lait', 'Article'), `${name}{Enter}`);

  expect(button('Enregistrer').getAttribute('aria-disabled')).toBe('true');
  expect(form('Lait')).toBeTruthy();
  expect(await readSent()).toEqual([]);
});

test('nom vide : Tab s’arrête sur « Enregistrer », Entrée n’y fait rien, et la saisie reste', async () => {
  const { readSent } = await renderItems([milk]);
  await press(edit('Lait'));

  await userEvent.keyboard('{Backspace}{Tab}3{Tab}{Enter}');
  await settle();

  expect(document.activeElement).toBe(button('Enregistrer'));
  // Pas même un essai, dont l'échec se dirait.
  expect(screen.queryByRole('alert')).toBeNull();
  expect(field('Lait', 'Quantité').value).toBe('3');
  expect(await readSent()).toEqual([]);
});

test('limite la saisie, et la touche Entrée du téléphone valide', async () => {
  await renderItems([milk]);
  await press(edit('Lait'));

  const fields = [field('Lait', 'Article'), field('Lait', 'Quantité')];
  expect(fields.map(({ maxLength }) => maxLength)).toEqual([200, 50]);
  expect(fields.map((input) => input.getAttribute('enterkeyhint'))).toEqual(['done', 'done']);
});

test.each([
  ['Échap', () => userEvent.keyboard('{Escape}')],
  ['« Annuler »', () => press(button('Annuler'))],
])('%s ferme sans rien écrire, et le focus revient à ✎', async (_, cancel) => {
  const { readSent } = await renderItems([milk, bread]);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');

  await cancel();

  expect(await readSent()).toEqual([]);
  expect(box('Lait')).toBeTruthy();
  expect(document.activeElement).toBe(edit('Lait'));
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
});

test('coché ailleurs, l’article garde sa place et la saisie jusqu’à la fermeture', async () => {
  const { changeElsewhere } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');

  await changeElsewhere('Lait', { inCart: true });
  await settle(1_200);

  expect(field('Lait', 'Article').value).toBe('Crème');
  expect(screen.queryByRole('heading', { name: /Dans le panier/ })).toBeNull();

  await press(button('Annuler'));
  await screen.findByRole('heading', { name: 'Dans le panier (1)' }, { timeout: 2_000 });
  expect(boxesOf('Dans le panier (1)')).toBe(1);
  // Le bouton qui avait le focus est parti avec la ligne.
  expect(document.activeElement).toBe(box('Pain'));
});

test('supprimé ailleurs, l’article part et le focus va au titre, pas à la ligne voisine', async () => {
  const { changeElsewhere, onFocusLost } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');

  await changeElsewhere('Lait', { deletedAt });

  expect(screen.queryByRole('form', { name: /Modifier/ })).toBeNull();
  expect(onFocusLost).toHaveBeenCalledOnce();

  // La saisie partie avec lui n'empêche pas d'en modifier un autre.
  await press(edit('Pain'));
  expect(document.activeElement).toBe(field('Pain', 'Article'));
});

test('« Supprimer » retire l’article sans question, et le focus va à la ligne voisine', async () => {
  const { readKept, readSent, onFocusLost } = await renderItems([milk, bread, salt]);
  await press(edit('Pain'));

  await press(button('Supprimer'));

  expect(await readKept()).toEqual(['Lait', 'Sel']);
  expect(await readSent()).toEqual([['Pain', { deletedAt: expect.any(String) }]]);
  expect(document.activeElement).toBe(box('Sel'));
  expect(onFocusLost).not.toHaveBeenCalled();
});

test('le dernier article supprimé, le focus va au titre', async () => {
  const { onFocusLost } = await renderItems([milk]);
  await press(edit('Lait'));

  await press(button('Supprimer'));

  expect(screen.getByText("Aucun article pour l'instant.")).toBeTruthy();
  expect(onFocusLost).toHaveBeenCalledOnce();
});

test('la ligne voisine est ouverte en formulaire : le focus va à la suivante', async () => {
  const { changeElsewhere } = await renderItems([milk, bread, salt]);
  await press(edit('Pain'));
  box('Lait').focus();

  await changeElsewhere('Lait', { deletedAt });

  expect(document.activeElement).toBe(box('Sel'));
});

test.each([
  ['Enregistrer', "L'article n'a pas été modifié."],
  ['Supprimer', "L'article n'a pas été supprimé."],
])('« %s » échoue : le dit, et la saisie reste', async (action, message) => {
  const { readKept, readSent } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  failNextWrite();

  await press(button(action));

  expect(screen.getByRole('alert').textContent).toBe(message);
  expect(field('Lait', 'Article').value).toBe('Crème');
  expect(await readSent()).toEqual([]);

  await press(button(action));

  expect(screen.queryByRole('alert')).toBeNull();
  expect(await readSent()).toHaveLength(1);
  expect(await readKept()).toEqual(action === 'Enregistrer' ? ['Crème', 'Pain'] : ['Pain']);
});

test('renoncer après un échec retire son message', async () => {
  await renderItems([milk]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  failNextWrite();
  await press(button('Enregistrer'));

  await press(button('Annuler'));

  expect(screen.queryByRole('alert')).toBeNull();
});

test('pendant l’écriture, rien ne se tape ni ne s’envoie deux fois', async () => {
  const { readSent } = await renderItems([milk]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  const finish = holdWrites();

  await press(button('Enregistrer'));
  await userEvent.type(field('Lait', 'Article'), ' fraîche{Enter}{Escape}');
  for (const name of ['Annuler', 'Supprimer', 'Enregistrer']) await press(button(name));
  expect(field('Lait', 'Article').value).toBe('Crème');

  finish();
  await screen.findByRole('checkbox', { name: /Crème/ });
  expect(await readSent()).toEqual([['Lait', { name: 'Crème' }]]);
});

test('le formulaire qui se ferme ne reprend pas le focus à un autre champ', async () => {
  await renderItems([milk]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  const finish = holdWrites();
  await press(button('Enregistrer'));
  // L'écriture tarde : la personne commence déjà un autre article.
  newName().focus();

  finish();

  await screen.findByRole('checkbox', { name: /Crème/ });
  expect(document.activeElement).toBe(newName());
});

test('une écriture qui finit après l’ouverture d’un autre formulaire ne le ferme pas', async () => {
  const { changeElsewhere } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  const finish = holdWrites();
  await press(button('Enregistrer'));
  await changeElsewhere('Lait', { deletedAt });
  await press(edit('Pain'));
  await type(field('Pain', 'Article'), 'Pain complet');

  finish();
  await settle();

  expect(field('Pain', 'Article').value).toBe('Pain complet');
});

test('un autre ✎ prend la place d’un formulaire non changé', async () => {
  const { readSent } = await renderItems([milk, bread, salt]);
  await press(edit('Pain'));

  for (const name of ['Sel', 'Lait']) {
    await press(edit(name));
    expect(screen.getAllByRole('form', { name: /Modifier/ })).toEqual([form(name)]);
    expect(document.activeElement).toBe(field(name, 'Article'));
  }
  expect(await readSent()).toEqual([]);
});

test('un formulaire changé reste ouvert quand on touche un autre ✎, et reprend le focus', async () => {
  const { scrollIntoView } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Lait bio');
  scrollIntoView.mockClear();

  await press(edit('Pain'));

  expect(screen.getAllByRole('form', { name: /Modifier/ })).toEqual([form('Lait')]);
  expect(field('Lait', 'Article').value).toBe('Lait bio');
  const name = field('Lait', 'Article');
  expect(document.activeElement).toBe(name);
  // Rien de sélectionné : la touche suivante remplacerait le texte tapé.
  expect(name.selectionStart).toBe(name.selectionEnd);
  expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });

  // Remis comme au départ, il n'a plus rien à perdre.
  await type(field('Lait', 'Article'), 'Lait');
  await press(edit('Pain'));
  expect(document.activeElement).toBe(field('Pain', 'Article'));
});

test('les autres articles se cochent pendant une modification', async () => {
  const { readSent } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await type(field('Lait', 'Article'), 'Crème');
  await settle(500);

  tap(screen.getByText('Pain'));
  await settle(1_200);

  expect(await readSent()).toEqual([['Pain', { inCart: true }]]);
  expect(boxesOf('Dans le panier (1)')).toBe(1);
  expect(field('Lait', 'Article').value).toBe('Crème');
});

test('« Supprimer » ignore un appui juste après son arrivée, pas le clavier', async () => {
  const { readKept } = await renderItems([milk, bread]);
  await press(edit('Lait'));

  tap(button('Supprimer'));
  await settle();
  expect(await readKept()).toEqual(['Lait', 'Pain']);

  await settle(550);
  tap(button('Supprimer'));
  await settle();
  expect(await readKept()).toEqual(['Pain']);

  await press(edit('Pain'));
  await press(button('Supprimer'));
  expect(await readKept()).toEqual([]);
});

test.each([
  ['arrivé trop tôt', 0, () => {}],
  ['posé à côté', 550, () => vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body)],
])(
  'un appui %s sur « Supprimer » ne prend pas le focus : la saisie continue',
  async (_, delay, prepare) => {
    const { readKept } = await renderItems([milk, bread]);
    await press(edit('Lait'));
    await settle(delay);

    prepare();
    await userEvent.click(button('Supprimer'));
    expect(document.activeElement).toBe(field('Lait', 'Article'));
    await userEvent.keyboard('Crème{Enter}');
    await settle();

    expect(await readKept()).toEqual(['Crème', 'Pain']);
  },
);

test('juste après l’ouverture ou la fermeture, un appui ne coche pas l’article arrivé dessous', async () => {
  const { readSent } = await renderItems([milk, bread]);
  await press(edit('Lait'));

  tap(screen.getByText('Pain'));
  expect(box('Pain').checked).toBe(false);
  await settle(500);

  await press(button('Annuler'));
  tap(screen.getByText('Pain'));
  expect(box('Pain').checked).toBe(false);
  // Un lecteur d'écran ou le clavier ne visent pas un endroit.
  fireEvent.click(box('Pain'));
  expect(box('Pain').checked).toBe(true);
  await settle(500);

  tap(screen.getByText('Lait'), 90, 90);
  expect(box('Lait').checked).toBe(true);
  await settle();
  expect(await readSent()).toHaveLength(2);
});

test('juste après l’ouverture, toucher un champ du formulaire lui donne le focus', async () => {
  await renderItems([milk]);
  await press(edit('Lait'));

  await userEvent.click(field('Lait', 'Quantité'));

  expect(document.activeElement).toBe(field('Lait', 'Quantité'));
});

test('un appui commencé sur « Annuler » ne supprime pas, même fini sur « Supprimer »', async () => {
  const { readKept } = await renderItems([milk, bread]);
  await press(edit('Lait'));
  await settle(550);

  // Les lignes ont bougé entre les deux.
  fireEvent.pointerDown(button('Annuler'));
  fireEvent.click(button('Supprimer'), { detail: 1 });
  await settle();

  expect(await readKept()).toEqual(['Lait', 'Pain']);
  expect(form('Lait')).toBeTruthy();
});

test('un appui dans un formulaire, attiré par Chromium vers la ligne voisine, ne la coche pas', async () => {
  await renderItems([milk, bread]);
  await press(edit('Lait'));
  await settle(550);

  vi.spyOn(document, 'elementFromPoint').mockReturnValueOnce(form('Lait'));
  tap(screen.getByText('Pain'));
  expect(box('Pain').checked).toBe(false);

  tap(screen.getByText('Pain'));
  expect(box('Pain').checked).toBe(true);
});

test('un double appui sur ✎, puis sur « Supprimer », ne touche rien d’autre', async () => {
  const { readKept, readSent } = await renderItems([milk, bread, salt], ({ children }) => (
    <div {...useIgnoreRepeatedTap()}>{children}</div>
  ));

  tap(edit('Lait'), 300, 20);
  // Le second appui tombe sur ce qui est arrivé dessous.
  tap(button('Enregistrer'), 300, 20);
  expect(form('Lait')).toBeTruthy();
  await settle(550);

  tap(button('Supprimer'), 40, 120);
  await settle();
  tap(screen.getByText('Pain'), 40, 120);

  expect(await readKept()).toEqual(['Pain', 'Sel']);
  expect(box('Pain').checked).toBe(false);
  expect(await readSent()).toHaveLength(1);
});
