import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Calls that read repo content without an import, so `vitest related` cannot follow them. */
const DISK_READ =
  /\b(?:readFileSync|readFile|readdirSync|readdir|opendirSync|opendir|globSync|existsSync|statSync|lstatSync|accessSync|createReadStream|copyFileSync|copyFile|cpSync)\b|\bopenSync\(|import\.meta\.glob/;

const entries = fs
  .readFileSync(path.join(ROOT, 'scripts', 'scan-tests.txt'), 'utf8')
  .split('\n')
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => {
    const [test = '', pattern = '', ...rest] = line.split(' ');
    return { test, pattern, rest };
  });

const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
  .split('\n')
  .filter((file) => file !== '' && fs.existsSync(path.join(ROOT, file)));

describe('scripts/scan-tests.txt (check-changed.sh disk-reading tests)', () => {
  it('lists every test file that reads from disk', () => {
    const listed = new Set(entries.map((entry) => entry.test));
    const missing = tracked.filter(
      (file) =>
        /^(?:src|scripts)\/.*\.test\.tsx?$/.test(file) &&
        !listed.has(file) &&
        DISK_READ.test(fs.readFileSync(path.join(ROOT, file), 'utf8')),
    );
    expect(missing).toEqual([]);
  });

  it('has only existing tests and patterns that match a file', () => {
    const stale = entries.filter(
      ({ test, pattern, rest }) =>
        rest.length > 0 ||
        !tracked.includes(test) ||
        (pattern !== '-' && !tracked.some((file) => new RegExp(pattern).test(file))),
    );
    expect(stale).toEqual([]);
  });
});
