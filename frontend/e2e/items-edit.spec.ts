import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import {
  addItem,
  deleteItemElsewhere,
  editButton,
  editForm,
  fillDatabase,
  inCart,
  isUncovered,
  itemBox,
  itemRow,
  openForm,
  openNewList,
  overflows,
  press,
  savedInCart,
  sizes,
  smallPhone,
  tapItem,
  toTake,
} from './support/items';
import { letSettle, listTitle } from './support/lists';
import { readTable } from './support/local-database';

const emptyButton = (page: Page) => page.getByRole('button', { name: 'Vider', exact: true });
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Annuler', exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: 'Enregistrer', exact: true });
const deleteButton = (page: Page) => page.getByRole('button', { name: 'Supprimer', exact: true });
const articleField = (page: Page) => page.getByRole('textbox', { name: 'Article', exact: true });
const question = (page: Page) => page.getByText(/C'est définitif/);

/** Les noms des articles non supprimés, dans la base de l'appareil. */
async function savedItems(page: Page) {
  const items = (await readTable(page, 'items')) as { name: string; deletedAt: string | null }[];
  return items.flatMap(({ name, deletedAt }) => (deletedAt === null ? [name] : [])).sort();
}

async function middle(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error('Élément invisible.');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

type Point = Awaited<ReturnType<typeof middle>>;

const scrollToBottom = (page: Page) =>
  page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));

