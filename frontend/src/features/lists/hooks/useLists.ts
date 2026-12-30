import { useScreenQuery } from '@/data/use-local-query';
import { getLists } from '../queries';

/** Les listes de l'appareil, relues à chaque changement de la base, dans cet onglet ou un autre. */
export function useLists() {
  return useScreenQuery(getLists);
}
