import { useScreenQuery } from '@/data/use-local-query';
import { getList } from '../queries';

/** Une liste de l'appareil. `listId` ne change pas : l'écran qui l'appelle est remonté (`key`). */
export function useList(listId: string) {
  return useScreenQuery(() => getList(listId));
}
