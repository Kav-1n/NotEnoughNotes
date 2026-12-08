import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { editorStrings } from './editor';
import { en } from './en';
import { formatBytes, formatDate, formatNumber, formatRelativeTime } from './format';
import { t, tPlural, type StringKey } from './t';

/**
 * Pure parser for the `docs/design/ia.md` §8 string table and `en.ts` provenance comments,
 * exported for direct testing of negative cases too.
 */
export function parseIaStringTable(iaMarkdown: string): Map<string, string> {
  const parts = iaMarkdown.split('## 8. String Table');
  const section = parts[1];
  if (!section) {
    throw new Error('Could not locate "## 8. String Table" in docs/design/ia.md.');
  }
  const table = new Map<string, string>();
  const rowRe = /^\| `([^`]+)` \| `(.+)` \|$/gm;
  let match: RegExpExecArray | null = rowRe.exec(section);
  while (match !== null) {
    const key = match[1];
    const value = match[2];
    if (key !== undefined && value !== undefined) {
      table.set(key, value);
    }
    match = rowRe.exec(section);
  }
  return table;
}

export function checkCatalogParity(
  iaTable: ReadonlyMap<string, string>,
  catalog: Readonly<Record<string, string>>,
  enSource: string,
): string[] {
  const errors: string[] = [];

  for (const [key, expectedText] of iaTable.entries()) {
    if (!Object.prototype.hasOwnProperty.call(catalog, key)) {
      errors.push(`Missing ia.md §8 key in en.ts: "${key}"`);
    } else if (catalog[key] !== expectedText) {
      errors.push(
        `Text mismatch for "${key}": en.ts=${JSON.stringify(catalog[key])} vs ia.md=${JSON.stringify(expectedText)}`,
      );
    }
  }

  // Every key in en.ts that is NOT in ia.md §8 must carry a `// src:` provenance comment on the line above.
  const lines = enSource.split(/\r?\n/);
  const keyLineIndex = new Map<string, number>();
  const keyDeclRe = /^\s*["']([^"']+)["']\s*:/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const m = keyDeclRe.exec(line);
    if (m?.[1]) {
      keyLineIndex.set(m[1], i);
    }
  }

  for (const key of Object.keys(catalog)) {
    if (iaTable.has(key)) continue;
    const idx = keyLineIndex.get(key);
    if (idx === undefined || idx === 0) {
      errors.push(
        `Extra key "${key}" is missing a "// src:" provenance comment on the line above.`,
      );
      continue;
    }
    const prevLine = (lines[idx - 1] ?? '').trim();
    if (!/^\/\/\s*src:\s+\S+/.test(prevLine)) {
      errors.push(
        `Extra key "${key}" must have a "// src: <doc> §<section>" comment directly above (found: ${JSON.stringify(prevLine)}).`,
      );
    }
  }

  return errors;
}

const EXPECTED_OWNER_BLOCKS = [
  'B1b',
  'B2w',
  'B3',
  'B3s',
  'B3x',
  'B4',
  'B5',
  'B6',
  'B7',
  'B8',
  'B9',
  'B9b',
  'B10',
  'B11',
  'B11w',
  'B11v',
  'B12',
  'B13',
  'B14',
] as const;

describe('src/ui/strings — catalog parity & owner blocks', () => {
  it('matches every key and text in docs/design/ia.md §8 verbatim and enforces // src: on extras', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const iaMd = fs.readFileSync(path.join(root, 'docs', 'design', 'ia.md'), 'utf8');
    const enSource = fs.readFileSync(path.join(root, 'src', 'ui', 'strings', 'en.ts'), 'utf8');
    const editorSource = fs.readFileSync(
      path.join(root, 'src', 'ui', 'strings', 'editor.ts'),
      'utf8',
    );
    const iaTable = parseIaStringTable(iaMd);

    expect(iaTable.size).toBeGreaterThanOrEqual(421);
    const errors = checkCatalogParity(
      iaTable,
      { ...en, ...editorStrings },
      `${enSource}\n${editorSource}`,
    );
    expect(errors).toEqual([]);
  });

  it('detects missing keys, drifted text, and undocumented extra keys', () => {
    const miniIa = new Map<string, string>([
      ['brand.name', 'NotEnoughNotes'],
      ['brand.subtitle', 'Made by Kav1n'],
    ]);
    const badCatalog = {
      'brand.name': 'WrongName',
      'custom.extra': 'Undocumented',
    };
    const badSource = `export const en = {\n  "brand.name": "WrongName",\n  "custom.extra": "Undocumented",\n} as const;`;
    const errors = checkCatalogParity(miniIa, badCatalog, badSource);
    expect(errors.length).toBe(3);
    expect(errors.some((e) => e.includes('Text mismatch'))).toBe(true);
    expect(errors.some((e) => e.includes('Missing ia.md §8 key'))).toBe(true);
    expect(errors.some((e) => e.includes('must have a "// src:'))).toBe(true);
  });

  it('includes all 19 amended empty per-task owner blocks in en.ts', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const enSource = fs.readFileSync(
      path.join(getRepoRoot(), 'src', 'ui', 'strings', 'en.ts'),
      'utf8',
    );
    for (const owner of EXPECTED_OWNER_BLOCKS) {
      expect(enSource).toContain(`// region ${owner}`);
      expect(enSource).toContain(`// endregion ${owner}`);
    }
  });
});

