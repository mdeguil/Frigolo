/** Les articles de la liste ouverte, tels qu'une personne s'en sert. */
import { type PushEntry, SYNC_PROTOCOL } from '@frigolo/shared';
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';
import { createList, openList } from './lists';
import { accountDatabases, readTable } from './local-database';

export const sizes = [
  { device: 'téléphone', viewport: { width: 390, height: 844 } },
  { device: 'PC', viewport: { width: 1280, height: 800 } },
];

export const smallPhone = { device: 'petit téléphone', viewport: { width: 320, height: 568 } };

/**
 * Le temps qu'un nouvel appui compte : trop tôt, il serait ignoré, comme un double appui ou un appui sur un
 * écran qui vient de bouger.
 */
export function letSettle(page: Page) {
  return page.waitForTimeout(600);
}

/** Ouvre une liste neuve, avec ces articles. */
export async function openNewList(page: Page, items: string[], list = 'Courses') {
  await page.goto('/');
  await createList(page, list);
  await openList(page, list);
  for (const name of items) await addItem(page, name);
  // Sur téléphone, le premier article est à la place de la liste touchée.
  await letSettle(page);
}

export function nameField(page: Page) {
  return page.getByRole('textbox', { name: 'Nouvel article' });
}

export function quantityField(page: Page) {
  return page.getByRole('textbox', { name: 'Quantité' });
}

export function itemBox(page: Page, name: string) {
  return page.getByRole('checkbox', { name });
}

export function itemRow(page: Page, name: string) {
  return page.getByRole('listitem').filter({ has: itemBox(page, name) });
}

/** Un appui sur la ligne : la case ne reçoit pas les appuis elle-même. */
export function tapItem(page: Page, name: string) {
  return itemRow(page, name).click();
}

/** Le milieu de la ligne, loin de la case : toute la ligne répond. */
export async function middleOf(page: Page, name: string) {
  const box = await itemRow(page, name).boundingBox();
  if (!box) throw new Error('Ligne invisible.');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function editButton(page: Page, name: string) {
  return page.getByRole('button', { name: `Modifier ${name}`, exact: true });
}

export function editForm(page: Page, name: string) {
  return page.getByRole('form', { name: `Modifier ${name}`, exact: true });
}

/** Rend la main quand un appui sur « Supprimer » compte. */
export async function openForm(page: Page, name: string) {
  await editButton(page, name).click();
  const form = editForm(page, name);
  await expect(form.getByRole('textbox', { name: 'Article' })).toBeFocused();
  await letSettle(page);
  return form;
}

/** Les cases à prendre. */
export function toTake(page: Page) {
  return page.getByRole('list', { name: 'À prendre' }).getByRole('checkbox');
}

/** Les cases du panier. */
export function inCart(page: Page) {
  return page.getByRole('list', { name: 'Dans le panier' }).getByRole('checkbox');
}

/** Au clavier. Rend la main une fois l'article relu dans la base : il y est écrit. */
export async function addItem(page: Page, name: string, quantity = '') {
  await nameField(page).fill(name);
  if (quantity) await quantityField(page).fill(quantity);
  await (quantity ? quantityField(page) : nameField(page)).press('Enter');
  await expect(itemBox(page, name)).toBeVisible();
}

/** Les noms des articles cochés dans la base de l'appareil. */
export async function savedInCart(page: Page) {
  const items = (await readTable(page, 'items')) as { name: string; inCart: boolean }[];
  return items.flatMap(({ name, inCart }) => (inCart ? [name] : [])).sort();
}

/** Entièrement dans l'écran, et sous rien d'autre : la barre d'ajout pourrait le cacher. */
export function isUncovered(part: Locator) {
  return part.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return [top + 2, bottom - 2].every((y) =>
      element.contains(document.elementFromPoint((left + right) / 2, y)),
    );
  });
}

export function overflows(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

/** Plus rien ne s'écrit, comme sur un appareil plein. Rend de quoi libérer la place. */
export async function fillDatabase(page: Page) {
  const add = await page.evaluateHandle(() => IDBObjectStore.prototype.add);
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('plein', 'QuotaExceededError');
    };
  });
  return () =>
    page.evaluate((saved) => {
      IDBObjectStore.prototype.add = saved;
    }, add);
}

/**
 * Pose un doigt dans Chromium, large de deux fois `radius`. WebKit ne se pilote qu'à la souris. Rend de quoi le
 * lever.
 */
export async function press(page: Page, browserName: string, x: number, y: number, radius = 1) {
  if (browserName !== 'chromium') {
    await page.mouse.move(x, y);
    await page.mouse.down();
    return () => page.mouse.up();
  }
  const cdp = await page.context().newCDPSession(page);
  const finger = { x, y, radiusX: radius, radiusY: radius };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] });
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
}

interface SavedItem {
  id: string;
  listId: string;
  name: string;
}

/** Supprime un article comme le ferait un autre appareil du même compte. */
export async function deleteItemElsewhere(page: Page, name: string) {
  const items = (await readTable(page, 'items')) as SavedItem[];
  const item = items.find((saved) => saved.name === name);
  if (!item) throw new Error('Article absent de la base.');
  const fields = { deletedAt: new Date().toISOString() };
  await pushElsewhere(page, { seq: 1, table: 'items', rowId: item.id, op: 'update', fields });
}

/** Ajoute un article à la liste d'un autre, depuis un autre appareil du même compte. */
export async function addItemElsewhere(page: Page, name: string, neighbour: string) {
  const items = (await readTable(page, 'items')) as SavedItem[];
  const item = items.find((saved) => saved.name === neighbour);
  if (!item) throw new Error('Article absent de la base.');
  const fields = { listId: item.listId, name, quantity: '', createdAt: new Date().toISOString() };
  const rowId = crypto.randomUUID();
  await pushElsewhere(page, { seq: 1, table: 'items', rowId, op: 'create', fields });
}

async function pushElsewhere(page: Page, entry: PushEntry) {
  const [database = ''] = await accountDatabases(page);
  const response = await page.request.post('/api/sync/push', {
    headers: { origin: new URL(page.url()).origin },
    data: {
      protocol: SYNC_PROTOCOL,
      accountId: database.replace('frigolo-', ''),
      clientId: crypto.randomUUID(),
      entries: [entry],
    },
  });
  expect(await response.json()).toEqual({ lastSeq: 1, refused: [] });
}
