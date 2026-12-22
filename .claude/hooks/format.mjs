// Formate avec Biome le fichier que Claude vient de modifier. Ne bloque jamais.
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const biome = join(root, 'node_modules/@biomejs/biome/bin/biome');

try {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;

  const file = JSON.parse(input).tool_input.file_path;
  const path = relative(root, file);
  const isInProject = !path.startsWith('..') && !isAbsolute(path);

  if (isInProject) {
    spawnSync(
      process.execPath,
      [biome, 'format', '--write', '--no-errors-on-unmatched', '--files-ignore-unknown=true', file],
      { cwd: root, stdio: 'ignore', timeout: 10_000 },
    );
  }
} catch {
  // Un formatage manqué sera rattrapé par le hook de pre-commit.
}
