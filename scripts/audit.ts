import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NPM_CLI = path.join(
  path.dirname(process.execPath),
  'node_modules',
  'npm',
  'bin',
  'npm-cli.js',
);

process.stdout.write(
  'Running production vulnerability gate (`npm audit --audit-level=high --omit=dev`)...\n',
);
const prodAudit = spawnSync(
  process.execPath,
  [NPM_CLI, 'audit', '--audit-level=high', '--omit=dev'],
  {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  },
);

if (prodAudit.status !== 0) {
  process.stderr.write('Production `npm audit --audit-level=high --omit=dev` failed.\n');
  process.exit(prodAudit.status ?? 1);
}

process.stdout.write('\nRunning informational full audit (`npm audit`)...\n');
spawnSync(process.execPath, [NPM_CLI, 'audit'], {
  cwd: ROOT_DIR,
  stdio: 'inherit',
});
