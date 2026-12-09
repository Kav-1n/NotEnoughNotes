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

/**
 * Regions temporarily exempt from bidirectional `ia.md` §8 presence (still checked for `// src:`).
 * Phase B of V1 folds `Q2`'s keys into `ia.md` §8 and empties this list.
 */
export const UNFOLDED_REGIONS: readonly string[] = ['Q2'];

export function checkCatalogParity(
  iaTable: ReadonlyMap<string, string>,
  catalog: Readonly<Record<string, string>>,
  enSource: string,
  unfoldedRegions: readonly string[] = UNFOLDED_REGIONS,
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

  // Bidirectional parity: every catalog key must appear in ia.md §8 unless it lives inside an
  // explicitly exempted region (currently Q2), in which case it must carry a `// src:` comment.
  const lines = enSource.split(/\r?\n/);
  const keyLineIndex = new Map<string, number>();
  const keyRegion = new Map<string, string>();
  const keyDeclRe = /^\s*["']([^"']+)["']\s*:/;
  const regionStartRe = /^\s*\/\/\s*region\s+(\S+)/;
  const regionEndRe = /^\s*\/\/\s*endregion\b/;
  let currentRegion: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const startMatch = regionStartRe.exec(line);
    if (startMatch?.[1]) {
      currentRegion = startMatch[1];
      continue;
    }
    if (regionEndRe.test(line)) {
      currentRegion = null;
      continue;
    }
    const m = keyDeclRe.exec(line);
    if (m?.[1]) {
      keyLineIndex.set(m[1], i);
      if (currentRegion !== null) {
        keyRegion.set(m[1], currentRegion);
      }
    }
  }

  const exemptSet = new Set(unfoldedRegions);
  for (const key of Object.keys(catalog)) {
    if (iaTable.has(key)) continue;
    const region = keyRegion.get(key);
    if (region === undefined || !exemptSet.has(region)) {
      errors.push(`Missing catalog key in docs/design/ia.md §8: "${key}"`);
      continue;
    }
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

/**
 * Whole-word, case-insensitive placeholder scan over catalog values only (V1 D3 item 3, R7).
 * Hyphenated words like "To-do" do not match `\btodo\b`, and keys/comments are never scanned.
 */
export const PLACEHOLDER_VALUE_RE = /\b(?:lorem|ipsum|coming soon|todo|tbd|placeholder)\b/i;

export function findPlaceholderValues(
  catalog: Readonly<Record<string, string>>,
): Array<{ key: string; value: string; match: string }> {
  const hits: Array<{ key: string; value: string; match: string }> = [];
  for (const [key, value] of Object.entries(catalog)) {
    const m = PLACEHOLDER_VALUE_RE.exec(value);
    if (m) {
      hits.push({ key, value, match: m[0] });
    }
  }
  return hits;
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

    expect(iaTable.size).toBeGreaterThanOrEqual(1104);
    const errors = checkCatalogParity(
      iaTable,
      { ...en, ...editorStrings },
      `${enSource}\n${editorSource}`,
    );
    expect(errors).toEqual([]);
  });

  it('detects missing keys in either direction, drifted text, and enforces the Q2 exemption', () => {
    const miniIa = new Map<string, string>([
      ['brand.name', 'NotEnoughNotes'],
      ['brand.subtitle', 'Made by Kav1n'],
    ]);
    const badCatalog = {
      'brand.name': 'WrongName',
      'custom.extra': 'Undocumented outside exempt region',
      'q2.exemptWithSrc': 'Allowed while Q2 is unfolded',
      'q2.exemptNoSrc': 'Missing provenance inside Q2',
    };
    const badSource = [
      'export const en = {',
      '  "brand.name": "WrongName",',
      '  // src: docs/design/ia.md §8',
      '  "custom.extra": "Undocumented outside exempt region",',
      '  // region Q2',
      '  "q2.exemptNoSrc": "Missing provenance inside Q2",',
      '  // src: docs/task-specs/Q2.md §1',
      '  "q2.exemptWithSrc": "Allowed while Q2 is unfolded",',
      '  // endregion Q2',
      '} as const;',
    ].join('\n');
    const errors = checkCatalogParity(miniIa, badCatalog, badSource);
    expect(errors.length).toBe(4);
    expect(errors.some((e) => e.includes('Text mismatch'))).toBe(true);
    expect(errors.some((e) => e.includes('Missing ia.md §8 key'))).toBe(true);
    expect(
      errors.some((e) => e.includes('Missing catalog key in docs/design/ia.md §8: "custom.extra"')),
    ).toBe(true);
    expect(errors.some((e) => e.includes('Extra key "q2.exemptNoSrc" must have a "// src:'))).toBe(
      true,
    );
    expect(errors.some((e) => e.includes('q2.exemptWithSrc'))).toBe(false);
  });

  it('contains zero placeholder or lorem copy in en.ts and editor.ts values (V1 D3 item 3, R7)', () => {
    expect(findPlaceholderValues({ ...en, ...editorStrings })).toEqual([]);
    // Verify R7 rules: hyphenated "To-do" and placeholder-named keys pass, whole-word tokens fail.
    expect(
      findPlaceholderValues({
        'library.searchPlaceholder': 'To-do list',
        'todo.label': 'Tasks',
      }),
    ).toEqual([]);
    const hits = findPlaceholderValues({
      a: 'Lorem ipsum dolor',
      b: 'Coming soon',
      c: 'TODO fill this',
      d: 'TBD',
      e: 'A placeholder label',
    });
    expect(hits.map((h) => h.key)).toEqual(['a', 'b', 'c', 'd', 'e']);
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
