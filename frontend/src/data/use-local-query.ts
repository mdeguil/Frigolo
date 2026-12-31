/** Lecture de la base locale qu'un écran garde à jour. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';

const RETRY_DELAY = 2_000;
/** Une base bloquée par un autre onglet peut ne jamais répondre, sans erreur. */
const SILENCE_DELAY = 5_000;

interface LocalQuery<T> {
  /** La dernière lecture réussie. */
  data: T | undefined;
  /** La dernière lecture a échoué. */
  hasFailed: boolean;
}

/**
 * Relue à chaque changement de la base, dans cet onglet ou un autre, et après un échec jusqu'à la
 * réussite : une lecture qui échoue avant de toucher une table ne serait plus jamais relancée.
 * Ce que reçoit `query`, comme `listId`, ne change pas tant que l'écran est monté : une autre valeur ne
 * relancerait pas la lecture. Pour en changer, remonter l'écran avec `key`.
 * `undefined` tant que rien n'a répondu.
 */
export function useLocalQuery<T>(query: () => Promise<T>): LocalQuery<T> | undefined {
  const lastData = useRef<T>(undefined);
  const [attempt, setAttempt] = useState(0);
  const state = useLiveQuery(async (): Promise<LocalQuery<T>> => {
    // Une erreur devient un état : `useLiveQuery` la relancerait au rendu, et la page casserait.
    try {
      lastData.current = await query();
      return { data: lastData.current, hasFailed: false };
    } catch {
      return { data: lastData.current, hasFailed: true };
    }
  }, [attempt]);

  useEffect(() => {
    if (!state?.hasFailed) return;
    const timeout = setTimeout(() => setAttempt((current) => current + 1), RETRY_DELAY);
    return () => clearTimeout(timeout);
  }, [state]);

  return state;
}

export type ScreenQuery<T> =
  | { status: 'loading' }
  | { status: 'error' }
  /** `isOutdated` : la dernière relecture a échoué, les données sont celles d'avant. */
  | { status: 'ready'; data: T; isOutdated: boolean };

/** La lecture dont dépend un écran : en erreur si la base ne répond pas. */
export function useScreenQuery<T>(query: () => Promise<T>): ScreenQuery<T> {
  const state = useLocalQuery(query);
  const isWaiting = state === undefined;
  const [isSilent, setSilent] = useState(false);

  useEffect(() => {
    if (!isWaiting) return;
    const timeout = setTimeout(() => setSilent(true), SILENCE_DELAY);
    return () => clearTimeout(timeout);
  }, [isWaiting]);

  if (!state) return { status: isSilent ? 'error' : 'loading' };
  // Repasser à « error » après une réussite démonterait les formulaires, avec leur saisie.
  if (state.data === undefined) return { status: 'error' };
  return { status: 'ready', data: state.data, isOutdated: state.hasFailed };
}
