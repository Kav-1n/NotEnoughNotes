import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_TITLE_CHARS, exportFileName, isoDay, sanitizeTitle } from './filename';

describe('export file names (B7 item 9)', () => {
  it('names the file <title> – <yyyy-mm-dd>.<ext> in local time', () => {
    const ms = new Date(2026, 11, 8, 23, 30).getTime();
    expect(isoDay(ms)).toBe('2026-12-08');
    expect(exportFileName('Trip notes', ms, 'Untitled')).toBe('Trip notes – 2026-12-08.pdf');
    expect(exportFileName('Trip notes', ms, 'Untitled', 'nen')).toBe('Trip notes – 2026-12-08.nen');
    // C2: a selection exports as PNG, SVG or PDF under the same name.
    expect(exportFileName('Trip notes', ms, 'Untitled', 'png')).toBe('Trip notes – 2026-12-08.png');
    expect(exportFileName('Trip notes', ms, 'Untitled', 'svg')).toBe('Trip notes – 2026-12-08.svg');
    expect(isoDay(Number.NaN)).toBe(isoDay(0));
  });

  it('removes separators, reserved and control characters, dots and spaces at the ends', () => {
    expect(sanitizeTitle('a/b\\c:d*e?f"g<h>i|j', 'x')).toBe('a b c d e f g h i j');
    expect(sanitizeTitle('  ..Notes\u0000\u200e\u202e..  ', 'x')).toBe('Notes');
    expect(sanitizeTitle('line\u2028two\ttabs', 'x')).toBe('line two tabs');
    expect(sanitizeTitle('...', 'Fallback')).toBe('Fallback');
    expect(exportFileName('', 0, '')).toMatch(/^Notebook – /u);
  });

  it('keeps at most MAX_TITLE_CHARS code points without cutting a surrogate pair', () => {
    const long = '😀'.repeat(MAX_TITLE_CHARS + 20);
    const out = sanitizeTitle(long, 'x');
    expect(Array.from(out)).toHaveLength(MAX_TITLE_CHARS);
    expect(out).toBe('😀'.repeat(MAX_TITLE_CHARS));
    expect(sanitizeTitle(`${'a'.repeat(MAX_TITLE_CHARS - 1)} b`, 'x')).toBe(
      'a'.repeat(MAX_TITLE_CHARS - 1),
    );
  });

  it('sanitised names never hold separators or controls (fast-check)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 160 }), (title) => {
        const name = exportFileName(title, 0, 'Untitled');
        const base = name.slice(0, name.lastIndexOf(' – '));
        expect(base).not.toMatch(/[/\\:*?"<>|]/u);
        // eslint-disable-next-line no-control-regex -- the assertion is about control characters
        expect(base).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u);
        expect(base).toBe(base.trim());
        expect(base.startsWith('.')).toBe(false);
        expect(Array.from(base).length).toBeLessThanOrEqual(MAX_TITLE_CHARS);
        expect(base.length).toBeGreaterThan(0);
      }),
      { seed: 3, numRuns: 300 },
    );
  });
});
