import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { formatString, type StringKey } from '@/ui/strings';
import { editorStrings } from '@/ui/strings/editor';
import { en } from '@/ui/strings/en';
import stringsSource from './strings?raw';
import { versionsStrings, versionsText, type VersionsStringKey } from './strings';

/** B11v's lazy catalogue (P1 string rules): registered on import, kept out of the initial chunk's catalogues. */

const KEYS = Object.keys(versionsStrings) as VersionsStringKey[];

/** B11v's own non-test sources under `src/app/sync/versions` (this catalogue excluded). */
function versionsSources(): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const dir = path.join(getRepoRoot(), 'src', 'app', 'sync', 'versions');
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && /(?<!\.test)\.tsx?$/.test(entry.name) && entry.name !== 'strings.ts',
    )
    .map((entry) => fs.readFileSync(path.join(dir, entry.name), 'utf8'));
}

describe('B11v versions strings', () => {
  it('registers every key on import, so formatString resolves it', () => {
    expect(KEYS.length).toBeGreaterThan(0);
    for (const key of KEYS) {
      expect(versionsStrings[key].trim()).not.toBe('');
      expect(formatString(key as string as StringKey)).toBe(versionsStrings[key]);
    }
  });

  it('keeps every key out of en.ts (the library entry) and editor.ts', () => {
    const elsewhere = new Set([...Object.keys(en), ...Object.keys(editorStrings)]);
    expect(KEYS.filter((key) => elsewhere.has(key))).toEqual([]);
  });

  it('puts a // src: note on the line above each key, as en.ts does', () => {
    const lines = stringsSource.split('\n');
    for (const key of KEYS) {
      const at = lines.findIndex((line) => line.trimStart().startsWith(`'${key}':`));
      expect(at, key).toBeGreaterThan(0);
      expect(lines[at - 1]?.trim(), key).toMatch(/^\/\/ src: \S/);
    }
  });

  it('uses every key in B11v source', () => {
    const code = versionsSources().join('\n');
    expect(KEYS.filter((key) => !code.includes(`'${key}'`))).toEqual([]);
  });

  it('versionsText interpolates and checks keys and params at compile time', () => {
    expect(versionsText('sync.restoredNotebookTitle', { title: 'Mechanics', date: 'Dec 6' })).toBe(
      'Mechanics (restored Dec 6)',
    );
    expect(versionsText('sync.exportBackup')).toBe('Export backup');
    // @ts-expect-error: a key with placeholders needs its params
    void versionsText('sync.restoredNotebookTitle');
    // @ts-expect-error: a key without placeholders takes none
    void versionsText('sync.exportBackup', { count: 1 });
    // @ts-expect-error: a core key is not a versions key (t() reads it)
    void versionsText('sync.versionsTitle');
  });
});
