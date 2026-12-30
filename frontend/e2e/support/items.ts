/** Les articles de la liste ouverte, tels qu'une personne s'en sert. */
import { type PushEntry, SYNC_PROTOCOL } from '@frigolo/shared';
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';
import { accountDatabases, readTable } from './local-database';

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
