import type { SyncLink } from '@/data/local-database';

const links: Record<SyncLink, string> = {
  idle: 'À jour',
  syncing: 'Synchronisation…',
  unreachable: 'Hors ligne',
  failed: "Synchronisation impossible pour l'instant",
  'signed-out': 'Reconnexion nécessaire',
  'update-required': 'Mise à jour nécessaire',
};

export function describeSync(link: SyncLink, pending: number): string {
  if (pending === 0) return links[link];
  const waiting = `${pending} modification${pending > 1 ? 's' : ''} en attente`;
  // Tout va bien : ce qui attend part, il n'y a rien d'autre à dire.
  if (link === 'idle' || link === 'syncing') return waiting;
  return `${links[link]} · ${waiting}`;
}
