import { useRef, useState } from 'react';
import { setInCart } from '../mutations';
import type { Item } from '../queries';

/** Le temps, large, que la base soit relue après une écriture. */
const REREAD_DELAY = 1_000;

/**
 * Un article se montre coché dès l'appui, sans attendre que la base soit écrite puis relue. Chaque
 * article a sa propre écriture : aucune n'en bloque une autre. `onFailedChange` reçoit `false` à chaque
 * appui, puis `true` s'il échoue.
 */
export function useChecks(savedItems: Item[], onFailedChange: (hasFailed: boolean) => void) {
  const [checks, setChecks] = useState<ReadonlyMap<string, boolean>>(new Map());
  /** Le dernier appui sur chaque article : lui seul décide de la suite. */
  const lastTaps = useRef(new Map<string, symbol>());

  async function check(id: string, inCart: boolean) {
    const tap = Symbol();
    const isLast = () => lastTaps.current.get(id) === tap;
    const showSaved = () => {
      if (!isLast()) return;
      setChecks((current) => new Map([...current].filter(([checkedId]) => checkedId !== id)));
    };
    lastTaps.current.set(id, tap);
    setChecks((current) => new Map(current).set(id, inCart));
    onFailedChange(false);
    try {
      await setInCart(id, inCart);
      setTimeout(showSaved, REREAD_DELAY);
    } catch {
      if (isLast()) onFailedChange(true);
      showSaved();
    }
  }

  const items = savedItems.map((item) => ({ ...item, inCart: checks.get(item.id) ?? item.inCart }));
  return { items, check };
}
