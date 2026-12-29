import { useLocalQuery } from '@/data/use-local-query';
import { useSettled } from '@/ui/useSettled';
import { describeSync } from '../describe-sync';
import { getSyncStatus } from '../queries';

export function useSyncStatus() {
  const state = useLocalQuery(getSyncStatus);
  // Base illisible : rien à dire ici, l'écran des listes le dit déjà.
  const status = state?.hasFailed ? undefined : state?.data;

  return {
    text: useSettled(status && describeSync(status.link, status.pending)),
    needsReload: useSettled(status && status.link === 'update-required'),
  };
}
