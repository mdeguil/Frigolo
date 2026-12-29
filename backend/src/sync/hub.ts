import type { Announcement } from '@frigolo/shared';
import type { ListChange } from './push.ts';

type Send = (announcement: Announcement) => void;

/** Les appareils ouverts de ce serveur, par compte. */
export interface Hub {
  subscribe(userId: string, send: Send): () => void;
  announce(changes: ListChange[]): void;
  /** Ferme toutes les connexions : sans cela, le serveur ne s'arrête jamais. */
  close(): void;
  onClose(listener: () => void): () => void;
}

export function createHub(): Hub {
  const devices = new Map<string, Set<Send>>();
  const listeners = new Set<() => void>();
  let isClosed = false;

  return {
    subscribe(userId, send) {
      const own = devices.get(userId) ?? new Set();
      devices.set(userId, own.add(send));
      return () => {
        own.delete(send);
        if (own.size === 0 && devices.get(userId) === own) devices.delete(userId);
      };
    },

    announce(changes) {
      for (const { id, version, memberIds } of changes) {
        for (const send of memberIds.flatMap((userId) => [...(devices.get(userId) ?? [])])) {
          // L'envoi est déjà enregistré : un appareil en échec ne le fait pas échouer.
          try {
            send({ id, version });
          } catch (error) {
            console.error('Annonce non envoyée :', error);
          }
        }
      }
    },

    close() {
      isClosed = true;
      for (const listener of listeners) listener();
      listeners.clear();
    },

    onClose(listener) {
      // Un flux peut s'ouvrir pendant l'arrêt : il doit se fermer aussitôt.
      if (isClosed) listener();
      else listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
