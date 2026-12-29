import { getLocalDatabase } from '@/data/local-database';

/** Le refus reste sur cet appareil : l'effacer n'envoie rien. */
export function dismissRefusedChange(id: number): Promise<void> {
  return getLocalDatabase().refused.delete(id);
}
