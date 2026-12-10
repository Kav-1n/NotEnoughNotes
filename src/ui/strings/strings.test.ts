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
  const afterHeading = parts[1];
  if (!afterHeading) {
    throw new Error('Could not locate "## 8. String Table" in docs/design/ia.md.');
  }
  // Stop at the next level-2 heading so later sections are never read as §8.
  const nextHeading = /\r?\n##\s+/.exec(afterHeading);
  const section = nextHeading !== null ? afterHeading.slice(0, nextHeading.index) : afterHeading;

  const table = new Map<string, string>();
  const singleTickRe = /^\| `([^`|]+)` \| `((?:\\.|[^`|])+)` \|$/;
  const doubleTickRe = /^\| `([^`|]+)` \| ``((?:\\.|[^|])+)`` \|$/;

  for (const rawLine of section.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.startsWith('| `')) continue;

    let key: string | undefined;
    let rawVal: string | undefined;
    const dm = doubleTickRe.exec(line);
    if (dm) {
      key = dm[1];
      rawVal = dm[2];
      if (
        rawVal !== undefined &&
        rawVal.startsWith(' ') &&
        rawVal.endsWith(' ') &&
        rawVal.trim().length > 0
      ) {
        rawVal = rawVal.slice(1, -1);
      }
    } else {
      const sm = singleTickRe.exec(line);
      if (sm) {
        key = sm[1];
        rawVal = sm[2];
      }
    }

    if (key === undefined || rawVal === undefined) {
      throw new Error(`Malformed ia.md §8 row: ${line}`);
    }
    const value = rawVal.replace(/\\\|/g, '|');
    if (table.has(key)) {
      throw new Error(`Duplicate ia.md §8 key: "${key}"`);
    }
    table.set(key, value);
  }
  return table;
}

/**
 * Regions temporarily exempt from bidirectional `ia.md` §8 presence (still checked for `// src:`).
 * Empty: all regions including Q2 are folded into `docs/design/ia.md` §8.
 */
export const UNFOLDED_REGIONS: readonly string[] = [];

