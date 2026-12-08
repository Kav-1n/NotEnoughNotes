import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { formatString, type StringKey } from '@/ui/strings';
import { editorStrings } from '@/ui/strings/editor';
import { en } from '@/ui/strings/en';
import stringsSource from './strings?raw';
import { syncPlural, syncStrings, syncText, type SyncStringKey } from './strings';

/** B11w's lazy sync catalogue (B11w-fix ruling 1). */

const KEYS = Object.keys(syncStrings) as SyncStringKey[];

/** B11w's own non-test sources under `src/app/sync` (this catalogue excluded). */
function syncSources(): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/(?<!\.test)\.tsx?$/.test(entry.name) && entry.name !== 'strings.ts') {
        out.push(fs.readFileSync(file, 'utf8'));
      }
    }
  };
  walk(path.join(getRepoRoot(), 'src', 'app', 'sync'));
  return out;
}

describe('B11w sync strings', () => {
  it('registers every key on import, so formatString resolves it', () => {
    expect(KEYS.length).toBe(12);
    for (const key of KEYS) {
      expect(formatString(key as string as StringKey)).toBe(syncStrings[key]);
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

  it('uses every key in B11w source', () => {
    const sources = syncSources();
    expect(sources.length).toBeGreaterThan(20);
    const code = sources.join('\n');
    expect(KEYS.filter((key) => !code.includes(`'${key}'`))).toEqual([]);
  });

  it('syncText interpolates and checks keys and params at compile time', () => {
    expect(syncText('sync.activityUploading', { done: '2', total: '5' })).toBe(
      'Backing up · 2 of 5',
    );
    expect(syncText('sync.announceMergeConfirmed', { email: 'other@example.com' })).toBe(
      "Syncing with other@example.com's Google Drive. Nothing was deleted.",
    );
    expect(syncText('sync.offBody')).toBe(syncStrings['sync.offBody']);
    // @ts-expect-error: a key with placeholders needs its params
    void syncText('sync.activityUploading');
    // @ts-expect-error: a key without placeholders takes none
    void syncText('sync.offBody', { count: 1 });
    // @ts-expect-error: a core key is not a sync key (t() reads it)
    void syncText('sync.signInOffline');
  });

  it('syncPlural picks one or other with Intl.PluralRules and passes {count}', () => {
    const forms = { one: 'sync.pendingFilesOne', other: 'sync.pendingFilesMany' } as const;
    expect(syncPlural(1, forms)).toBe('1 file waiting to back up');
    expect(syncPlural(0, forms)).toBe('0 files waiting to back up');
    expect(syncPlural(12, forms)).toBe('12 files waiting to back up');
    // @ts-expect-error: a form may only use {count}
    void syncPlural(2, { one: 'sync.activityUploading', other: 'sync.pendingFilesMany' });
  });
});
