import { describe, expect, it } from 'vitest';
import {
  areaOf,
  catalogueNamespaceSpans,
  decodeSegments,
  deltaRows,
  groupRows,
  isLucideIcon,
  lucideIconName,
  mergeModules,
  moduleKeyOf,
  packageOf,
  parseArgs,
  piecesFromSegments,
  scaleToTotal,
  shortestChain,
  spansToRanges,
  splitCatalogueByNamespace,
} from './bundle-report.ts';

describe('decodeSegments / piecesFromSegments', () => {
  it('decodes VLQ segments and assigns text to the owning source', () => {
    // "AAAA" = col 0 src 0; "IAAA" = +4 cols, same src; "ICAA" = +4 cols, src +1; one-field "I" = +4 cols, no source.
    const code = 'aaaabbbbccccdddd';
    const segs = decodeSegments('AAAA,ICAA,IAAA,I', code);
    expect(segs.map((s) => [s.start, s.source])).toEqual([
      [0, 0],
      [4, 1],
      [8, 1],
      [12, -1],
    ]);
    const pieces = piecesFromSegments(segs, code.length);
    expect(pieces).toEqual([
      { owner: 0, start: 0, end: 4 },
      { owner: 1, start: 4, end: 12 },
      { owner: -1, start: 12, end: 16 },
    ]);
    expect(pieces.reduce((a, p) => a + p.end - p.start, 0)).toBe(code.length);
  });

  it('handles several lines and multi-digit VLQ values', () => {
    const code = `${'x'.repeat(40)}\n${'y'.repeat(10)}`;
    // "oB": genCol = 20 (two VLQ digits), then line 2 "AAAA" resets the column.
    const segs = decodeSegments('AAAA,oBCAA;AAAA', code);
    expect(segs.map((s) => s.start)).toEqual([0, 20, 41]);
    expect(segs.map((s) => s.source)).toEqual([0, 1, 1]);
  });

  it('keeps the first piece as unmapped when the code starts before any segment', () => {
    const pieces = piecesFromSegments([{ start: 3, source: 0 }], 8);
    expect(pieces).toEqual([
      { owner: -1, start: 0, end: 3 },
      { owner: 0, start: 3, end: 8 },
    ]);
  });

  it('rejects invalid mappings', () => {
    expect(() => decodeSegments('A!A', 'abc')).toThrow(/Invalid VLQ/);
  });
});

describe('catalogue namespace split', () => {
  const code =
    'var en={"brand.name":"X","library.a":"A","library.b":"B","sync.x":"S","library.c":"C"};';

  it('splits spans by key namespace and covers the whole text', () => {
    const spans = catalogueNamespaceSpans(code);
    expect(spans.map((s) => s.ns)).toEqual(['brand', 'library', 'library', 'sync', 'library']);
    expect(spans[0]?.start).toBe(0);
    expect(spans[spans.length - 1]?.end).toBe(code.length);
    const split = splitCatalogueByNamespace(code);
    expect([...split.values()].join('').length).toBe(code.length);
    expect(split.get('library')).toContain('"library.a":"A"');
    expect(split.get('library')).toContain('"library.c":"C"');
    expect(split.get('sync')).toBe('"sync.x":"S",');
  });

  it('also works on pretty-printed code with single quotes', () => {
    const split = splitCatalogueByNamespace("{\n 'a11y.skip': 'S',\n 'nav.x': 'N',\n}");
    expect([...split.keys()]).toEqual(['a11y', 'nav']);
  });

  it('maps spans back to code ranges across pieces', () => {
    const pieces = [
      { start: 0, end: 10 },
      { start: 20, end: 30 },
    ];
    expect(spansToRanges(pieces, { start: 5, end: 15 })).toEqual([
      { start: 5, end: 10 },
      { start: 20, end: 25 },
    ]);
  });
});

describe('scaleToTotal / groupRows / deltaRows', () => {
  it('scales estimates so they sum to the real total', () => {
    const scaled = scaleToTotal([10, 30, 60], 50);
    expect(scaled).toEqual([5, 15, 30]);
    expect(scaled.reduce((a, b) => a + b, 0)).toBeCloseTo(50);
    expect(scaleToTotal([0, 0], 10)).toEqual([0, 0]);
  });

  it('groups items by key, skipping nulls, sorted by gzip', () => {
    const rows = groupRows(
      [
        { k: 'a', raw: 1, gz: 1 },
        { k: 'b', raw: 5, gz: 5 },
        { k: 'a', raw: 2, gz: 2 },
        { k: null, raw: 9, gz: 9 },
      ],
      (i) => i.k,
    );
    expect(rows).toEqual([
      { name: 'b', raw: 5, gz: 5, modules: 1 },
      { name: 'a', raw: 3, gz: 3, modules: 2 },
    ]);
  });

  it('computes per-name deltas including added and removed names', () => {
    const base = new Map([
      ['a', { raw: 10, gz: 4 }],
      ['gone', { raw: 5, gz: 2 }],
      ['same', { raw: 1, gz: 1 }],
    ]);
    const head = new Map([
      ['a', { raw: 30, gz: 10 }],
      ['new', { raw: 8, gz: 3 }],
      ['same', { raw: 1, gz: 1 }],
    ]);
    const rows = deltaRows(base, head);
    expect(rows.map((r) => [r.name, r.deltaGz, r.deltaRaw])).toEqual([
      ['a', 6, 20],
      ['new', 3, 8],
      ['gone', -2, -5],
    ]);
    expect(deltaRows(base, head, 4).map((r) => r.name)).toEqual(['a']);
  });

  it('merges module stats with the same key', () => {
    const merged = mergeModules([
      { key: 'k', scope: 'initial', chunk: 'a.js', raw: 1, gz: 1 },
      { key: 'k', scope: 'initial', chunk: 'b.js', raw: 2, gz: 3 },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ raw: 3, gz: 4 });
  });
});

