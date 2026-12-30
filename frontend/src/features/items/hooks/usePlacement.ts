import { useEffect, useState } from 'react';
import type { Item } from '../queries';

const MOVE_DELAY = 1_000;

interface Placement {
  items: ReadonlyMap<string, { inCart: boolean; isShownInCart: boolean }>;
  /** Combien de fois un article déjà affiché a été coché ou décoché. */
  changes: number;
}

/** Un nouvel article prend sa place, un article supprimé part, les autres restent où ils sont. */
function follow(previous: Placement, items: Item[]): Placement {
  const hasChanged = items.some(({ id, inCart }) => {
    const known = previous.items.get(id);
    return known !== undefined && known.inCart !== inCart;
  });
  const hasSameItems =
    items.length === previous.items.size && items.every(({ id }) => previous.items.has(id));
  if (!hasChanged && hasSameItems) return previous;

  return {
    items: new Map(
      items.map(({ id, inCart }) => {
        const isShownInCart = previous.items.get(id)?.isShownInCart ?? inCart;
        return [id, { inCart, isShownInCart }];
      }),
    ),
    changes: previous.changes + (hasChanged ? 1 : 0),
  };
}

function moveAll(previous: Placement, heldId: string | undefined): Placement {
  const isMisplaced = [...previous.items].some(
    ([id, { inCart, isShownInCart }]) => id !== heldId && inCart !== isShownInCart,
  );
  if (!isMisplaced) return previous;

  return {
    ...previous,
    items: new Map(
      [...previous.items].map(([id, item]) => [
        id,
        id === heldId ? item : { ...item, isShownInCart: item.inCart },
      ]),
    ),
  };
}

/**
 * Où montrer chaque article. Un article coché ne change de place qu'après 1 s sans autre cochage, et
 * jamais pendant un appui : l'appui suivant tomberait sur un autre article. `heldId`, l'article en cours
 * de modification, reste où il est.
 */
export function usePlacement(items: Item[], heldId?: string): { toTake: Item[]; inCart: Item[] } {
  const [saved, setPlacement] = useState<Placement>({ items: new Map(), changes: 0 });
  const placement = follow(saved, items);
  // Pendant le rendu, et non dans un effet : un article ne s'affiche jamais à deux places de suite.
  if (placement !== saved) setPlacement(placement);
  const { changes } = placement;

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const stop = () => clearTimeout(timeout);
    const wait = () => {
      stop();
      timeout = setTimeout(() => {
        // Un cochage arrivé entre-temps a sa propre attente.
        setPlacement((current) =>
          current.changes === changes ? moveAll(current, heldId) : current,
        );
      }, MOVE_DELAY);
    };
    // Le menu d'un clic droit peut avaler la fin de l'appui : l'attente ne reprendrait pas.
    const hold = ({ button }: PointerEvent) => {
      if (button === 0) stop();
    };
    wait();
    document.addEventListener('pointerdown', hold);
    document.addEventListener('pointerup', wait);
    document.addEventListener('pointercancel', wait);
    return () => {
      stop();
      document.removeEventListener('pointerdown', hold);
      document.removeEventListener('pointerup', wait);
      document.removeEventListener('pointercancel', wait);
    };
  }, [changes, heldId]);

  const isInCart = ({ id }: Item) => placement.items.get(id)?.isShownInCart === true;
  return {
    toTake: items.filter((item) => !isInCart(item)),
    inCart: items.filter(isInCart),
  };
}
