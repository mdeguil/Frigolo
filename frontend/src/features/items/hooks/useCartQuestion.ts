import { useState } from 'react';
import type { Item } from '../queries';

/**
 * La question de « Vider », et les articles qu'elle vise : ceux montrés dans le panier au moment de l'appui.
 * `cart` : ceux montrés maintenant.
 */
export function useCartQuestion(cart: Item[]) {
  const [askedIds, setAskedIds] = useState<string[]>([]);

  const inCart = new Set(cart.filter((item) => item.inCart).map(({ id }) => id));
  const itemIds = askedIds.filter((id) => inCart.has(id));
  // Gardé : un article ressorti du panier puis remis ne redevient pas visé.
  if (itemIds.length < askedIds.length) setAskedIds(itemIds);

  return {
    /** Vide : pas de question. */
    itemIds,
    ask: () => setAskedIds([...inCart]),
    cancel: () => setAskedIds([]),
  };
}

export type CartQuestion = ReturnType<typeof useCartQuestion>;
