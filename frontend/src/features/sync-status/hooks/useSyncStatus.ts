import { useRef } from 'react';
import { useLocalQuery } from '@/data/use-local-query';
import { useSettled } from '@/ui/useSettled';
import { describeSync } from '../describe-sync';
import { getSyncStatus } from '../queries';

export function useSyncStatus() {
  const state = useLocalQuery(getSyncStatus);
  // Base illisible : rien à dire ici, l'écran des listes le dit déjà.
  const status = state?.hasFailed ? undefined : state?.data;

  // Le nombre change à chaque écriture : temporisé avec le reste, il ne tiendrait jamais 1 s. Seuls
  // l'état et le fait que des modifications attendent le sont.
  const link = useSettled(status?.link);
  const isWaiting = useSettled(status && status.pending > 0);
  /** Gardé quand tout vient de partir, le temps que « plus rien n'attend » s'affiche. */
  const lastPending = useRef(0);
  if (status?.pending) lastPending.current = status.pending;

  return {
    text: link && describeSync(link, isWaiting ? lastPending.current : 0),
    needsReload: link === 'update-required',
  };
}
