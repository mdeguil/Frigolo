import type { PushRequest } from '@frigolo/shared';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import {
  addItem,
  addItemElsewhere,
  deleteItemElsewhere,
  editButton,
  editForm,
  fillDatabase,
  inCart,
  isUncovered,
  itemBox,
  itemRow,
  letSettle,
  middleOf,
  nameField,
  openNewList,
  overflows,
  press,
  quantityField,
  savedInCart,
  sizes,
  smallPhone,
  tapItem,
  toTake,
} from './support/items';
import { createList, listRow, listTitle, openList, showLists } from './support/lists';
import { readTable } from './support/local-database';

const addButton = (page: Page) => page.getByRole('button', { name: 'Ajouter', exact: true });
const mark = (page: Page) => page.getByText('Pas encore envoyé', { exact: true });

/** La hauteur de la page, son défilement et la place de chaque ligne. */
const readLayout = (page: Page) =>
  page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    scroll: window.scrollY,
    rows: [...document.querySelectorAll('main li')].map((row) => row.getBoundingClientRect().top),
  }));

/**
 * Fait défiler jusqu'à ce qu'un bord coupe une ligne, et rend les lignes visibles les plus proches de ce
 * bord, avec un point à toucher dans leur partie visible.
 */
function cutRow(page: Page, edge: 'bar' | 'top', target: 'case' | 'nom') {
  return nameField(page).evaluate(
    (field, { edge, target }) => {
      // Le message d'échec est au-dessus de la barre.
      const bar =
        document.querySelector('main [role=alert]') ?? field.closest('form')?.parentElement;
      const barTop = bar?.getBoundingClientRect().top;
      const boxes = [...document.querySelectorAll<HTMLElement>('main li input[type=checkbox]')];
      const middle = boxes[15]?.closest('li')?.getBoundingClientRect();
      if (barTop === undefined || !middle) throw new Error('Écran incomplet.');
      window.scrollBy(0, edge === 'bar' ? middle.top + 16 - barTop : middle.bottom - 10);
      const rows = boxes.flatMap((box) => {
        const row = box.closest('li');
        if (!row) return [];
        const { top, bottom, left, width } = row.getBoundingClientRect();
        const [from, to] = [Math.max(top, 0), Math.min(bottom, barTop)];
        if (to - from < 4) return [];
        const { left: boxLeft, width: boxWidth } = box.getBoundingClientRect();
        const x = target === 'case' ? boxLeft + boxWidth / 2 : left + width / 2;
        const name = row.textContent?.match(/Article \d+/)?.[0] ?? '';
        return [{ name, x, y: (from + to) / 2 }];
      });
      return {
        rows: edge === 'bar' ? rows.slice(-5).reverse() : rows.slice(0, 3),
        scroll: window.scrollY,
      };
    },
    { edge, target },
  );
}

/** Retient les cases qui changent, dans l'ordre. */
const recordToggled = (page: Page) =>
  page.evaluate(() => {
    const toggled: string[] = [];
    Object.assign(window, { toggled });
    document.addEventListener('change', ({ target }) => {
      const row = (target as Element).closest('main li');
      if (row) toggled.push(row.textContent?.match(/Article \d+/)?.[0] ?? '');
    });
  });

const resetToggled = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { toggled: string[] }).toggled.length = 0;
  });

/** Les cases qui ont changé depuis `resetToggled`, et où en est l'écran. */
const readTap = (page: Page) =>
  page.evaluate(() => ({
    toggled: [...(window as unknown as { toggled: string[] }).toggled],
    scroll: window.scrollY,
  }));

