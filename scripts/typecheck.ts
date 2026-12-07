import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC_ENTRY = path.join(ROOT_DIR, 'node_modules', 'typescript', 'bin', 'tsc');

const PROJECTS = [
  'tsconfig.ink.json',
  'tsconfig.worker.json',
  'tsconfig.app.json',
  'tsconfig.node.json',
] as const;

for (const project of PROJECTS) {
  process.stdout.write(`Typechecking ${project}...\n`);
  const result = spawnSync(process.execPath, [TSC_ENTRY, '--noEmit', '-p', project], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

process.stdout.write(`All ${String(PROJECTS.length)} TypeScript projects passed.\n`);
