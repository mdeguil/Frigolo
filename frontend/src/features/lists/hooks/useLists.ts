import { useEffect, useState } from 'react';
import { useLocalQuery } from '@/data/use-local-query';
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
  const state = useLocalQuery(getLists);
  const isWaiting = state === undefined;
  const [isSilent, setSilent] = useState(false);

  useEffect(() => {
    if (!isWaiting) return;
    const timeout = setTimeout(() => setSilent(true), SILENCE_DELAY);
    return () => clearTimeout(timeout);
  }, [isWaiting]);

  if (!state) return { status: isSilent ? 'error' : 'loading' };
  // Repasser à « error » démonterait les formulaires, avec leur saisie.
  if (!state.data) return { status: 'error' };
  return { status: 'ready', isOutdated: state.hasFailed, ...state.data };
}
