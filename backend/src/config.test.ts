import { describe, expect, test } from 'vitest';
import { readConfig } from './config.ts';

const valid = {
  DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:54322/frigolo',
  APP_URL: 'http://localhost:5173',
  BETTER_AUTH_SECRET: 'un-secret-de-test-de-32-caracteres',
  GOOGLE_CLIENT_ID: 'identifiant',
  GOOGLE_CLIENT_SECRET: 'secret',
};

describe('readConfig', () => {
  test('nomme toutes les variables manquantes', () => {
    expect(() => readConfig({})).toThrow(
      /DATABASE_URL.*APP_URL.*BETTER_AUTH_SECRET.*GOOGLE_CLIENT_ID.*GOOGLE_CLIENT_SECRET.*\.env\.example/s,
    );
  });

  test('distingue une adresse absente d’une adresse incorrecte', () => {
    expect(() => readConfig({ ...valid, APP_URL: undefined })).toThrow(
      /APP_URL : valeur manquante/,
    );
    expect(() => readConfig({ ...valid, APP_URL: 'localhost:5173' })).toThrow(
      /APP_URL : adresse http ou https attendue/,
    );
  });

  test('ne garde de l’adresse que l’origine', () => {
    expect(readConfig({ ...valid, APP_URL: 'https://frigolo.example/' }).appUrl).toBe(
      'https://frigolo.example',
    );
  });

  test.each([
    'https://example.com/app',
    'https://example.com/?page=1',
    'https://example.com/#liste',
  ])('refuse %s, l’app étant servie à la racine', (APP_URL) => {
    expect(() => readConfig({ ...valid, APP_URL })).toThrow(
      /APP_URL : adresse sans chemin, paramètre ni ancre attendue/,
    );
  });

  test('refuse un secret trop court', () => {
    expect(() => readConfig({ ...valid, BETTER_AUTH_SECRET: 'court' })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  test('écoute sur le port 3000 par défaut', () => {
    expect(readConfig(valid).port).toBe(3000);
  });

  test('lit toutes les variables', () => {
    expect(readConfig({ ...valid, PORT: '8080' })).toEqual({
      databaseUrl: valid.DATABASE_URL,
      appUrl: valid.APP_URL,
      authSecret: valid.BETTER_AUTH_SECRET,
      googleClientId: valid.GOOGLE_CLIENT_ID,
      googleClientSecret: valid.GOOGLE_CLIENT_SECRET,
      port: 8080,
    });
  });
});
