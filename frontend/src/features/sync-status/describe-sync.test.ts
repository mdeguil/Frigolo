import { expect, test } from 'vitest';
import { describeSync } from './describe-sync';

test.each([
  ['idle', 'À jour', '2 modifications en attente'],
  ['syncing', 'Synchronisation…', '2 modifications en attente'],
  ['unreachable', 'Hors ligne', 'Hors ligne · 2 modifications en attente'],
  [
    'failed',
    "Synchronisation impossible pour l'instant",
    "Synchronisation impossible pour l'instant · 2 modifications en attente",
  ],
  ['signed-out', 'Reconnexion nécessaire', 'Reconnexion nécessaire · 2 modifications en attente'],
  [
    'update-required',
    'Mise à jour nécessaire',
    'Mise à jour nécessaire · 2 modifications en attente',
  ],
] as const)('décrit « %s »', (link, empty, waiting) => {
  expect(describeSync(link, 0)).toBe(empty);
  expect(describeSync(link, 2)).toBe(waiting);
});

test('met une seule modification au singulier', () => {
  expect(describeSync('idle', 1)).toBe('1 modification en attente');
  expect(describeSync('unreachable', 1)).toBe('Hors ligne · 1 modification en attente');
});
