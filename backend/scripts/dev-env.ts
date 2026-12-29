import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';

/** Remplace les identifiants Google tant qu'ils ne sont pas créés : le serveur refuse une valeur vide. */
export const GOOGLE_PLACEHOLDER = 'a-configurer';

/**
 * Remplit les valeurs vides ou absentes de `current`, le contenu de `backend/.env`. Une valeur déjà
 * remplie ne change jamais. `added` donne les noms des variables remplies.
 */
export function completeEnv(current: string, example: string): { text: string; added: string[] } {
  const defaults = {
    ...parseEnv(example),
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    GOOGLE_CLIENT_ID: GOOGLE_PLACEHOLDER,
    GOOGLE_CLIENT_SECRET: GOOGLE_PLACEHOLDER,
  };
  const values = parseEnv(current);
  const added = Object.keys(defaults).filter((name) => !values[name]);

  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  let text = current;
  for (const name of added) {
    const line = `${name}=${defaults[name as keyof typeof defaults]}`;
    const blankLine = new RegExp(`^[ \\t]*${name}[ \\t]*=.*$`, 'm');
    if (blankLine.test(text)) text = text.replace(blankLine, () => line);
    else text += `${text === '' || text.endsWith('\n') ? '' : eol}${line}${eol}`;
  }
  return { text, added };
}
