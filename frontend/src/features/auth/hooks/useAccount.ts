import { useSyncExternalStore } from 'react';
import { type AccountState, getAccountState, subscribeToAccount } from '@/data/account';

/** Le compte de l'appareil, à jour à chaque changement. */
export function useAccount(): AccountState {
  return useSyncExternalStore(subscribeToAccount, getAccountState);
}
