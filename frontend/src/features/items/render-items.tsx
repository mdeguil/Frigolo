/** Pour les tests : l'écran des articles sur une vraie base locale, qu'une synchro peut changer. */
import { act, render, screen } from '@testing-library/react';
import type { ComponentType, PropsWithChildren } from 'react';
import { vi } from 'vitest';
import { type ItemRecord, type LocalDatabase, openLocalDatabase } from '@/data/local-database';
import { ItemsSection } from './components/ItemsSection';

const listId = '00000000-0000-4000-8000-000000000001';
const createdAt = '2026-12-30T10:00:00.000Z';

/** Le compte de la base ouverte, à effacer après chaque test. */
export const account = 'ana';

export type TestItem = Partial<Omit<ItemRecord, 'id'>> & { name: string };

/** Le temps que la base soit écrite, relue et affichée. */
export const settle = (delay = 30) =>
  act(() => new Promise((resolve) => setTimeout(resolve, delay)));

function toRecord(item: TestItem, index: number): ItemRecord {
  return {
    id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
    listId,
    quantity: '',
    inCart: false,
    createdAt,
    deletedAt: null,
    ...item,
  };
}

export async function renderItems(items: TestItem[], wrapper?: ComponentType<PropsWithChildren>) {
  // jsdom ne fait pas défiler.
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const onFocusLost = vi.fn();

  const db: LocalDatabase = openLocalDatabase(account);
  const records = items.map(toRecord);
  await db.lists.add({ id: listId, name: 'Courses', createdAt, deletedAt: null, version: 1 });
  await db.items.bulkAdd(records);
  render(<ItemsSection listId={listId} onFocusLost={onFocusLost} />, { wrapper });
  await screen.findByRole('textbox', { name: 'Nouvel article' });

  const idOf = (name: string) => records.find((record) => record.name === name)?.id ?? '';

  /** Un changement venu d'un autre appareil : rien ne s'ajoute à la file. */
  async function changeElsewhere(name: string, fields: Partial<ItemRecord>) {
    await db.items.update(idOf(name), fields);
    await settle();
  }

  /** Les noms des articles qui ne sont pas supprimés. */
  async function readKept() {
    const kept = await db.items.filter(({ deletedAt }) => deletedAt === null).toArray();
    return kept.map(({ name }) => name);
  }

  /** Ce qui attend d'être envoyé : le nom d'origine de l'article, et les champs changés. */
  async function readSent() {
    const entries = await db.outbox.toArray();
    return entries.map(({ rowId, fields }) => [
      records.find(({ id }) => id === rowId)?.name,
      fields,
    ]);
  }

  return { scrollIntoView, onFocusLost, changeElsewhere, readKept, readSent };
}

/** La prochaine écriture échoue, comme sur un appareil plein. */
export function failNextWrite() {
  vi.spyOn(navigator.locks, 'request').mockRejectedValueOnce(new Error('disque plein'));
}

/** Les écritures attendent `finish`. */
export function holdWrites() {
  const request = navigator.locks.request.bind(navigator.locks) as (...args: unknown[]) => unknown;
  let finish = () => {};
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(navigator.locks, 'request').mockImplementation((async (...args: unknown[]) => {
    await held;
    return request(...args);
  }) as never);
  return finish;
}
