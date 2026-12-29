// Sans `indexedDB`, `liveQuery` ne lance aucune lecture, même simulée.
import 'fake-indexeddb/auto';
import type { RefusalReason } from '@frigolo/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { eraseLocalDatabase, NO_LIMIT, openLocalDatabase } from '@/data/local-database';
import { dismissRefusedChange } from '../mutations';
import { getRefusedChanges } from '../queries';
import { RefusedChanges } from './RefusedChanges';

// Les mocks remplacent tout le module : l'original ouvrirait une vraie base, impossible dans jsdom.
vi.mock('../mutations', () => ({ dismissRefusedChange: vi.fn() }));
vi.mock('../queries', () => ({ getRefusedChanges: vi.fn() }));

interface Refusal {
  id: number;
  label: string;
  reason: RefusalReason;
}

let refused: Refusal[] = [];

beforeEach(() => {
  const db = openLocalDatabase('ana');
  // Une vraie table est lue et écrite, pour que la lecture simulée se relance.
  vi.mocked(getRefusedChanges).mockImplementation(async () => {
    await db.refused.count();
    return refused;
  });
  vi.mocked(dismissRefusedChange)
    .mockReset()
    .mockImplementation(async (id) => {
      refused = refused.filter((change) => change.id !== id);
      await db.refused.add({ label: '', reason: 'invalid' });
    });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await eraseLocalDatabase('ana', NO_LIMIT);
});

async function show(...changes: Refusal[]) {
  refused = changes;
  const onEmptied = vi.fn();
  render(<RefusedChanges onEmptied={onEmptied} />);
  await screen.findAllByRole('alert');
  return onEmptied;
}

function messages() {
  return screen.queryAllByRole('alert').map((alert) => alert.textContent?.replace(/\s/g, ' '));
}

/** Plus long que le temps où « J'ai compris » est ignoré après un départ. */
function pause() {
  return new Promise((resolve) => setTimeout(resolve, 550));
}

function buttons() {
  return screen.getAllByRole('button', { name: "J'ai compris" });
}

const gone = { id: 1, label: 'Courses', reason: 'not-found' } as const;
const invalid = { id: 2, label: 'Marché', reason: 'invalid' } as const;
const duplicate = { id: 3, label: 'Drive', reason: 'already-exists' } as const;
const unnamed = { id: 4, label: '', reason: 'not-found' } as const;

test('dit chaque refus selon son motif, et sans nom quand il n’y en a pas', async () => {
  await show(gone, invalid, duplicate, unnamed, { ...unnamed, id: 5, reason: 'invalid' });

  expect(messages()).toEqual([
    "« Courses » n'existe plus, ou tu n'y as plus accès. Ta modification n'a pas été gardée.",
    "Une modification de « Marché » n'a pas pu être enregistrée.",
    "Une modification de « Drive » n'a pas pu être enregistrée.",
    "Une modification n'a pas pu être enregistrée.",
    "Une modification n'a pas pu être enregistrée.",
  ]);
  expect(buttons()).toHaveLength(5);
});

test('n’affiche rien sans refus', async () => {
  refused = [];
  const view = render(<RefusedChanges onEmptied={vi.fn()} />);

  await waitFor(() => expect(getRefusedChanges).toHaveBeenCalled());

  expect(view.container.textContent).toBe('');
});

test('« J’ai compris » efface ce refus seulement, et passe au message suivant', async () => {
  const onEmptied = await show(gone, invalid, duplicate);

  await userEvent.click(buttons()[1] as HTMLElement);

  expect(dismissRefusedChange).toHaveBeenCalledExactlyOnceWith(2);
  await waitFor(() => expect(messages()).toHaveLength(2));
  expect(messages().join()).not.toContain('Marché');
  expect(document.activeElement).toBe(buttons()[1]);

  await pause();
  await userEvent.click(buttons()[1] as HTMLElement);
  await waitFor(() => expect(messages()).toHaveLength(1));
  expect(document.activeElement).toBe(buttons()[0]);
  expect(onEmptied).not.toHaveBeenCalled();

  await pause();
  await userEvent.click(buttons()[0] as HTMLElement);
  await waitFor(() => expect(messages()).toHaveLength(0));
  expect(onEmptied).toHaveBeenCalledOnce();
});

test('un double appui n’efface pas le message qui prend la place', async () => {
  await show(gone, invalid);

  await userEvent.click(buttons()[0] as HTMLElement);
  await waitFor(() => expect(messages()).toHaveLength(1));
  await userEvent.click(buttons()[0] as HTMLElement);

  expect(dismissRefusedChange).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(buttons()[0]);

  await pause();
  await userEvent.click(buttons()[0] as HTMLElement);
  expect(dismissRefusedChange).toHaveBeenLastCalledWith(2);
});

test('une horloge qui recule ne rend pas « J’ai compris » muet', async () => {
  await show(gone, invalid);
  await userEvent.click(buttons()[0] as HTMLElement);
  await waitFor(() => expect(messages()).toHaveLength(1));

  vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 3_600_000);
  await pause();
  await userEvent.click(buttons()[0] as HTMLElement);

  expect(dismissRefusedChange).toHaveBeenLastCalledWith(2);
});

test('« J’ai compris » répond dès l’ouverture de la page', async () => {
  // Le compteur part de zéro au chargement : aucun message n'est encore parti.
  vi.spyOn(performance, 'now').mockReturnValue(100);
  await show(gone);

  await userEvent.click(buttons()[0] as HTMLElement);

  expect(dismissRefusedChange).toHaveBeenCalledOnce();
});

test('un effacement qui échoue garde le message', async () => {
  vi.mocked(dismissRefusedChange).mockRejectedValue(new Error('disque plein'));
  await show(gone);

  await userEvent.click(buttons()[0] as HTMLElement);

  expect(messages()).toHaveLength(1);
});
