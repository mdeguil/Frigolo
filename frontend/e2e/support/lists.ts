/** L'écran « Mes listes », tel qu'une personne s'en sert. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export function listRow(page: Page, name: string) {
  return page.getByRole('listitem').filter({ hasText: name });
}

/** Rend la main une fois la liste relue dans la base : elle y est écrite. */
export async function createList(page: Page, name: string) {
  const field = page.getByRole('textbox', { name: 'Nouvelle liste' });
  await field.fill(name);
  await field.press('Enter');
  await expect(listRow(page, name)).toBeVisible();
}

export async function renameList(page: Page, name: string, newName: string) {
  await listRow(page, name).getByRole('button', { name: 'Renommer' }).click();
  const field = page.getByRole('textbox', { name: 'Nom de la liste' });
  await field.fill(newName);
  await field.press('Enter');
  await expect(listRow(page, newName)).toBeVisible();
}

export async function deleteList(page: Page, name: string) {
  const row = listRow(page, name);
  await row.getByRole('button', { name: 'Supprimer' }).click();
  // La ligne devient la confirmation, avec le nom dans la question.
  await expect(row).toContainText(`Supprimer « ${name} » ? C'est définitif.`);
  await row.getByRole('button', { name: 'Supprimer' }).click();
  await expect(row).toHaveCount(0);
}