for (const { device, viewport } of sizes) {
  test.describe(device, () => {
    test.use({ viewport, hasTouch: true });

    test('ajouter trois articles au clavier, sans quitter le champ', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, []);
      await expect(page.getByText("Aucun article pour l'instant.")).toBeVisible();
      // Même sans article, le formulaire est en bas de l'écran.
      const field = await nameField(page).boundingBox();
      expect((field?.y ?? 0) + (field?.height ?? 0)).toBeGreaterThan(viewport.height - 48);
      for (const input of [nameField(page), quantityField(page)]) {
        // En dessous, l'iPhone zoome sur le champ.
        await expect(input).toHaveCSS('font-size', '16px');
      }

      await nameField(page).click();
      await page.keyboard.type('Lait');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expect(nameField(page)).toHaveValue('');
      await page.keyboard.type('Farine');
      await page.keyboard.press('Tab');
      await page.keyboard.type('500 g');
      await page.keyboard.press('Enter');
      await expect(nameField(page)).toBeFocused();
      await expect(quantityField(page)).toHaveValue('');
      await page.keyboard.type('Pain');
      await page.keyboard.press('Enter');

      await expect(itemRow(page, 'Pain')).toBeVisible();
      await expect(page.getByRole('main').getByRole('checkbox')).toHaveCount(3);
      await expect(itemRow(page, 'Farine')).toContainText('500 g');
      await expect(nameField(page)).toBeFocused();
      await expect(page.getByText("Aucun article pour l'instant.")).toHaveCount(0);
      expect(await readTable(page, 'items')).toHaveLength(3);
      // Envoyés, ils ne portent plus de repère.
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      await expect(mark(page)).toHaveCount(0);
    });

    test('avec 40 articles, la barre d’ajout ne cache ni l’article ajouté ni la ligne qui a le focus', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, []);
      for (let index = 1; index <= 40; index += 1) {
        await addItem(page, `Article ${index} fin`);
        await expect.poll(() => isUncovered(itemRow(page, `Article ${index} fin`))).toBe(true);
      }
      await expect(nameField(page)).toBeInViewport({ ratio: 1 });

      // Du haut vers le bas, puis en remontant, au clavier. Chaque ligne a deux arrêts : sa case et ✎.
      const reach = async (key: 'Tab' | 'Shift+Tab', index: number) => {
        const name = `Article ${index} fin`;
        const stops = [itemBox(page, name), editButton(page, name)];
        for (const stop of key === 'Tab' ? stops : stops.reverse()) {
          await page.keyboard.press(key);
          await expect(stop).toBeFocused();
          await expect.poll(() => isUncovered(itemRow(page, name))).toBe(true);
        }
      };
      const tabThrough = async (count: number) => {
        await editButton(page, 'Article 1 fin').focus();
        for (let index = 2; index <= count; index += 1) await reach('Tab', index);
        await itemBox(page, `Article ${count} fin`).focus();
        for (let index = count - 1; index >= 1; index -= 1) await reach('Shift+Tab', index);
      };
      await tabThrough(40);

      // Le message d'échec cache ce qui est juste au-dessus de la barre, plus encore sur un écran étroit.
      await fillDatabase(page);
      await nameField(page).fill('Farine');
      await nameField(page).press('Enter');
      await tapItem(page, 'Article 40 fin');
      await expect(page.getByRole('alert')).toHaveText("Le changement n'a pas été enregistré.");
      for (const width of [viewport.width, 320]) {
        await page.setViewportSize({ ...viewport, width });
        await tabThrough(25);
      }
    });

    test('un appui ne fait jamais défiler, même sur une ligne à moitié cachée', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      const names = Array.from({ length: 30 }, (_, index) => `Article ${index + 1} fin`);
      await openNewList(page, names);
      await recordToggled(page);
      const tap = (x: number, y: number) =>
        device === 'PC' ? page.mouse.click(x, y) : page.touchscreen.tap(x, y);

      const tapVisibleRows = async () => {
        // Une ligne à moitié sous la barre, puis une ligne dont il ne reste que le bas en haut de l'écran.
        for (const edge of ['bar', 'top'] as const) {
          for (const target of ['case', 'nom'] as const) {
            await page.waitForTimeout(500);
            const { rows, scroll } = await cutRow(page, edge, target);
            for (const { name, x, y } of rows) {
              // Le focus vient d'un champ, comme après un ajout.
              await nameField(page).focus();
              await page.keyboard.type('a');
              await resetToggled(page);
              await tap(x, y);
              expect(await readTap(page), `${edge}, ${target}`).toEqual({
                toggled: [name],
                scroll,
              });
            }
          }
        }
        // Deux lignes voisines, l'une après l'autre sans attendre.
        await page.waitForTimeout(500);
        const { rows, scroll } = await cutRow(page, 'bar', 'nom');
        const [, first, second] = rows;
        if (!first || !second) throw new Error('Lignes invisibles.');
        await resetToggled(page);
        await tap(first.x, first.y);
        await page.waitForTimeout(120);
        await tap(second.x, second.y);
        expect(await readTap(page)).toEqual({ toggled: [first.name, second.name], scroll });
      };
      await tapVisibleRows();

      // Avec un message d'échec au-dessus de la barre.
      await fillDatabase(page);
      await nameField(page).press('Enter');
      await tapItem(page, 'Article 1 fin');
      await expect(page.getByRole('alert')).toHaveText("Le changement n'a pas été enregistré.");
      await tapVisibleRows();
    });

    test('un appui au bord d’une ligne coche celle-ci, pas sa voisine', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel']);
      const row = await itemRow(page, 'Pain').boundingBox();
      const box = await itemBox(page, 'Pain').boundingBox();
      if (!row || !box) throw new Error('Ligne invisible.');
      const x = box.x + box.width / 2;

      // Chromium attire un appui au doigt vers une petite cible proche, comme la case d'à côté.
      await page.touchscreen.tap(x, row.y + 3);
      await expect(itemBox(page, 'Pain')).toBeChecked();
      await page.touchscreen.tap(x, row.y + row.height - 4);
      await expect(itemBox(page, 'Pain')).not.toBeChecked();
      await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
    });

    test('cocher barre tout de suite, puis passe dans le panier ; décocher en ressort', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel']);

      const { x, y } = await middleOf(page, 'Lait');
      await page.mouse.click(x, y);

      await expect(itemBox(page, 'Lait')).toBeChecked();
      await expect(page.getByText('Lait', { exact: true })).toHaveCSS(
        'text-decoration-line',
        'line-through',
      );
      // Encore à sa place.
      await expect(toTake(page)).toHaveCount(3);
      await expect(page.getByRole('heading', { name: 'Dans le panier (1)' })).toBeVisible();
      await expect(toTake(page)).toHaveCount(2);
      await expect(inCart(page)).toHaveAccessibleName(/Lait/);
      expect(await savedInCart(page)).toEqual(['Lait']);

      await letSettle(page);
      await tapItem(page, 'Lait');
      await expect(itemBox(page, 'Lait')).not.toBeChecked();
      await expect(toTake(page)).toHaveCount(3);
      await expect(page.getByRole('heading', { name: /Dans le panier/ })).toHaveCount(0);
      expect(await savedInCart(page)).toEqual([]);
    });

    test('un double appui au doigt sur le premier article ne coche que lui', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel']);
      const { x, y } = await middleOf(page, 'Lait');

      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(80);
      await page.touchscreen.tap(x, y);

      await expect(inCart(page)).toHaveCount(1);
      await expect(inCart(page)).toBeChecked();
      expect(await savedInCart(page)).toEqual(['Lait']);
    });

    test('un double appui sur « J’ai compris » ne coche pas l’article monté dessous', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel']);
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      // Le serveur ne refuse pas sur commande : sa réponse est remplacée.
      await page.route('**/api/sync/push', (route) => {
        const { entries } = route.request().postDataJSON() as PushRequest;
        const refused = entries.map(({ seq, table, rowId }) => ({
          seq,
          table,
          rowId,
          reason: 'invalid',
          row: null,
        }));
        return route.fulfill({ json: { lastSeq: entries.at(-1)?.seq, refused } });
      });
      await nameField(page).fill('Farine');
      await nameField(page).press('Enter');
      const understood = page.getByRole('button', { name: "J'ai compris" });
      const button = await understood.boundingBox({ timeout: 5_000 });
      if (!button) throw new Error('Message invisible.');
      const x = button.x + button.width / 2;
      const y = button.y + button.height / 2;
      await expect(page.getByRole('main').getByRole('checkbox')).toHaveCount(3);
      // Un cochage de trop doit se voir, et non être refusé à son tour.
      await page.unroute('**/api/sync/push');
      // Le départ de « Farine » n'est plus récent : seul le double appui peut arrêter le second.
      await letSettle(page);

      const tap = () => (device === 'PC' ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));
      await tap();
      await expect(understood).toHaveCount(0);
      await tap();

      // Rien n'arrive : il faut laisser le temps à un cochage de trop.
      await page.waitForTimeout(300);
      await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
      expect(await savedInCart(page)).toEqual([]);
      // Un article est bien monté à la place du bouton.
      const under = await page.evaluate(
        ([left = 0, top = 0]) => document.elementFromPoint(left, top)?.closest('main li label'),
        [x, y],
      );
      expect(under).not.toBeNull();
    });

    test('deux appuis à 120 ms sur le premier et le troisième cochent ces deux-là', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain', 'Sel', 'Œufs']);
      const first = await middleOf(page, 'Lait');
      const third = await middleOf(page, 'Sel');

      await page.touchscreen.tap(first.x, first.y);
      await page.waitForTimeout(120);
      await page.touchscreen.tap(third.x, third.y);

      await expect(itemBox(page, 'Lait')).toBeChecked();
      await expect(itemBox(page, 'Sel')).toBeChecked();
      await expect(inCart(page)).toHaveCount(2);
      expect(await savedInCart(page)).toEqual(['Lait', 'Sel']);
    });

    test('un nom de 200 caractères sans espace et une quantité de 50 tiennent dans l’écran', async ({
      page,
      context,
      signIn,
    }) => {
      const name = 'a'.repeat(200);
      const quantity = 'c'.repeat(50);
      await signIn(context);
      await openNewList(page, []);
      await addItem(page, name, quantity);

      for (const width of [viewport.width, 320]) {
        await page.setViewportSize({ ...viewport, width });
        expect(await overflows(page)).toBe(false);
        // La case et ✎ sont au milieu d'une ligne qui peut dépasser l'écran.
        const pencil = editButton(page, name).locator('svg');
        const parts = [itemBox(page, name), page.getByText(quantity, { exact: true }), pencil];
        for (const part of parts) {
          await part.scrollIntoViewIfNeeded();
          await expect(part).toBeInViewport({ ratio: 1 });
        }
        for (const part of [nameField(page), quantityField(page), addButton(page)]) {
          await expect(part).toBeInViewport({ ratio: 1 });
        }
      }
      // Sur la case même : un long nom ne doit pas la pousser hors de sa ligne.
      const box = await itemBox(page, name).boundingBox();
      if (!box) throw new Error('Case invisible.');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(inCart(page)).toBeChecked();
      expect(await overflows(page)).toBe(false);

      // Le crayon même, puis le formulaire.
      await letSettle(page);
      const pencil = await editButton(page, name).locator('svg').boundingBox();
      if (!pencil) throw new Error('Crayon invisible.');
      await page.mouse.click(pencil.x + pencil.width / 2, pencil.y + pencil.height / 2);
      await expect(editForm(page, name).getByRole('textbox', { name: 'Article' })).toBeFocused();
      for (const part of ['Supprimer', 'Annuler', 'Enregistrer']) {
        const button = editForm(page, name).getByRole('button', { name: part });
        await expect(button).toBeInViewport({ ratio: 1 });
      }
      expect(await overflows(page)).toBe(false);
    });

    test('sous un nom de liste de 200 caractères, le formulaire reste à l’écran', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, ['Lait', 'Pain'], 'a'.repeat(200));

      for (const size of [viewport, { width: 320, height: 568 }]) {
        await page.setViewportSize(size);
        await page.evaluate(() => window.scrollTo(0, 0));
        for (const part of [nameField(page), quantityField(page), addButton(page)]) {
          await expect(part).toBeInViewport({ ratio: 1 });
          expect(await isUncovered(part)).toBe(true);
        }
      }
      await addItem(page, 'Sel');
      await expect.poll(() => isUncovered(itemRow(page, 'Sel'))).toBe(true);
    });

    test('sans rien pouvoir envoyer : ajouter, cocher, décocher, recharger et relire', async ({
      page,
      context,
      signIn,
    }) => {
      await signIn(context);
      await openNewList(page, []);
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      await context.route('**/api/sync/**', (route) => route.abort());

      await addItem(page, 'Lait', '2');
      await addItem(page, 'Pain');
      await addItem(page, 'Sel');
      await tapItem(page, 'Lait');
      await tapItem(page, 'Pain');
      await expect(inCart(page)).toHaveCount(2);
      await letSettle(page);
      await tapItem(page, 'Pain');
      await expect(inCart(page)).toHaveCount(1);
      await page.reload();

      await expect(toTake(page)).toHaveCount(2);
      await expect(inCart(page)).toHaveAccessibleName(/Lait/);
      await expect(inCart(page)).toBeChecked();
      await expect(itemRow(page, 'Lait')).toContainText('2');
      await expect(mark(page)).toHaveCount(3);

      await context.unrouteAll();
      await page.reload();
      await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
      await expect(mark(page)).toHaveCount(0);
      await expect(inCart(page)).toHaveAccessibleName(/Lait/);
    });
  });
}

