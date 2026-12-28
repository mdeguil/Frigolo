import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type BrowserContext, test as base } from '@playwright/test';
import { serverEnv } from './environment';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../../../backend/test/create-session.ts', import.meta.url));

type Cookie = Parameters<BrowserContext['addCookies']>[0][number];

export interface SignedInUser {
  name: string;
  email: string;
}

/** Un processus à part : le front n'importe pas le code du serveur. */
async function runSessionScript<Result>(...args: string[]): Promise<Result> {
  const { stdout } = await run(process.execPath, [script, ...args], {
    env: { ...process.env, ...serverEnv },
  });
  return JSON.parse(stdout) as Result;
}

export async function accountExists(email: string): Promise<boolean> {
  return (await runSessionScript<{ exists: boolean }>('find', email)).exists;
}

export const test = base.extend<{ signIn: (context: BrowserContext) => Promise<SignedInUser> }>({
  // Playwright exige ce motif, et Biome le refuse vide : `browserName` n'est pas utilisé.
  signIn: async ({ browserName: _ }, provide) => {
    await provide(async (context) => {
      const { user, cookies } = await runSessionScript<{ user: SignedInUser; cookies: Cookie[] }>();
      await context.addCookies(cookies);
      return user;
    });
  },
});

export { expect } from '@playwright/test';
