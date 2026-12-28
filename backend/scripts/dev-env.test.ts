import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, test } from 'vitest';
import { readConfig } from '../src/config.ts';
import { completeEnv, GOOGLE_PLACEHOLDER } from './dev-env.ts';

const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');

test('l’exemple complété suffit à démarrer le serveur', () => {
  const { text, added } = completeEnv(example, example);

  expect(readConfig(parseEnv(text))).toMatchObject({
    appUrl: 'http://localhost:5173',
    googleClientId: GOOGLE_PLACEHOLDER,
    port: 3000,
  });
  expect(added.toSorted()).toEqual([
    'BETTER_AUTH_SECRET',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]);
});

test('chaque fichier reçoit son propre secret', () => {
  const secrets = [1, 2].map(() => parseEnv(completeEnv(example, example).text).BETTER_AUTH_SECRET);

  expect(secrets[0]).not.toBe(secrets[1]);
});

test('garde les valeurs déjà remplies, même invalides', () => {
  const current = [
    'DATABASE_URL=postgres://moi@ailleurs/base',
    'APP_URL=https://tunnel.example',
    'BETTER_AUTH_SECRET=court',
    'GOOGLE_CLIENT_ID=mon-id',
    'GOOGLE_CLIENT_SECRET=mon-secret',
  ].join('\n');

  expect(completeEnv(current, example)).toEqual({ text: current, added: [] });
});

test.each(['\n', '\r\n'])('remplit les valeurs vides et ajoute celles qui manquent (%j)', (eol) => {
  const current = ['# Mes réglages', 'GOOGLE_CLIENT_ID=mon-id', 'GOOGLE_CLIENT_SECRET=""'].join(
    eol,
  );

  const { text, added } = completeEnv(current, example);

  expect(text.startsWith(`# Mes réglages${eol}GOOGLE_CLIENT_ID=mon-id${eol}`)).toBe(true);
  expect(readConfig(parseEnv(text))).toMatchObject({
    appUrl: 'http://localhost:5173',
    googleClientId: 'mon-id',
    googleClientSecret: GOOGLE_PLACEHOLDER,
  });
  expect(added.toSorted()).toEqual([
    'APP_URL',
    'BETTER_AUTH_SECRET',
    'DATABASE_URL',
    'GOOGLE_CLIENT_SECRET',
  ]);
});