describe('classification', () => {
  it('finds packages, including scoped ones and nested node_modules', () => {
    expect(packageOf('node_modules/react-dom/cjs/x.js')).toBe('react-dom');
    expect(packageOf('node_modules/@scope/pkg/dist/a.js')).toBe('@scope/pkg');
    expect(packageOf('node_modules/a/node_modules/b/index.js')).toBe('b');
    expect(packageOf('src/app/x.ts')).toBeNull();
  });

  it('recognises Lucide icon modules only', () => {
    expect(isLucideIcon('node_modules/lucide-react/dist/esm/icons/arrow-left.mjs')).toBe(true);
    expect(isLucideIcon('node_modules/lucide-react/dist/esm/createLucideIcon.mjs')).toBe(false);
    expect(isLucideIcon('node_modules/other/dist/icons/x.mjs')).toBe(false);
  });

  it('assigns source areas', () => {
    expect(areaOf('src/ui/strings/en.ts')).toBe('src/ui/strings/en.ts');
    expect(areaOf('src/ui/icons/Icon.tsx')).toBe('src/ui/icons');
    expect(areaOf('src/app/library/index.tsx')).toBe('src/app/library');
    expect(areaOf('src/app/compose.ts')).toBe('src/app');
    expect(areaOf('src/features/templates/index.ts')).toBe('src/features/templates');
    expect(areaOf('src/model/page.ts')).toBe('src/model');
    expect(areaOf('src/main.tsx')).toBe('src');
    expect(areaOf('node_modules/x/y.js')).toBeNull();
  });

  it('normalises module ids to repo-relative keys', () => {
    expect(moduleKeyOf('/tmp/w/src/a.ts?used', '/tmp/w')).toBe('src/a.ts');
    expect(moduleKeyOf('/real/other/node_modules/react/index.js', '/tmp/w')).toBe(
      'node_modules/react/index.js',
    );
    expect(moduleKeyOf('/x/@vite-plugin-pwa/virtual:pwa-register', '/tmp/w')).toBe(
      'virtual:pwa-register',
    );
  });
});

describe('shortestChain', () => {
  const edges = new Map<string, string[]>([
    ['root', ['a', 'b']],
    ['a', ['c']],
    ['b', ['d']],
    ['d', ['c']],
  ]);

  it('finds the shortest static path', () => {
    expect(shortestChain(edges, ['root'], 'c')).toEqual(['root', 'a', 'c']);
    expect(shortestChain(edges, ['root'], 'root')).toEqual(['root']);
  });

  it('returns null when the target is unreachable', () => {
    expect(shortestChain(edges, ['root'], 'zzz')).toBeNull();
  });
});

describe('parseArgs', () => {
  it('parses options and defaults', () => {
    expect(parseArgs([])).toEqual({
      out: null,
      base: null,
      head: null,
      json: null,
      headDir: null,
      fromJson: null,
      top: 30,
    });
    expect(parseArgs(['--base', 'abc', '--top', '5', '--out', '/tmp/x'])).toMatchObject({
      base: 'abc',
      top: 5,
      out: '/tmp/x',
    });
  });

  it('rejects unknown options, missing values and bad numbers', () => {
    expect(() => parseArgs(['--nope', '1'])).toThrow(/Unknown option/);
    expect(() => parseArgs(['--base'])).toThrow(/Missing value/);
    expect(() => parseArgs(['--top', 'x'])).toThrow(/positive integer/);
    expect(() => parseArgs(['stray'])).toThrow(/Unexpected argument/);
  });
});

describe('lucideIconName', () => {
  it('strips .mjs and .js from Lucide module keys', () => {
    expect(lucideIconName('node_modules/lucide-react/dist/esm/icons/eraser.mjs')).toBe('eraser');
    expect(lucideIconName('node_modules/lucide-react/dist/esm/icons/pen-line.js')).toBe('pen-line');
  });
});