export function checkCatalogParity(
  iaTable: ReadonlyMap<string, string>,
  catalog: Readonly<Record<string, string>>,
  sources: string | readonly string[],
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

  // Bidirectional parity: scan each catalogue source independently with a region stack so an
  // unclosed or mismatched region cannot leak across files and is always reported.
  const sourceList = typeof sources === 'string' ? [sources] : sources;
  const keyLoc = new Map<string, { lines: string[]; idx: number }>();
  const keyRegion = new Map<string, string>();
  const keyDeclRe = /^\s*["']([^"']+)["']\s*:/;
  const regionStartRe = /^\s*\/\/\s*region\s+(\S+)/;
  const regionEndRe = /^\s*\/\/\s*endregion(?:\s+(\S+))?/;

  for (const src of sourceList) {
    const lines = src.split(/\r?\n/);
    const stack: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      const startMatch = regionStartRe.exec(line);
      if (startMatch?.[1]) {
        stack.push(startMatch[1]);
        continue;
      }
      const endMatch = regionEndRe.exec(line);
      if (endMatch) {
        const endName = endMatch[1];
        const openName = stack[stack.length - 1];
        if (openName === undefined) {
          errors.push(
            `Unexpected "// endregion${endName ? ` ${endName}` : ''}" with no open region.`,
          );
        } else if (endName !== undefined && endName !== openName) {
          errors.push(`Mismatched "// endregion ${endName}" while inside "// region ${openName}".`);
        } else {
          stack.pop();
        }
        continue;
      }
      const m = keyDeclRe.exec(line);
      if (m?.[1]) {
        keyLoc.set(m[1], { lines, idx: i });
        const activeRegion = stack[stack.length - 1];
        if (activeRegion !== undefined) {
          keyRegion.set(m[1], activeRegion);
        }
      }
    }
    for (const unclosed of stack) {
      errors.push(`Unclosed "// region ${unclosed}" at end of catalogue source.`);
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
    const loc = keyLoc.get(key);
    if (loc === undefined || loc.idx === 0) {
      errors.push(
        `Extra key "${key}" is missing a "// src:" provenance comment on the line above.`,
      );
      continue;
    }
    const prevLine = (loc.lines[loc.idx - 1] ?? '').trim();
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
 * Catches plurals (`todos`, `tbds`, `placeholders`); hyphenated "To-do" and keys/comments pass.
 */
export const PLACEHOLDER_VALUE_RE = /\b(?:lorem|ipsum|coming soon|todos?|tbds?|placeholders?)\b/i;

export function findPlaceholderValues(
  catalog: Readonly<Record<string, string>>,
): { key: string; value: string; match: string }[] {
  const hits: { key: string; value: string; match: string }[] = [];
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

    const errors = checkCatalogParity(iaTable, { ...en, ...editorStrings }, [
      enSource,
      editorSource,
    ]);
    expect(errors).toEqual([]);
    expect(iaTable.size).toBeGreaterThanOrEqual(1104);
  });

  it('detects missing keys in either direction, drifted text, unclosed/mismatched regions, and enforces the Q2 exemption', () => {
    const miniIa = new Map<string, string>([
      ['brand.name', 'NotEnoughNotes'],
      ['brand.subtitle', 'Made by Kav1n'],
    ]);
    const badCatalog = {
      'brand.name': 'WrongName',
      'custom.extra': 'Undocumented outside exempt region',
      'q2.exemptWithSrc': 'Allowed while Q2 is unfolded',
      'q2.exemptNoSrc': 'Missing provenance inside Q2',
      'editor.leaked': 'Must not inherit unclosed Q2 region from en.ts',
    };
    const badEnSource = [
      'export const en = {',
      '  "brand.name": "WrongName",',
      '  // src: docs/design/ia.md §8',
      '  "custom.extra": "Undocumented outside exempt region",',
      '  // region Q2',
      '  "q2.exemptNoSrc": "Missing provenance inside Q2",',
      '  // src: docs/task-specs/Q2.md §1',
      '  "q2.exemptWithSrc": "Allowed while Q2 is unfolded",',
      '  // endregion B9',
      '} as const;',
    ].join('\n');
    const badEditorSource = [
      'export const editorStrings = {',
      '  // src: docs/design/ia.md §8',
      '  "editor.leaked": "Must not inherit unclosed Q2 region from en.ts",',
      '} as const;',
    ].join('\n');
    const errors = checkCatalogParity(miniIa, badCatalog, [badEnSource, badEditorSource], ['Q2']);
    expect(UNFOLDED_REGIONS).toEqual([]);
    expect(errors.some((e) => e.includes('Text mismatch'))).toBe(true);
    expect(errors.some((e) => e.includes('Missing ia.md §8 key'))).toBe(true);
    expect(
      errors.some((e) => e.includes('Missing catalog key in docs/design/ia.md §8: "custom.extra"')),
    ).toBe(true);
    expect(errors.some((e) => e.includes('Extra key "q2.exemptNoSrc" must have a "// src:'))).toBe(
      true,
    );
    expect(errors.some((e) => e.includes('Mismatched "// endregion B9"'))).toBe(true);
    expect(errors.some((e) => e.includes('Unclosed "// region Q2"'))).toBe(true);
    expect(
      errors.some((e) =>
        e.includes('Missing catalog key in docs/design/ia.md §8: "editor.leaked"'),
      ),
    ).toBe(true);
    expect(errors.some((e) => e.includes('q2.exemptWithSrc'))).toBe(false);
  });

  it('rejects duplicate §8 keys, malformed orphan rows, unescaped pipes, and stops at §9', () => {
    const validMd = [
      '## 8. String Table',
      '| Key | English Text |',
      '|---|---|',
      '| `a.pipe` | `One \\| Two` |',
      '| `a.tick` | ``Use `x` here`` |',
      '',
      '## 9. Next Section',
      '| `not.aKey` | `Ignored` |',
    ].join('\n');
    const parsed = parseIaStringTable(validMd);
    expect(parsed.get('a.pipe')).toBe('One | Two');
    expect(parsed.get('a.tick')).toBe('Use `x` here');
    expect(parsed.has('not.aKey')).toBe(false);

    const dupMd = '## 8. String Table\n| `a.one` | `Wrong` |\n| `a.one` | `Right` |\n';
    expect(() => parseIaStringTable(dupMd)).toThrow(/Duplicate ia\.md §8 key: "a\.one"/);

    const orphanMd = '## 8. String Table\n| `a.orphan` | unquoted |\n';
    expect(() => parseIaStringTable(orphanMd)).toThrow(/Malformed ia\.md §8 row/);

    const unescapedPipeMd = '## 8. String Table\n| `a.pipe` | `One | Two` |\n';
    expect(() => parseIaStringTable(unescapedPipeMd)).toThrow(/Malformed ia\.md §8 row/);
  });

  it('contains zero placeholder or lorem copy in en.ts and editor.ts values (V1 D3 item 3, R7)', () => {
    expect(findPlaceholderValues({ ...en, ...editorStrings })).toEqual([]);
    // Verify R7 rules: hyphenated "To-do" and placeholder-named keys pass, whole-word + plurals fail.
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
      f: 'Pending TODOs',
      g: 'Placeholders here',
    });
    expect(hits.map((h) => h.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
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