/** Compte les défilements à partir de maintenant : un par image où l'écran a bougé. */
async function countScrolls(page: Page) {
  await page.evaluate(() => {
    const counter = { scrolls: 0 };
    Object.assign(window, { counter });
    let last = window.scrollY;
    requestAnimationFrame(function watch() {
      if (window.scrollY !== last) counter.scrolls += 1;
      last = window.scrollY;
      requestAnimationFrame(watch);
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { counter: { scrolls: number } }).counter.scrolls);
}

/** Le bouton placé sous ce point, s'il y en a un. */
const buttonAt = (page: Page, { x, y }: Point) =>
  page.evaluate(
    ([left = 0, top = 0]) =>
      document.elementFromPoint(left, top)?.closest('button')?.textContent?.trim(),
    [x, y],
  );

const names = (count: number) =>
  Array.from({ length: count }, (_, index) => `Article ${index + 1} fin`);

/** Met ces articles dans le panier, et attend qu'ils y soient montrés. */
async function putInCart(page: Page, items: string[]) {
  for (const name of items) await tapItem(page, name);
  await expect(inCart(page)).toHaveCount(items.length);
  await letSettle(page);
}

for (const { device, viewport } of [...sizes, smallPhone]) {
  test.describe(device, () => {
    test.use({ viewport, hasTouch: true });

    const tapAt = (page: Page, { x, y }: Point) =>
      device === 'PC' ? page.mouse.click(x, y) : page.touchscreen.tap(x, y);

    test('sans rien pouvoir envoyer : modifier, supprimer, vider, recharger et relire', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel', 'Œufs', 'Thé']);
      await putInCart(page, ['Œufs', 'Thé']);
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      await context.route('**/api/sync/**', (route) => route.abort());

      const form = await openForm(page, 'Lait');
      await form.getByRole('textbox', { name: 'Article' }).fill('Crème');
      await form.getByRole('textbox', { name: 'Quantité' }).fill('20 cl');
      await form.getByRole('textbox', { name: 'Quantité' }).press('Enter');
      await expect(itemRow(page, 'Crème')).toContainText('20 cl');
      await expect(editButton(page, 'Crème')).toBeFocused();

      await letSettle(page);
      await openForm(page, 'Pain');
      await deleteButton(page).click();
      await expect(itemBox(page, 'Sel')).toBeFocused();
      await expect(toTake(page)).toHaveCount(2);

      await letSettle(page);
      await emptyButton(page).click();
      await expect(question(page)).toHaveText(
        "Supprimer les 2 articles du panier ? C'est définitif.",
      );
      await expect(cancelButton(page)).toBeFocused();
      await letSettle(page);
      await emptyButton(page).click();
      await expect(page.getByRole('heading', { name: /Dans le panier/ })).toHaveCount(0);
      await expect(listTitle(page, 'Courses')).toBeFocused();
      await page.reload();

      await expect(toTake(page)).toHaveCount(2);
      await expect(itemRow(page, 'Crème')).toContainText('20 cl');
      await expect(inCart(page)).toHaveCount(0);
      expect(await savedItems(page)).toEqual(['Crème', 'Sel']);

      // Le serveur reçoit tout : ce qu'il rend ne ramène rien.
      await context.unrouteAll();
      await page.reload();
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      await expect(toTake(page)).toHaveCount(2);
      await expect(page.getByRole('main').getByRole('checkbox')).toHaveCount(2);
    });

    test('le formulaire se montre en entier en un seul défilement, « Supprimer » loin du doigt', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, names(16));
      const last = 'Article 16 fin';
      const tryRow = async (name: string) => {
        const pencil = await middle(editButton(page, name).locator('svg'));
        const readScrolls = await countScrolls(page);
        await tapAt(page, pencil);
        await expect(articleField(page)).toBeFocused();
        await letSettle(page);

        expect(await readScrolls()).toBeLessThanOrEqual(1);
        for (const part of [articleField(page), deleteButton(page), saveButton(page)]) {
          expect(await isUncovered(part), name).toBe(true);
        }
        expect(await isUncovered(editForm(page, name)), name).toBe(true);
        expect(await buttonAt(page, pencil), name).not.toBe('Supprimer');
        expect(await overflows(page)).toBe(false);
        await cancelButton(page).click();
        await expect(editButton(page, name)).toBeFocused();
        await letSettle(page);
      };

      await page.evaluate(() => window.scrollTo(0, 0));
      await tryRow('Article 1 fin');
      await scrollToBottom(page);
      await tryRow(last);

      // Une ligne à moitié sous la barre, puis une ligne coupée par le haut de l'écran.
      const middleRow = itemRow(page, 'Article 9 fin');
      for (const edge of ['bar', 'top']) {
        await middleRow.evaluate((row, isBar) => {
          const { top, height } = row.getBoundingClientRect();
          const bar = [...document.querySelectorAll('main form')].at(-1)?.parentElement;
          const barTop = bar?.getBoundingClientRect().top ?? 0;
          window.scrollBy(0, isBar ? top + height * 0.7 - barTop : top + height * 0.3);
        }, edge === 'bar');
        await letSettle(page);
        await tryRow('Article 9 fin');
      }

      // Le dernier du panier, sous le bouton « Vider ».
      await putInCart(page, ['Article 1 fin', 'Article 2 fin']);
      await scrollToBottom(page);
      await letSettle(page);
      await tryRow('Article 2 fin');
    });

    test('« Vider » : la question se montre en entier, et le bouton qui supprime est loin du doigt', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, names(14));
      await putInCart(page, ['Article 1 fin', 'Article 2 fin']);

      for (const place of ['près de la barre', 'en haut', 'tout en bas']) {
        if (place === 'tout en bas') await scrollToBottom(page);
        else {
          await emptyButton(page).evaluate((button, isLow) => {
            const { top, bottom } = button.getBoundingClientRect();
            const bar = [...document.querySelectorAll('main form')].at(-1)?.parentElement;
            const barTop = bar?.getBoundingClientRect().top ?? 0;
            window.scrollBy(0, isLow ? bottom - barTop + 8 : top + 8);
          }, place === 'près de la barre');
        }
        await letSettle(page);
        const button = await emptyButton(page).boundingBox();
        if (!button) throw new Error('« Vider » invisible.');
        const point = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
        const readScrolls = await countScrolls(page);
        await tapAt(page, point);
        await expect(cancelButton(page)).toBeFocused();
        await letSettle(page);

        expect(await readScrolls(), place).toBeLessThanOrEqual(1);
        expect(await isUncovered(question(page)), place).toBe(true);
        expect(await isUncovered(emptyButton(page)), place).toBe(true);
        expect(await buttonAt(page, point), place).not.toBe('Vider');
        await tapAt(page, await middle(cancelButton(page)));
        await expect(emptyButton(page)).toBeFocused();
        await letSettle(page);
      }
      expect(await savedItems(page)).toHaveLength(14);
    });

    test('deux appuis à 120 ms : le second ne touche pas l’article que le premier a amené dessous', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, names(14));
      await putInCart(page, ['Article 1 fin']);
      await scrollToBottom(page);
      await letSettle(page);
      const all = await savedItems(page);
      /** Touche `part`, puis aussitôt la place qu'avait la case de `name`. */
      const tapThenRow = async (part: Locator, name: string) => {
        const target = await middle(part);
        const next = await middle(itemBox(page, name));
        await tapAt(page, target);
        await page.waitForTimeout(120);
        await tapAt(page, next);
        // Rien n'arrive : il faut laisser le temps à un cochage ou à une suppression de trop.
        await letSettle(page);
      };

      await tapThenRow(editButton(page, 'Article 11 fin').locator('svg'), 'Article 12 fin');
      await expect(editForm(page, 'Article 11 fin')).toBeVisible();
      await tapThenRow(cancelButton(page), 'Article 13 fin');
      await expect(editForm(page, 'Article 11 fin')).toHaveCount(0);
      await tapThenRow(emptyButton(page), 'Article 1 fin');
      await expect(question(page)).toBeVisible();
      await tapThenRow(cancelButton(page), 'Article 14 fin');
      await expect(question(page)).toHaveCount(0);
      expect(await savedItems(page)).toEqual(all);

      await openForm(page, 'Article 11 fin');
      await tapThenRow(deleteButton(page), 'Article 13 fin');
      await openForm(page, 'Article 14 fin');
      await tapThenRow(deleteButton(page), 'Article 1 fin');

      const gone = ['Article 11 fin', 'Article 14 fin'];
      expect(await savedItems(page)).toEqual(all.filter((name) => !gone.includes(name)));
      expect(await savedInCart(page)).toEqual(['Article 1 fin']);
    });

    test('un appui à côté d’un bouton qui supprime ne supprime rien', async ({
      page,
      context,
      browserName,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel', 'Œufs', 'Thé']);
      await putInCart(page, ['Œufs', 'Thé']);
      const all = await savedItems(page);
      /** Tous les 3 px autour du bouton. Chaque appui est loin du précédent, pour ne pas passer pour un double. */
      const tapBeside = async (button: Locator) => {
        const box = await button.boundingBox();
        if (!box) throw new Error('Bouton invisible.');
        const { x, y, width, height } = box;
        for (let gap = 1; gap <= 13; gap += 3) {
          for (const point of [
            { x: x - gap, y: y + height / 2 },
            { x: x + width + gap, y: y + height / 2 },
            { x: x + width / 2, y: y + height + gap },
          ]) {
            // La largeur d'un vrai doigt : Chromium cherche alors un bouton à 15 px à la ronde.
            const release = await press(page, browserName, point.x, point.y, 22);
            await release();
          }
        }
      };

      await openForm(page, 'Pain');
      // Dessous, le bord du formulaire ou de la question, puis un article tout près.
      await tapBeside(deleteButton(page));
      await expect(editForm(page, 'Pain')).toBeVisible();
      await cancelButton(page).click();
      await letSettle(page);
      await emptyButton(page).click();
      await letSettle(page);
      await tapBeside(emptyButton(page));
      await expect(question(page)).toBeVisible();

      // Rien n'arrive : il faut laisser le temps à une suppression de trop.
      await letSettle(page);
      expect(await savedItems(page)).toEqual(all);
      expect(await savedInCart(page)).toEqual(['Thé', 'Œufs']);
      // Dans le bouton, le même doigt supprime.
      const { x, y } = await middle(emptyButton(page));
      const release = await press(page, browserName, x, y, 22);
      await release();
      await expect(inCart(page)).toHaveCount(0);
    });

    test('un double appui sur chaque bouton ne compte qu’une fois', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel', 'Œufs', 'Thé']);
      await putInCart(page, ['Œufs', 'Thé']);
      const doubleTap = async (part: Locator) => {
        const point = await middle(part);
        await tapAt(page, point);
        await page.waitForTimeout(80);
        await tapAt(page, point);
        await letSettle(page);
      };

      await doubleTap(editButton(page, 'Lait').locator('svg'));
      await expect(editForm(page, 'Lait')).toBeVisible();
      await doubleTap(deleteButton(page));
      expect(await savedItems(page)).toEqual(['Pain', 'Sel', 'Thé', 'Œufs']);
      await doubleTap(emptyButton(page));
      await expect(question(page)).toBeVisible();
      await doubleTap(emptyButton(page));

      await expect(toTake(page)).toHaveCount(2);
      expect(await savedItems(page)).toEqual(['Pain', 'Sel']);
      expect(await savedInCart(page)).toEqual([]);
    });
  });
}

