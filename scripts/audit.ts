import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveNpmInvocation } from './npm.ts';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

process.stdout.write(
  'Running production vulnerability gate (`npm audit --audit-level=high --omit=dev`)...\n',
);
const prodNpm = resolveNpmInvocation(['audit', '--audit-level=high', '--omit=dev']);
const prodAudit = spawnSync(prodNpm.command, prodNpm.args, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
  shell: prodNpm.shell,
});

if (prodAudit.status !== 0) {
  process.stderr.write('Production `npm audit --audit-level=high --omit=dev` failed.\n');
  process.exit(prodAudit.status ?? 1);
}

process.stdout.write('\nRunning informational full audit (`npm audit`)...\n');
const infoNpm = resolveNpmInvocation(['audit']);
spawnSync(infoNpm.command, infoNpm.args, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
  shell: infoNpm.shell,
});
