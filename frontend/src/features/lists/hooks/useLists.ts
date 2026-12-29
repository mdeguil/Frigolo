import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { getLists, type ListItem } from '../queries';

/** Une base bloquée par un autre onglet peut ne jamais répondre, sans erreur. */
const SILENCE_DELAY = 5_000;

interface ReadyState {
  status: 'ready';
  lists: ListItem[];
  received: boolean;
  /** La dernière relecture a échoué : les listes sont celles d'avant. */
  isOutdated: boolean;
}

export type ListsState = { status: 'loading' } | { status: 'error' } | ReadyState;

/** Les listes de l'appareil, relues à chaque changement de la base, dans cet onglet ou un autre. */
export function useLists(): ListsState {
  const lastReady = useRef<ReadyState>(undefined);
  const state = useLiveQuery(async (): Promise<ListsState> => {
    // Une erreur devient un état : `useLiveQuery` la relancerait au rendu, et la page casserait.
    try {
      lastReady.current = { status: 'ready', isOutdated: false, ...(await getLists()) };
      return lastReady.current;
    } catch {
      // Repasser à « error » démonterait les formulaires, avec leur saisie.
      return lastReady.current ? { ...lastReady.current, isOutdated: true } : { status: 'error' };
    }
  }, []);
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
