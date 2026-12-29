import { useLocalQuery } from '@/data/use-local-query';
import { getRefusedChanges } from '../queries';

export function useRefusedChanges() {
  return useLocalQuery(getRefusedChanges)?.data ?? [];
}