// Doigt posé sur le premier bouton, un changement venu d'ailleurs amène un bouton rouge dessous.
test('un appui commencé sur « Annuler » ne supprime pas l’article, même si « Supprimer » arrive dessous', async ({
  page,
  context,
  browserName,
  signIn,
}) => {
  // Étroit, « Supprimer » est sous « Annuler » : une ligne de moins au-dessus l'amène à sa place. Haut, l'écran
  // ne défile pas.
  await page.setViewportSize({ width: 320, height: 844 });
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Sel']);
  await openForm(page, 'Pain');
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  const cancel = await cancelButton(page).boundingBox();
  if (!cancel) throw new Error('« Annuler » invisible.');
  const point = { x: cancel.x + 10, y: cancel.y + cancel.height / 2 };

  const release = await press(page, browserName, point.x, point.y);
  await deleteItemElsewhere(page, 'Lait');
  // Lu souvent : le second appui doit suivre l'arrivée du bouton de moins de 500 ms.
  await expect.poll(() => buttonAt(page, point), { intervals: [50] }).toBe('Supprimer');
  await release();
  // Un second appui, entier et ailleurs dans le bouton : il vient d'arriver, personne ne le visait.
  await page.mouse.click(point.x + 40, point.y);

  // Rien n'arrive : il faut laisser le temps à une suppression de trop.
  await page.waitForTimeout(300);
  expect(await savedItems(page)).toEqual(['Pain', 'Sel']);
  await expect(editForm(page, 'Pain')).toBeVisible();
});