for (const { device, viewport } of [...sizes, smallPhone]) {
  for (const isFreed of [true, false]) {
    test(`${device}, page tout en bas : un message d’échec ne déplace rien, ${isFreed ? 'puis l’enregistrement remarche' : 'la base reste pleine'}`, async ({
      page,
      context,
      signIn,
    }) => {
      await page.setViewportSize(viewport);
      await signIn(context);
      const names = Array.from({ length: 20 }, (_, index) => `Article ${index + 1} fin`);
      await openNewList(page, names);
      await recordToggled(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const layout = await readLayout(page);
      const free = await fillDatabase(page);

      await nameField(page).fill('Farine');
      await nameField(page).press('Enter');
      await expect(page.getByRole('alert')).toHaveText("L'article n'a pas été enregistré.");
      expect(await readLayout(page)).toEqual(layout);
      expect(await isUncovered(itemRow(page, 'Article 20 fin'))).toBe(true);

      // Un seul message, le plus récent.
      const last = await middleOf(page, 'Article 20 fin');
      await page.mouse.click(last.x, last.y);
      await expect(page.getByRole('alert')).toHaveText("Le changement n'a pas été enregistré.");
      expect(await readLayout(page)).toEqual(layout);
      expect(await isUncovered(itemRow(page, 'Article 20 fin'))).toBe(true);

      // Jusqu'à son bord, la dernière ligne répond. Au-delà du délai où un second appui est ignoré.
      await page.waitForTimeout(500);
      await resetToggled(page);
      const row = await itemRow(page, 'Article 20 fin').boundingBox();
      if (!row) throw new Error('Ligne invisible.');
      await page.mouse.click(last.x, row.y + row.height - 2);
      expect((await readTap(page)).toggled).toEqual(['Article 20']);
      await expect(page.getByRole('alert')).toHaveText("Le changement n'a pas été enregistré.");

      if (isFreed) await free();
      const first = await middleOf(page, 'Article 18 fin');
      const second = await middleOf(page, 'Article 17 fin');
      await resetToggled(page);
      await page.mouse.click(first.x, first.y);
      await page.waitForTimeout(120);
      await page.mouse.click(second.x, second.y);
      expect((await readTap(page)).toggled).toEqual(['Article 18', 'Article 17']);
      expect(await readLayout(page)).toEqual(layout);
      // L'article, lui, n'est toujours pas enregistré.
      await expect(page.getByRole('alert')).toHaveText(
        isFreed ? "L'article n'a pas été enregistré." : "Le changement n'a pas été enregistré.",
      );
      expect(await savedInCart(page)).toEqual(isFreed ? ['Article 17 fin', 'Article 18 fin'] : []);
    });
  }
}

test('un double appui sur une liste ne coche pas l’article apparu dessous', async ({
  page,
  context,
  signIn,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Sel']);
  const { x, y } = await middleOf(page, 'Lait');
  await showLists(page);
  const list = await listRow(page, 'Courses').boundingBox();
  // La même place, sur les deux écrans.
  expect(list?.y).toBeLessThan(y);
  expect((list?.y ?? 0) + (list?.height ?? 0)).toBeGreaterThan(y);
  await page.waitForTimeout(500);

  await page.mouse.click(x, y);
  await expect(itemBox(page, 'Lait')).toBeVisible();
  await page.mouse.click(x, y);

  await page.waitForTimeout(300);
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
  expect(await savedInCart(page)).toEqual([]);
});

test('à environ un appui par seconde, un article sur deux : aucun autre n’est coché', async ({
  page,
  context,
  signIn,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context);
  const names = Array.from({ length: 11 }, (_, index) => `Article ${index + 1}`);
  await openNewList(
    page,
    names.map((name) => `${name} fin`),
  );
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  await recordToggled(page);
  const wanted = names.filter((_, index) => index % 2 === 0);

  // La liste remonte 1 s après un cochage : le doigt est alors déjà parti vers la place qu'il a vue.
  let next = Date.now() + 1_100;
  const waitUntil = (time: number) => page.waitForTimeout(Math.max(0, time - Date.now()));
  let toggled: string[] = [];
  // Un appui sans effet se voit, et se refait : deux essais par article suffisent.
  for (let tap = 0; tap < wanted.length * 2 && toggled.length < wanted.length; tap += 1) {
    await waitUntil(next - 200);
    const { x, y } = await middleOf(page, `${wanted[toggled.length]} fin`);
    await waitUntil(next);
    next += 1_100;
    await page.mouse.click(x, y);
    ({ toggled } = await readTap(page));
    expect(toggled).toEqual(wanted.slice(0, toggled.length));
  }

  expect(toggled).toEqual(wanted);
  await expect(inCart(page)).toHaveCount(wanted.length);
});

test('changer de liste sur grand écran avec une saisie en cours n’ajoute rien à la mauvaise liste', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await page.goto('/');
  await createList(page, 'Courses');
  await createList(page, 'Jardin');
  await openList(page, 'Courses');
  await addItem(page, 'Lait');
  await nameField(page).fill('Pain');

  await openList(page, 'Jardin');
  await expect(nameField(page)).toHaveValue('');
  await expect(page.getByText("Aucun article pour l'instant.")).toBeVisible();
  await addItem(page, 'Terreau');

  await expect(page.getByRole('checkbox')).toHaveCount(1);
  await openList(page, 'Courses');
  await expect(itemBox(page, 'Lait')).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(1);
});

test('sur un appareil lent, la case suit l’appui sans attendre la base, et ne revient jamais en arrière', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain', 'Sel']);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  await page.evaluate(() => {
    // Chaque écriture commence 1 s après l'appui.
    const request = navigator.locks.request.bind(navigator.locks) as (
      ...args: unknown[]
    ) => unknown;
    Object.assign(navigator.locks, {
      request: async (...args: unknown[]) => {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        return request(...args);
      },
    });
    // À chaque image affichée, les articles cochés.
    const frames: string[] = [];
    Object.assign(window, { frames });
    const record = () => {
      const boxes = [...document.querySelectorAll<HTMLInputElement>('main [type=checkbox]')];
      const isChecked = (name: string) =>
        boxes.some((box) => box.checked && box.labels?.[0]?.textContent?.includes(name));
      const state = ['Lait', 'Pain', 'Sel'].filter(isChecked).join(' ');
      if (frames.at(-1) !== state) frames.push(state);
      requestAnimationFrame(record);
    };
    record();
  });

  await tapItem(page, 'Lait');
  await expect(itemBox(page, 'Lait')).toBeChecked();
  expect(await savedInCart(page)).toEqual([]);
  await tapItem(page, 'Sel');
  await expect(inCart(page)).toHaveCount(2);
  await expect.poll(() => savedInCart(page)).toEqual(['Lait', 'Sel']);
  // Le temps que l'état de la base remplace celui de l'appui.
  await page.waitForTimeout(1_200);

  const frames = await page.evaluate(() => (window as unknown as { frames: string[] }).frames);
  expect(frames).toEqual(['', 'Lait', 'Lait Sel']);
});