describe('src/ui/strings — t() & tPlural()', () => {
  it('resolves plain keys and interpolates placeholders accurately', () => {
    expect(t('brand.name')).toBe('NotEnoughNotes');
    expect(t('brand.subtitle')).toBe('Made by Kav1n');
    expect(t('editor.pageIndicator', { current: 3, total: 8 })).toBe('3 of 8');
    expect(t('sync.accountMergeTitle', { email: 'maya@example.com' })).toBe(
      "Merge this iPad's notes into maya@example.com's Google Drive?",
    );
  });

  it('rejects missing, extra, or spurious params at compile time', () => {
    // @ts-expect-error -- missing required {total} param
    void t('editor.pageIndicator', { current: 3 });
    // @ts-expect-error -- extra unknown param
    void t('editor.pageIndicator', { current: 3, total: 8, extra: 'nope' });
    // @ts-expect-error -- key has no placeholders
    void t('brand.name', { unused: 1 });
    // @ts-expect-error -- key with placeholders requires params object
    void t('editor.pageIndicator');
    expect(true).toBe(true);
  });

  it('selects zero / one / other forms via Intl.PluralRules(en-US)', () => {
    const offlineForms: { zero: StringKey; one: StringKey; other: StringKey } = {
      zero: 'sync.offlineEmpty',
      one: 'sync.offlineOne',
      other: 'sync.offlineMany',
    };
    expect(tPlural(0, offlineForms)).toBe('Offline');
    expect(tPlural(1, offlineForms)).toBe('Offline · 1 change saved on this iPad');
    expect(tPlural(4, offlineForms)).toBe('Offline · 4 changes saved on this iPad');

    const folderForms = {
      zero: 'library.deleteFolderTitleEmpty' as const,
      one: 'library.deleteFolderTitleOne' as const,
      other: 'library.deleteFolderTitle' as const,
    };
    expect(tPlural(0, folderForms, { folder: 'Chem' })).toBe('Move "Chem" to Trash?');
    expect(tPlural(1, folderForms, { folder: 'Chem' })).toBe(
      'Move "Chem" and its 1 notebook to Trash?',
    );
    expect(tPlural(3, folderForms, { folder: 'Chem' })).toBe(
      'Move "Chem" and its 3 notebooks to Trash?',
    );
  });
});

describe('src/ui/strings — Intl formatters', () => {
  it('formats numbers, dates in fixed UTC timezone, relative time, and byte sizes', () => {
    expect(formatNumber(12345.6, { maximumFractionDigits: 1 })).toBe('12,345.6');

    const fixedMs = Date.UTC(2026, 11, 7, 15, 30, 0);
    expect(
      formatDate(fixedMs, {
        timeZone: 'UTC',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    ).toBe('Dec 7, 2026');

    expect(formatRelativeTime(0, 'day')).toBe('today');
    expect(formatRelativeTime(-1, 'day')).toBe('yesterday');
    expect(formatRelativeTime(-5, 'minute')).toBe('5 minutes ago');

    expect(formatBytes(0)).toBe('0 byte');
    expect(formatBytes(512)).toBe('512 byte');
    expect(formatBytes(1_500)).toBe('1.5 kB');
    expect(formatBytes(60_000_000)).toBe('60 MB');
    expect(formatBytes(2_500_000_000)).toBe('2.5 GB');
  });
});
