/**
 * Source scan (B10 tests; B4-fix ruling 7): the Library entry loads `boot.ts`, which imports nothing at runtime and
 * loads `wire.ts` (the client facade and the Settings card binding) with a literal `import()`. Neither graph reaches
 * `onnxruntime-web`, the worker, the runtime or the editor-side recognition code (they load with literal `import()`
 * later still). `search/boot.test.ts` scans the search boot and compose region B10.
 */
import { describe, expect, it } from 'vitest';

// eslint-disable-next-line nen/import-boundaries -- test-only source scan of this feature's own files
const raw = import.meta.glob<string>(
  ['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx', '!./**/*.bench.ts'],
  { eager: true, query: '?raw', import: 'default' },
);
const sources = new Map(Object.entries(raw));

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

describe('recognition boot.ts and wire.ts (B4-fix ruling 7)', () => {
  it('boot.ts imports nothing at runtime and loads ./wire with a literal import()', () => {
    expect(sources.size).toBeGreaterThan(10);
    expect(staticGraph('./boot.ts')).toEqual({ modules: ['./boot.ts'], external: [] });
    expect(sources.get('./boot.ts')).toMatch(/\bimport\(\s*'\.\/wire'\s*\)/);
  });

  it('wire.ts loads only the boot, the client facade and the Settings card binding', () => {
    const { modules, external } = staticGraph('./wire.ts');
    expect(modules).toEqual(['./boot.ts', './client.ts', './ui/bindCard.tsx', './wire.ts']);
    expect(external).toEqual(['react']);
  });

  it('never reaches ORT, the worker, the runtime, the manifest or the UI modules statically', () => {
    for (const entry of ['./boot.ts', './wire.ts']) {
      const { modules, external } = staticGraph(entry);
      for (const spec of external) expect(spec).not.toMatch(/^(onnxruntime-web|minisearch)/);
      for (const heavy of [
        './ort.ts',
        './worker.ts',
        './runtime.ts',
        './manifest.ts',
        './convert.ts',
        './ui/index.ts',
        './ui/RecognitionCard.tsx',
      ])
        expect(modules).not.toContain(heavy);
    }
  });

  it('follows re-exports and relative paths, and skips type imports', () => {
    expect(staticImports("export { a } from './a';\nexport type { B } from './b';")).toEqual([
      './a',
    ]);
    expect(resolve('./ui/bindCard.tsx', '../types')).toBe('./types.ts');
  });
});