// Doigt posé, un changement venu d'ailleurs amène dessous la ligne `arrived`.
const movesUnderFinger = [
  {
    start: 'la première ligne',
    arrived: 'Pain',
    move: (page: Page) => deleteItemElsewhere(page, 'Lait'),
  },
  {
    start: 'le titre du panier',
    arrived: 'Sel',
    move: (page: Page) => deleteItemElsewhere(page, 'Lait'),
  },
  {
    start: 'le vide sous la liste',
    arrived: 'Thé',
    move: (page: Page) => addItemElsewhere(page, 'Œufs', 'Lait'),
  },
];

for (const { start, arrived, move } of movesUnderFinger) {
  test(`un appui commencé sur ${start} ne change pas la ligne arrivée sous le doigt`, async ({
    page,
    context,
    browserName,
    signIn,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(context);
    await openNewList(page, ['Lait', 'Pain', 'Sel', 'Thé']);
    await tapItem(page, 'Sel');
    await tapItem(page, 'Thé');
    await expect(inCart(page)).toHaveCount(2);
    await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
    await letSettle(page);
    const title = await page.getByRole('heading', { name: 'Dans le panier (2)' }).boundingBox();
    const last = await itemRow(page, 'Thé').boundingBox();
    if (!title || !last) throw new Error('Panier invisible.');
    const x = title.x + title.width / 2;
    const starts: Record<string, number> = {
      'la première ligne': (await middleOf(page, 'Lait')).y,
      'le titre du panier': title.y + 8,
      'le vide sous la liste': last.y + last.height + 12,
    };
    const y = starts[start] ?? 0;

    const release = await press(page, browserName, x, y);
    await move(page);
    const underFinger = () =>
      page.evaluate(
        ([left = 0, top = 0]) =>
          document.elementFromPoint(left, top)?.closest('main li')?.textContent?.trim(),
        [x, y],
      );
    await expect.poll(underFinger).toBe(arrived);
    await release();
    // Un second appui aussitôt : même entier, il fait partie du même geste. WebKit n'envoie aucun clic
    // quand la ligne touchée a disparu : il n'y a alors pas de premier appui à retenir.
    if (browserName === 'chromium' || start !== 'la première ligne') {
      const releaseAgain = await press(page, browserName, x, y);
      await releaseAgain();
    }

    // Rien n'arrive : il faut laisser le temps à un cochage de trop.
    await page.waitForTimeout(300);
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2);
    expect(await savedInCart(page)).toEqual(['Sel', 'Thé']);

    await page.waitForTimeout(500);
    await tapItem(page, 'Pain');
    await expect(itemBox(page, 'Pain')).toBeChecked();
  });
}

test('au clavier, le focus passe à la ligne voisine, puis au titre', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait', 'Pain']);

  await itemBox(page, 'Lait').focus();
  await page.keyboard.press('Space');
  await expect(inCart(page)).toHaveCount(1);
  await expect(itemBox(page, 'Pain')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(inCart(page)).toHaveCount(2);

  await expect(listTitle(page, 'Courses')).toBeFocused();
});

test('une base pleine : l’écran le dit, garde la saisie et ne montre pas de fausse coche', async ({
  page,
  context,
  signIn,
}) => {
  await signIn(context);
  await openNewList(page, ['Lait']);
  await expect.poll(() => readTable(page, 'outbox')).toEqual([]);
  await fillDatabase(page);

  await nameField(page).fill('Farine');
  await quantityField(page).fill('500 g');
  await quantityField(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText("L'article n'a pas été enregistré.");
  await expect(nameField(page)).toHaveValue('Farine');
  await expect(quantityField(page)).toHaveValue('500 g');

  await tapItem(page, 'Lait');
  await expect(page.getByText("Le changement n'a pas été enregistré.")).toBeVisible();
  await expect(itemBox(page, 'Lait')).not.toBeChecked();
});
