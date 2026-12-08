/**
 * Source scan (B10 tests; B4-fix ruling 7): the Library entry loads `boot.ts`, which imports nothing at runtime and
 * loads `wire.ts` (the client facade and the Library results binding) with a literal `import()`. Neither graph
 * reaches `minisearch`, the worker or the editor-side search code (they load with literal `import()` later still),
 * and compose region B10 imports nothing of B10 but the two boots. `recognition/boot.test.ts` scans the recognition
 * boot and wire the same way.
 */
import { describe, expect, it } from 'vitest';

// eslint-disable-next-line nen/import-boundaries -- test-only source scan of this feature's own files
const raw = import.meta.glob<string>(
  ['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx', '!./**/*.bench.ts'],
  { eager: true, query: '?raw', import: 'default' },
);
const sources = new Map(Object.entries(raw));

// eslint-disable-next-line nen/import-boundaries -- test-only source scan of the composition root
const composeRaw = import.meta.glob<string>('../../app/compose.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
});

const FROM_RE = /^[ \t]*(?:import|export)\s+(?!type\b)[^;()='"]*?\bfrom\s*['"]([^'"]+)['"]/gm;
const BARE_RE = /^[ \t]*import\s*['"]([^'"]+)['"]/gm;

/** The specifiers a module loads at evaluation: value imports, re-exports and bare imports (never `import()`). */
function staticImports(text: string): string[] {
  const out: string[] = [];
  for (const re of [FROM_RE, BARE_RE])
    for (const match of text.matchAll(re)) if (match[1] !== undefined) out.push(match[1]);
  return out;
}

/** `spec` imported by `from` (both relative to this folder), as a glob key when it names one of its sources. */
function resolve(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const segment of spec.split('/')) {
    if (segment === '..') parts.pop();
    else if (segment !== '.') parts.push(segment);
  }
  const base = parts.join('/');
  const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
    (candidate) => sources.has(candidate),
  );
  return found ?? base;
}

/** The modules of this folder that `entry` loads statically, and the packages and aliases they import. */
function staticGraph(entry: string): { modules: string[]; external: string[] } {
  const modules = new Set<string>();
  const external = new Set<string>();
  const stack = [entry];
  for (let file = stack.pop(); file !== undefined; file = stack.pop()) {
    if (modules.has(file)) continue;
    modules.add(file);
    for (const spec of staticImports(sources.get(file) ?? '')) {
      if (spec.startsWith('.')) stack.push(resolve(file, spec));
      else external.add(spec);
    }
  }
  return { modules: [...modules].sort(), external: [...external].sort() };
}

describe('static imports', () => {
  it('reads value imports, re-exports and bare imports, never type imports or import()', () => {
    const text = [
      "import { a, type B } from './a';",
      "import type { C } from './c';",
      'import {',
      '  d,',
      '  e,',
      "} from '../d';",
      "export { f } from './f';",
      "export type { G } from './g';",
      "export * from './h';",
      "import './i.css';",
      "const j = await import('./j');",
      "export const k = 'from ./k';",
    ].join('\n');
    expect(staticImports(text).sort()).toEqual(['../d', './a', './f', './h', './i.css']);
  });

  it('resolves relative specifiers to this folder’s sources', () => {
    expect(resolve('./ui/bindResults.tsx', '../types')).toBe('./types.ts');
    expect(resolve('./wire.ts', './ui/bindResults')).toBe('./ui/bindResults.tsx');
    expect(resolve('./ui/FindBar.tsx', './FindBar.module.css')).toBe('./ui/FindBar.module.css');
  });
});

describe('search boot.ts and wire.ts (B4-fix ruling 7)', () => {
  it('boot.ts imports nothing at runtime and loads ./wire with a literal import()', () => {
    expect(sources.size).toBeGreaterThan(10);
    expect(staticGraph('./boot.ts')).toEqual({ modules: ['./boot.ts'], external: [] });
    expect(sources.get('./boot.ts')).toMatch(/\bimport\(\s*'\.\/wire'\s*\)/);
  });

  it('wire.ts loads only the boot, the client facade and the results binding', () => {
    const { modules, external } = staticGraph('./wire.ts');
    expect(modules).toEqual(['./boot.ts', './client.ts', './ui/bindResults.tsx', './wire.ts']);
    expect(external).toEqual(['react']);
  });

  it('never reaches minisearch, the worker, the runtime or the UI modules statically', () => {
    for (const entry of ['./boot.ts', './wire.ts']) {
      const { modules, external } = staticGraph(entry);
      for (const spec of external) expect(spec).not.toMatch(/^(minisearch|onnxruntime-web)/);
      for (const heavy of ['./core.ts', './worker.ts', './runtime.ts', './ui/index.ts'])
        expect(modules).not.toContain(heavy);
    }
  });
});

describe('compose region B10', () => {
  const entries = Object.entries(composeRaw);
  const compose = entries[0]?.[1] ?? '';
  const region = /\/\/ region B10\n([\s\S]*?)\/\/ endregion B10/.exec(
    compose.replace(/\r\n/g, '\n'),
  );

  it('finds compose.ts and its region', () => {
    expect(entries).toHaveLength(1);
    expect(region?.[1]?.length ?? 0).toBeGreaterThan(100);
  });

  it('imports B10 code only through the two boots', () => {
    const b10 = staticImports(compose).filter((spec) =>
      /^@\/features\/(search|recognition)\b/.test(spec),
    );
    expect(b10.sort()).toEqual(['@/features/recognition/boot', '@/features/search/boot']);
    for (const spec of staticImports(compose))
      expect(spec).not.toMatch(/^(minisearch|onnxruntime-web)/);
    expect(compose).not.toMatch(/import\(\s*['"]@\/features\/(search|recognition)/);
  });

  it('loads nothing itself: no import() and no minisearch or ORT in the region', () => {
    // Code only: the region's comments explain what loads with `import()`.
    const body = (region?.[1] ?? '').replace(/\/\/.*$/gm, '');
    expect(body).not.toMatch(/\bimport\s*\(/);
    expect(body).not.toMatch(/minisearch|onnxruntime/);
  });
});
