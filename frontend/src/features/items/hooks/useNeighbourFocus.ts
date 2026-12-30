import { useLayoutEffect, useRef } from 'react';
import { checkboxId } from '../checkbox-id';
import type { Item } from '../queries';

/**
 * Quand la ligne qui a le focus quitte son groupe, la suivante le prend, sinon la précédente. Rend la
 * fonction que la ligne appelle en partant avec le focus.
 */
export function useNeighbourFocus(groups: Item[][], onFocusLost: () => void) {
  const shown = useRef<string[][]>([]);
  const leftId = useRef<string>(undefined);

  // À chaque rendu, une fois les lignes en place : celles qui partent ont déjà prévenu.
  useLayoutEffect(() => {
    const before = shown.current;
    const id = leftId.current;
    shown.current = groups.map((group) => group.map((item) => item.id));
    leftId.current = undefined;
    if (id === undefined) return;

    const index = before.findIndex((group) => group.includes(id));
    const group = before[index] ?? [];
    const position = group.indexOf(id);
    const neighbour = [...group.slice(position + 1), ...group.slice(0, position).reverse()].find(
      (other) => shown.current[index]?.includes(other),
    );

    if (neighbour === undefined) onFocusLost();
    else document.getElementById(checkboxId(neighbour))?.focus({ preventScroll: true });
  });

  return (id: string) => {
    leftId.current = id;
  };
}
