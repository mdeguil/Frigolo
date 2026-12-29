import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { getLists, type ListItem } from '../queries';

/** Une base bloquée par un autre onglet peut ne jamais répondre, sans erreur. */
const SILENCE_DELAY = 5_000;

export type ListsState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; lists: ListItem[]; received: boolean };

/** Les listes de l'appareil, relues à chaque changement de la base, dans cet onglet ou un autre. */
export function useLists(): ListsState {
  const state = useLiveQuery(readLists, []);
  const isWaiting = state === undefined;
  const [isSilent, setSilent] = useState(false);

  useEffect(() => {
    if (!isWaiting) return;
    const timeout = setTimeout(() => setSilent(true), SILENCE_DELAY);
    return () => clearTimeout(timeout);
  }, [isWaiting]);

  if (state) return state;
  return { status: isSilent ? 'error' : 'loading' };
}

/** Une erreur devient un état : `useLiveQuery` la relancerait au rendu, et la page casserait. */
async function readLists(): Promise<ListsState> {
  try {
    return { status: 'ready', ...(await getLists()) };
  } catch {
    return { status: 'error' };
  }
}
