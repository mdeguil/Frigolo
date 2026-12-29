import { useEffect, useState } from 'react';

const SETTLE_DELAY = 1_000;

/**
 * Pour que rien ne clignote : une nouvelle valeur ne s'affiche que si elle dure 1 s, la précédente
 * reste d'ici là. La toute première s'affiche tout de suite, sauf si `initial` dit d'où partir.
 * `undefined` : rien à montrer pour l'instant.
 */
export function useSettled<T>(value: T, initial: T = value): T {
  const [settled, setSettled] = useState(initial);
  const isFirst = settled === undefined;

  useEffect(() => {
    if (Object.is(value, settled)) return;
    if (isFirst) {
      setSettled(value);
      return;
    }
    const timeout = setTimeout(() => setSettled(value), SETTLE_DELAY);
    return () => clearTimeout(timeout);
  }, [value, settled, isFirst]);

  return isFirst ? value : settled;
}
