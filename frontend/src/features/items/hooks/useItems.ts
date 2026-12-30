import { useScreenQuery } from '@/data/use-local-query';
import { getItems } from '../queries';

/** Les articles d'une liste. `listId` ne change pas : l'écran qui l'appelle est remonté (`key`). */
export function useItems(listId: string) {
  return useScreenQuery(() => getItems(listId));
}
