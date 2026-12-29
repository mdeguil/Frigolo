/** Lecture de la base locale qu'un écran garde à jour. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';

const RETRY_DELAY = 2_000;

interface LocalQuery<T> {
  /** La dernière lecture réussie. */
  data: T | undefined;
  /** La dernière lecture a échoué. */
  hasFailed: boolean;
}

/**
 * Relue à chaque changement de la base, dans cet onglet ou un autre, et après un échec jusqu'à la
 * réussite : une lecture qui échoue avant de toucher une table ne serait plus jamais relancée.
 * `query` ne change pas d'un rendu à l'autre. `undefined` tant que rien n'a répondu.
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
