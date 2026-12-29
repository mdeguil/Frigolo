/** Le bandeau de mise à jour propose-t-il déjà de recharger ? */
import { useSyncExternalStore } from 'react';

let isOffered = false;
const listeners = new Set<() => void>();

export function setUpdateOffered(next: boolean): void {
  isOffered = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIsUpdateOffered(): boolean {
  return useSyncExternalStore(subscribe, () => isOffered);
}
