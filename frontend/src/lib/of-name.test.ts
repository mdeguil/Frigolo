import { expect, test } from 'vitest';
import { ofName } from './of-name';

test.each([
  ['Ana', "d'Ana"],
  ['Élodie', "d'Élodie"],
  ['hugo', "d'hugo"],
  ['Ben', 'de Ben'],
  ['Yann', 'de Yann'],
])('%s : %s', (name, expected) => {
  expect(ofName(name)).toBe(expected);
});