test('un appui refusé sur un bouton qui supprime ne prend pas le focus : la saisie continue', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Œufs']);
  await putInCart(page, ['Œufs']);
  /** L'écran bouge sans arrêt : l'appui est refusé à coup sûr, même sur une machine lente. */
  const shake = (isOn: boolean) =>
    page.evaluate((isStarting) => {
      const shaken = window as unknown as { shaking?: number };
      window.clearInterval(shaken.shaking);
      if (!isStarting) return;
      shaken.shaking = window.setInterval(() => {
        const { style } = document.body;
        style.paddingTop = style.paddingTop === '1px' ? '0px' : '1px';
      }, 50);
    }, isOn);
  const tapRefused = async (button: Locator) => {
    await shake(true);
    await page.waitForTimeout(100);
    const { x, y } = await middle(button);
    await page.mouse.click(x, y);
    await shake(false);
  };

  await openForm(page, 'Pain');
  await articleField(page).press('End');
  await tapRefused(deleteButton(page));
  await expect(articleField(page)).toBeFocused();
  await page.keyboard.type('s');
  await page.keyboard.press('Enter');
  await expect(itemBox(page, 'Pains')).toBeVisible();

  // Le formulaire vient de se fermer : trop tôt, l'appui n'ouvrirait pas la question.
  await letSettle(page);
  await emptyButton(page).click();
  await expect(question(page)).toBeVisible();
  await letSettle(page);
  await tapRefused(emptyButton(page));
  await expect(cancelButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(question(page)).toHaveCount(0);
  expect(await savedItems(page)).toEqual(['Lait', 'Pains', 'Œufs']);
});

