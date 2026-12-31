/** « Mes listes » et la liste ouverte, telles qu'une personne s'en sert. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * Le temps qu'un nouvel appui compte : trop tôt, il serait ignoré, comme un double appui ou un appui sur un
 * écran qui vient de bouger.
 */
export function letSettle(page: Page) {
  return page.waitForTimeout(600);
}

export function listRow(page: Page, name: string) {
  return page.getByRole('listitem').filter({ hasText: name });
}

export function listTitle(page: Page, name: string) {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

export function optionsButton(page: Page) {
  return page.getByRole('button', { name: 'Options de la liste' });
}

/** Rend la main une fois la liste relue dans la base : elle y est écrite. */
export async function createList(page: Page, name: string) {
  const field = page.getByRole('textbox', { name: 'Nouvelle liste' });
  await field.fill(name);
  await field.press('Enter');
  await expect(listRow(page, name)).toBeVisible();
}

export async function openList(page: Page, name: string) {
  await listRow(page, name).getByRole('link').click();
  await expect(listTitle(page, name)).toBeFocused();
}

export async function chooseOption(page: Page, action: 'Renommer' | 'Supprimer la liste') {
  await optionsButton(page).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

/** Revient à « Mes listes » : un téléphone ne montre pas les deux à la fois. */
export async function showLists(page: Page) {
  await page.getByRole('banner').getByRole('link', { name: 'Mes listes' }).click();
  await expect(page.getByRole('textbox', { name: 'Nouvelle liste' })).toBeVisible();
}

export async function renameList(page: Page, name: string, newName: string) {
  await openList(page, name);
  await chooseOption(page, 'Renommer');
  const field = page.getByRole('textbox', { name: 'Nom de la liste' });
  await field.fill(newName);
  await field.press('Enter');
  await expect(listTitle(page, newName)).toBeVisible();
  await showLists(page);
  await expect(listRow(page, newName)).toBeVisible();
}

export async function deleteList(page: Page, name: string) {
  await openList(page, name);
  await chooseOption(page, 'Supprimer la liste');
  await expect(
    page.getByText(`Supprimer « ${name} » ? C'est définitif.`, { exact: true }),
  ).toBeVisible();
  await letSettle(page);
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(listRow(page, name)).toHaveCount(0);
}
