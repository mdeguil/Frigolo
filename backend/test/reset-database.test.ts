import { expect, test } from 'vitest';
import { resetDatabase } from './reset-database.ts';

test("refuse d'effacer une base qui n'est pas réservée aux tests", async () => {
  // Port fermé : le refus doit arriver avant toute connexion.
  await expect(resetDatabase('postgres://postgres@127.0.0.1:1/frigolo')).rejects.toThrow(
    /_test.*_e2e/,
  );
});