test('un appui commencé dans le vide n’ouvre pas la question de « Vider » arrivé dessous', async ({
  page,
  context,
  browserName,
  signIn,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Œufs']);
  await putInCart(page, ['Œufs']);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  const button = await emptyButton(page).boundingBox();
  if (!button) throw new Error('« Vider » invisible.');
  // Au milieu de l'écart entre les deux parties de la liste : plus près, Chromium attirerait l'appui.
  const point = { x: button.x + button.width / 2, y: button.y - 12 };

  const release = await press(page, browserName, point.x, point.y);
  await deleteItemElsewhere(page, 'Lait');
  await expect(itemBox(page, 'Lait')).toHaveCount(0);
  await expect.poll(() => buttonAt(page, point)).toBe('Vider');
  await release();

  await page.waitForTimeout(300);
  await expect(question(page)).toHaveCount(0);
});

test('un texte tapé survit à tout, sauf à « Annuler », Échap ou « Supprimer »', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Sel']);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  // Sans texte tapé, un formulaire laisse sa place au suivant, placé avant ou après lui.
  for (const name of ['Sel', 'Lait', 'Pain']) await openForm(page, name);
  await expect(articleField(page)).toHaveCount(1);
  await articleField(page).fill('Pain complet');

  // Une synchro, un autre article coché, un autre ✎, un ajout.
  await deleteItemElsewhere(page, 'Lait');
  await expect(itemBox(page, 'Lait')).toHaveCount(0);
  await letSettle(page);
  await tapItem(page, 'Sel');
  await expect(inCart(page)).toHaveCount(1);
  await letSettle(page);
  await editButton(page, 'Sel').click();
  await expect(articleField(page)).toBeFocused();
  await letSettle(page);
  await addItem(page, 'Farine');
  await letSettle(page);
  await expect(articleField(page)).toHaveValue('Pain complet');

  // Une base pleine.
  const free = await fillDatabase(page);
  await saveButton(page).click();
  await expect(page.getByRole('alert')).toHaveText("L'article n'a pas été modifié.");
  await deleteButton(page).click();
  await expect(page.getByRole('alert')).toHaveText("L'article n'a pas été supprimé.");
  await expect(articleField(page)).toHaveValue('Pain complet');
  await free();
  await saveButton(page).click();
  await expect(itemBox(page, 'Pain complet')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('une base pleine : le panier reste, et l’écran le dit sans rien déplacer', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Œufs', 'Thé']);
  await putInCart(page, ['Œufs', 'Thé']);
  await emptyButton(page).click();
  await letSettle(page);
  const row = await itemRow(page, 'Œufs').boundingBox();
  await fillDatabase(page);

  await emptyButton(page).click();

  await expect(page.getByRole('alert')).toHaveText("Le panier n'a pas été vidé.");
  await expect(question(page)).toBeVisible();
  await expect(cancelButton(page)).toBeFocused();
  expect(await itemRow(page, 'Œufs').boundingBox()).toEqual(row);
  expect(await savedItems(page)).toEqual(['Lait', 'Thé', 'Œufs']);
});

test('une sélection commencée dans un champ peut finir hors du formulaire', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait demi-écrémé', 'Pain']);
  await openForm(page, 'Lait demi-écrémé');
  const field = await articleField(page).boundingBox();
  const end = await middle(saveButton(page));
  if (!field) throw new Error('Champ invisible.');
  await articleField(page).press('End');

  await page.mouse.move(field.x + 14, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();

  const selected = await articleField(page).evaluate((input: HTMLInputElement) =>
    input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
  );
  expect(selected).toBe('Lait demi-écrémé');
  await expect(editForm(page, 'Lait demi-écrémé')).toBeVisible();
  expect(await readTable(page, 'items')).toHaveLength(2);
});

test('Maj+Tab vers un champ coupé par le haut de l’écran montre aussi son étiquette', async ({
  page,
  context,
  browserName,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, names(24));
  const form = await openForm(page, 'Article 12 fin');
  const quantity = form.getByRole('textbox', { name: 'Quantité' });
  await saveButton(page).focus();
  await quantity.evaluate((field) => window.scrollBy(0, field.getBoundingClientRect().top + 10));
  await expect(quantity).not.toBeInViewport({ ratio: 1 });

  await page.keyboard.press('Shift+Tab');

  await expect(quantity).toBeFocused();
  // WebKit ne défile pas pour un champ en partie visible.
  if (browserName === 'chromium') {
    await expect.poll(() => isUncovered(form.getByText('Quantité', { exact: true }))).toBe(true);
  }
});

test('au clavier : ✎, modifier, renoncer, supprimer et vider', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Œufs']);
  await putInCart(page, ['Œufs']);

  await itemBox(page, 'Lait').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(articleField(page)).toBeFocused();
  await page.keyboard.type('Crème');
  await page.keyboard.press('Escape');
  await expect(editButton(page, 'Lait')).toBeFocused();
  // Sans nom, « Enregistrer » ne fait rien, et la saisie reste.
  await page.keyboard.press('Space');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Tab');
  await page.keyboard.type('3');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(saveButton(page)).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Quantité' }).first()).toHaveValue('3');
  await page.keyboard.press('Escape');
  await expect(editButton(page, 'Lait')).toBeFocused();
  // Les touches qui ajoutent un article : elles ne doivent surtout pas le supprimer ici.
  await page.keyboard.press('Space');
  await page.keyboard.type('Crème');
  await page.keyboard.press('Tab');
  await page.keyboard.type('20 cl');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(editButton(page, 'Crème')).toBeFocused();
  await expect(itemRow(page, 'Crème')).toContainText('20 cl');
  expect(await savedItems(page)).toEqual(['Crème', 'Pain', 'Œufs']);

  // « Supprimer » vient en dernier. Le clavier ne vise pas un endroit : aucune attente.
  await page.keyboard.press('Enter');
  for (const _ of ['Quantité', 'Enregistrer', 'Annuler', 'Supprimer']) {
    await page.keyboard.press('Tab');
  }
  await expect(deleteButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(itemBox(page, 'Pain')).toBeFocused();
  expect(await savedItems(page)).toEqual(['Pain', 'Œufs']);

  await emptyButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(cancelButton(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(listTitle(page, 'Courses')).toBeFocused();
  expect(await savedItems(page)).toEqual(['Pain']);
});
