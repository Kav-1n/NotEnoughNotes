import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * CI stage 5 guards for the lazy editor catalogues (P1 slice A).
 *
 * Library code (the static closure of `src/main.tsx` and `src/app/library/index.tsx`, the same set `check-bundle`
 * budgets as "initial JS") must not use strings or icons that only the editor chunk registers:
 *   1. no literal in the initial closure equals a key of `src/ui/strings/editor.ts`;
 *   2. every `t('…')` literal anywhere resolves in the core or editor catalogue, and no key is in both;
 *   3. no literal in the initial closure equals an icon name of `src/ui/icons/editorIcons.ts`
 *      (`Icon.tsx`'s core registry is what the library has);
 *   4. the initial closure never imports the editor catalogue modules or `registerEditor.ts`;
 *   5. every lazy chunk reachable from the initial closure through `import()` whose static closure uses an editor
 *      key or icon also contains `src/ui/strings/registerEditor.ts` (the editor route reaches it through
 *      `installs.ts`, the gallery imports it directly), because the library can open such a chunk before any
 *      `installEditor` has run.
 * A moved key or icon used from library code would otherwise render as a key or an empty box until the editor
 * has been opened. Fix a failure by moving the key (or icon) back to `en.ts` (or the `CORE_ICON_MAP`).
 *
 * Source-based on purpose: no build, so it runs on every branch in stage 5. Imports are found with a small scanner
 * (static `import`/`export … from`, `import type` skipped, `import()` skipped), so a literal that is only reachable
 * through a dynamic `import()` is not counted as library code, exactly like the bundler.
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const INITIAL_ROOTS = ['src/main.tsx', 'src/app/library/index.tsx'] as const;
export const EDITOR_STRINGS_FILE = 'src/ui/strings/editor.ts';
export const EDITOR_ICONS_FILE = 'src/ui/icons/editorIcons.ts';
export const REGISTER_FILE = 'src/ui/strings/registerEditor.ts';
const CORE_STRINGS_FILE = 'src/ui/strings/en.ts';
const ICON_FILE = 'src/ui/icons/Icon.tsx';

const SOURCE_EXT_RE = /\.tsx?$/;
const TEST_FILE_RE = /\.test\.tsx?$/;

/** Removes block and line comments (a line comment must not follow a `:` or a quote, so URLs survive). */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

/** Marker that exempts the ICON names on its own line and on the next line (never string keys). */
export const NOT_AN_ICON_MARKER = 'catalogue-guard: not-an-icon';

export interface LineLiteral {
  readonly text: string;
  readonly line: number;
}

/** Every string literal with its 1-based line; `exemptIcons` is true when the marker is on that line or the line above. */
export function literalsByLine(source: string): (LineLiteral & { exemptIcons: boolean })[] {
  const raw = source.split('\n');
  const code = stripComments(source).split('\n');
  const out: (LineLiteral & { exemptIcons: boolean })[] = [];
  code.forEach((line, i) => {
    const exemptIcons =
      (raw[i] ?? '').includes(NOT_AN_ICON_MARKER) ||
      (i > 0 && (raw[i - 1] ?? '').includes(NOT_AN_ICON_MARKER));
    for (const m of line.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
      if (m[2] !== undefined) out.push({ text: m[2], line: i + 1, exemptIcons });
    }
  });
  return out;
}

/** True when an import/export clause (text between the keyword and `from`) is only `{ type A, type B }`. */
function isTypeOnlyClause(clause: string): boolean {
  const m = /^\{([^}]*)\}$/.exec(clause.trim());
  if (m?.[1] === undefined) return false;
  const items = m[1]
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '');
  return items.length > 0 && items.every((x) => /^type\s/.test(x));
}

/** Specifiers of static value imports and re-exports (`import type` / `export type` and `import()` excluded). */
export function staticImportSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  const fromRe =
    /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:([^;'"`]*?)\s*\bfrom\s*)?['"]([^'"]+)['"]/g;
  for (const m of code.matchAll(fromRe)) {
    const specifier = m[3];
    if (m[1] !== undefined || specifier === undefined) continue;
    if (m[2] !== undefined && isTypeOnlyClause(m[2])) continue;
    found.push(specifier);
  }
  return found;
}

/** Specifiers of dynamic `import('…')` calls with a literal argument. */
export function dynamicImportSpecifiers(source: string): string[] {
  const out: string[] = [];
  for (const m of stripComments(source).matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*,?\s*\)/g)) {
    if (m[1] !== undefined) out.push(m[1]);
  }
  return out;
}

/** Every quoted string literal's text in a source file (comments removed). */
export function stringLiterals(source: string): Set<string> {
  const code = stripComments(source);
  const out = new Set<string>();
  for (const m of code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    if (m[2] !== undefined) out.add(m[2]);
  }
  return out;
}

export interface SourceHost {
  read(file: string): string;
  exists(file: string): boolean;
}

/** Resolves `@/x`, `./x`, `../x` to a repo-relative `.ts`/`.tsx` file, or null for packages and assets. */
export function resolveImport(host: SourceHost, from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith('@/')) base = `src/${specifier.slice(2)}`;
  else if (specifier.startsWith('.'))
    base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  else return null;
  const candidates = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base];
  for (const candidate of candidates) {
    if (SOURCE_EXT_RE.test(candidate) && host.exists(candidate)) return candidate;
  }
  return null;
}

/** Static closure (value imports only, test files skipped) of the given roots. */
export function staticClosure(host: SourceHost, roots: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  for (const file of queue) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of staticImportSpecifiers(host.read(file))) {
      const resolved = resolveImport(host, file, specifier);
      if (resolved !== null && !TEST_FILE_RE.test(resolved)) queue.push(resolved);
    }
  }
  return seen;
}

/** Quoted keys at the start of an object-literal line: `'a.b': …` or `"a.b": …` (strings) / `'a-b': Comp,` (icons). */
export function catalogueKeys(source: string): string[] {
  const keys: string[] = [];
  for (const m of source.matchAll(/^ {2}(?:(['"])([^'"\n]+)\1|([A-Za-z][A-Za-z0-9]*)):/gm)) {
    const key = m[2] ?? m[3];
    if (key !== undefined) keys.push(key);
  }
  return keys;
}

export interface GuardInput {
  readonly host: SourceHost;
  readonly closure: ReadonlySet<string>;
  readonly coreKeys: readonly string[];
  readonly editorKeys: readonly string[];
  readonly coreIcons: readonly string[];
  readonly editorIcons: readonly string[];
  /** Repo-relative non-test source files scanned for `t('…')` literals. */
  readonly allSourceFiles: readonly string[];
}

const SKIPPED_FOR_LITERALS = new Set([
  CORE_STRINGS_FILE,
  EDITOR_STRINGS_FILE,
  ICON_FILE,
  EDITOR_ICONS_FILE,
]);

/** Guards 1, 3 and 4: library-closure files must not use editor-only keys or icons or import their catalogues. */
export function checkLibraryClosure(input: GuardInput): string[] {
  const errors: string[] = [];
  const editorKeys = new Set(input.editorKeys);
  const editorIcons = new Set(input.editorIcons);
  for (const file of input.closure) {
    if (file === EDITOR_STRINGS_FILE || file === EDITOR_ICONS_FILE || file === REGISTER_FILE) {
      errors.push(
        `${file} is in the library's initial closure: it must only be imported from the editor chunk (src/app/editor/installs.ts) or a lazy chunk.`,
      );
      continue;
    }
    if (SKIPPED_FOR_LITERALS.has(file)) continue;
    for (const { text, line, exemptIcons } of literalsByLine(input.host.read(file))) {
      if (editorKeys.has(text)) {
        errors.push(
          `${file}:${String(line)}: string key "${text}" is editor-only (src/ui/strings/editor.ts) but this file is library code; move the key to en.ts.`,
        );
      }
      if (editorIcons.has(text) && !exemptIcons) {
        errors.push(
          `${file}:${String(line)}: icon "${text}" is editor-only (src/ui/icons/editorIcons.ts) but this file is library code. Either move the icon to CORE_ICON_MAP in Icon.tsx if a library route renders it, or, if the string is not an icon name, add a "// ${NOT_AN_ICON_MARKER}" comment on that line or the line above.`,
        );
      }
    }
  }
  return errors;
}

export interface LazyTarget {
  readonly target: string;
  readonly usesEditorCatalogue: boolean;
  /** The chunk's OWN static closure contains `registerEditor.ts` (never inherited from the importing chunk). */
  readonly registers: boolean;
}

/** Whether a source file uses an editor-only key or icon literal. */
function usesEditorLiteral(input: GuardInput, file: string): boolean {
  if (SKIPPED_FOR_LITERALS.has(file) || file === REGISTER_FILE) return false;
  const editorKeys = new Set(input.editorKeys);
  const editorIcons = new Set(input.editorIcons);
  for (const { text, exemptIcons } of literalsByLine(input.host.read(file))) {
    if (editorKeys.has(text) || (editorIcons.has(text) && !exemptIcons)) return true;
  }
  return false;
}

/**
 * Guard 5 data: every `import()` target reachable from the initial closure. A chunk counts as registered only when
 * its OWN static closure contains `registerEditor.ts`; registration is never inherited from the importing chunk
 * (a shared chunk can also be opened from a route that never registered). The walk explores the children of
 * unregistered chunks only: a registering chunk's children load after it, so its own registration covers them
 * only when they are reached through it, and a diamond through another route is found from that route.
 */
export function lazyTargets(input: GuardInput): LazyTarget[] {
  const rows = new Map<string, LazyTarget>();
  const queue: string[] = [];
  const dynamicFrom = (files: Iterable<string>): void => {
    for (const file of files) {
      for (const specifier of dynamicImportSpecifiers(input.host.read(file))) {
        const target = resolveImport(input.host, file, specifier);
        if (target !== null) queue.push(target);
      }
    }
  };
  dynamicFrom(input.closure);
  for (const file of queue) {
    if (rows.has(file)) continue;
    const closure = staticClosure(input.host, [file]);
    const registers = closure.has(REGISTER_FILE);
    rows.set(file, {
      target: file,
      usesEditorCatalogue: [...closure].some((f) => usesEditorLiteral(input, f)),
      registers,
    });
    if (!registers) dynamicFrom(closure);
  }
  return [...rows.values()];
}

export function checkLazyTargets(input: GuardInput): string[] {
  return lazyTargets(input)
    .filter((row) => row.usesEditorCatalogue && !row.registers)
    .map(
      (row) =>
        `${row.target}: lazy chunk uses editor-only strings or icons but its closure never imports src/ui/strings/registerEditor.ts; add that import to the chunk's entry file.`,
    );
}

/** Guard 2: unique keys across catalogues, and every `t('…')` literal resolves in core or editor. */
export function checkCatalogueKeys(input: GuardInput): string[] {
  const errors: string[] = [];
  const core = new Set(input.coreKeys);
  const editor = new Set(input.editorKeys);
  for (const key of editor) {
    if (core.has(key)) errors.push(`string key "${key}" is in both en.ts and editor.ts.`);
  }
  for (const key of input.editorIcons) {
    if (input.coreIcons.includes(key))
      errors.push(`icon "${key}" is in both CORE_ICON_MAP and EDITOR_ICON_MAP.`);
  }
  const known = new Set([...core, ...editor]);
  const callRe = /\bt\(\s*['"]([a-zA-Z0-9]+\.[^'"]+)['"]/g;
  const pluralRe = /\btPlural\(\s*[^,]+,\s*\{([^}]*)\}/g;
  const formRe = /\b(?:zero|one|other)\s*:\s*['"]([^'"]+)['"]/g;
  for (const file of input.allSourceFiles) {
    const code = stripComments(input.host.read(file));
    for (const m of code.matchAll(callRe)) {
      const key = m[1];
      if (key !== undefined && !known.has(key)) {
        errors.push(`${file}: t("${key}") is in neither en.ts nor editor.ts.`);
      }
    }
    // Limit: only inline forms objects are read; a named constant passed to tPlural (none exists today) is not.
    for (const m of code.matchAll(pluralRe)) {
      for (const f of (m[1] ?? '').matchAll(formRe)) {
        const key = f[1];
        if (key !== undefined && !known.has(key)) {
          errors.push(`${file}: tPlural form "${key}" is in neither en.ts nor editor.ts.`);
        }
      }
    }
  }
  return errors;
}

function repoHost(): SourceHost {
  return {
    read: (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'),
    exists: (file) => {
      const abs = path.join(REPO_ROOT, file);
      return fs.existsSync(abs) && fs.statSync(abs).isFile();
    },
  };
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...listSourceFiles(rel));
    else if (SOURCE_EXT_RE.test(entry.name) && !TEST_FILE_RE.test(entry.name)) out.push(rel);
  }
  return out;
}

function iconMapKeys(source: string, mapName: string): string[] {
  const start = source.indexOf(`const ${mapName} = {`);
  if (start < 0) throw new Error(`${mapName} not found`);
  const end = source.indexOf('\n}', start);
  return catalogueKeys(
    source
      .slice(start, end + 2)
      .split('\n')
      .slice(1)
      .join('\n'),
  );
}

function liveInput(): GuardInput {
  const host = repoHost();
  return {
    host,
    closure: staticClosure(host, INITIAL_ROOTS),
    coreKeys: catalogueKeys(host.read(CORE_STRINGS_FILE)).filter((k) => k.includes('.')),
    editorKeys: catalogueKeys(host.read(EDITOR_STRINGS_FILE)).filter((k) => k.includes('.')),
    coreIcons: iconMapKeys(host.read(ICON_FILE), 'CORE_ICON_MAP'),
    editorIcons: iconMapKeys(host.read(EDITOR_ICONS_FILE), 'EDITOR_ICON_MAP'),
    allSourceFiles: listSourceFiles('src'),
  };
}

describe('catalogue guards on the repository', () => {
  const input = liveInput();

  it('finds a plausible initial closure and catalogues (the scanner is not silently empty)', () => {
    expect(input.closure.has('src/app/library/index.tsx')).toBe(true);
    expect(input.closure.has('src/ui/icons/Icon.tsx')).toBe(true);
    expect(input.closure.has('src/app/editor/index.tsx')).toBe(false);
    expect(input.coreKeys.length).toBeGreaterThan(300);
    expect(input.editorKeys.length).toBeGreaterThan(100);
    expect(input.coreIcons.length).toBeGreaterThan(40);
    expect(input.editorIcons.length).toBeGreaterThan(40);
  });

  it('library code uses no editor-only string key or icon and never imports the editor catalogues', () => {
    expect(checkLibraryClosure(input)).toEqual([]);
  });

  it('keys are unique across catalogues and every t() literal resolves', () => {
    expect(checkCatalogueKeys(input)).toEqual([]);
  });

  it('every lazy chunk that uses editor strings or icons registers the editor catalogues', () => {
    const rows = lazyTargets(input);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.target === 'src/app/gallery/GalleryScreen.tsx')).toBe(true);
    if (process.env.CATALOGUE_GUARD_TABLE !== undefined) {
      for (const row of rows) {
        console.info(
          `LAZY|${row.target}|uses=${String(row.usesEditorCatalogue)}|registers=${String(row.registers)}`,
        );
      }
    }
    expect(checkLazyTargets(input)).toEqual([]);
  });
});

describe('catalogue guard helpers', () => {
  const files = new Map<string, string>([
    [
      'src/main.tsx',
      "import { a } from './a';\nimport type { T } from './types';\nvoid import('./lazy');\n",
    ],
    ['src/a.ts', "export { b } from '@/b';\nexport const a = 'x';\n"],
    ['src/b/index.ts', "import './side';\nexport const b = 'editor.only';\n"],
    ['src/b/side.ts', "export const s = 'cloud';\n"],
    ['src/lazy.ts', "export const l = 'lazy.key';\n"],
    ['src/types.ts', 'export type T = string;\n'],
  ]);
  const host: SourceHost = {
    read: (f) => files.get(f) ?? '',
    exists: (f) => files.has(f),
  };

  it('stripComments keeps URLs and removes comments', () => {
    expect(stripComments("const u = 'http://x'; // note\n/* b */ const v = 1;")).toBe(
      "const u = 'http://x'; \n const v = 1;",
    );
  });

  it('staticImportSpecifiers skips type imports and dynamic import()', () => {
    expect(staticImportSpecifiers(files.get('src/main.tsx') ?? '')).toEqual(['./a']);
    expect(
      staticImportSpecifiers(
        "import {\n  x,\n  type Y,\n} from '@/m';\nexport * from './n';\nexport type { Z } from './o';",
      ),
    ).toEqual(['@/m', './n']);
    expect(staticImportSpecifiers("import './side';")).toEqual(['./side']);
  });

  it('staticClosure follows static imports, barrels and side-effect imports but not import()', () => {
    expect([...staticClosure(host, ['src/main.tsx'])].sort()).toEqual([
      'src/a.ts',
      'src/b/index.ts',
      'src/b/side.ts',
      'src/main.tsx',
    ]);
  });

  it('stringLiterals reads all quote styles', () => {
    expect([...stringLiterals('f("a.b", \'c-d\', `e`)')].sort()).toEqual(['a.b', 'c-d', 'e']);
  });

  it('catalogueKeys reads quoted and bare keys', () => {
    expect(
      catalogueKeys("  'a.b': 'x',\n  \"c.d\": 'y',\n  ruler: Ruler,\n  'rotate-cw': RotateCw,\n"),
    ).toEqual(['a.b', 'c.d', 'ruler', 'rotate-cw']);
  });

  const base: GuardInput = {
    host,
    closure: new Set(['src/main.tsx', 'src/a.ts', 'src/b/index.ts']),
    coreKeys: ['core.one'],
    editorKeys: ['editor.only'],
    coreIcons: ['cloud'],
    editorIcons: ['eraser'],
    allSourceFiles: [],
  };

  it('checkLibraryClosure reports an editor key used by library code', () => {
    const errors = checkLibraryClosure(base);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/b/index.ts');
    expect(errors[0]).toContain('editor.only');
  });

  it('checkLibraryClosure reports an editor icon used by library code and an imported catalogue module', () => {
    const iconHost: SourceHost = {
      read: (f) => (f === 'src/uses.tsx' ? '<Icon name="eraser" />' : ''),
      exists: () => true,
    };
    const errors = checkLibraryClosure({
      ...base,
      host: iconHost,
      closure: new Set(['src/uses.tsx', EDITOR_STRINGS_FILE]),
    });
    expect(errors.some((e) => e.includes('icon "eraser"'))).toBe(true);
    expect(errors.some((e) => e.includes(EDITOR_STRINGS_FILE))).toBe(true);
  });

  it('checkCatalogueKeys reports duplicate keys and unknown t() literals', () => {
    const tHost: SourceHost = {
      read: () => "t('core.one'); t('nope.missing'); tPlural(1, {});",
      exists: () => true,
    };
    const errors = checkCatalogueKeys({
      ...base,
      host: tHost,
      coreKeys: ['core.one', 'dup.key'],
      editorKeys: ['dup.key'],
      coreIcons: ['eraser'],
      allSourceFiles: ['src/x.ts'],
    });
    expect(errors).toEqual([
      'string key "dup.key" is in both en.ts and editor.ts.',
      'icon "eraser" is in both CORE_ICON_MAP and EDITOR_ICON_MAP.',
      'src/x.ts: t("nope.missing") is in neither en.ts nor editor.ts.',
    ]);
  });

  it('dynamicImportSpecifiers reads literal import() calls only', () => {
    expect(
      dynamicImportSpecifiers(
        'void import(\'./lazy\'); const x = import(name); await import("@/b");',
      ),
    ).toEqual(['./lazy', '@/b']);
  });

  const mk = (m: Record<string, string>): GuardInput => ({
    ...base,
    host: { read: (f) => m[f] ?? '', exists: (f) => f in m },
    closure: new Set(['src/main.tsx']),
  });
  const REG = { 'src/ui/strings/registerEditor.ts': 'export {};' };

  it('lazyTargets flags a chunk that uses editor keys without its own registration', () => {
    const input = mk({
      'src/main.tsx': "void import('./lazy'); void import('./ok'); void import('./covered');",
      'src/lazy.ts': "export const k = 'editor.only';",
      'src/ok.ts': "import './reg'; export const k = 'editor.only';",
      'src/reg.ts': "import '@/ui/strings/registerEditor'; export {};",
      ...REG,
      'src/covered.ts': "import './ok'; void import('./nested');",
      'src/nested.ts': "export const k = 'eraser';",
    });
    expect(lazyTargets(input).map((r) => [r.target, r.usesEditorCatalogue, r.registers])).toEqual([
      ['src/lazy.ts', true, false],
      ['src/ok.ts', true, true],
      ['src/covered.ts', true, true],
    ]);
    const errors = checkLazyTargets(input);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/lazy.ts');
  });

  it('P9: a shared chunk reached through the editor and through a non-registering route fails', () => {
    const input = mk({
      'src/main.tsx': "void import('./editor'); void import('./route');",
      'src/editor.ts': "import '@/ui/strings/registerEditor'; void import('./shared');",
      'src/route.ts': "void import('./shared');",
      'src/shared.ts': "export const k = 'editor.only';",
      ...REG,
    });
    const errors = checkLazyTargets(input);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/shared.ts');
  });

  it('a chunk reached only through the editor passes', () => {
    const input = mk({
      'src/main.tsx': "void import('./editor');",
      'src/editor.ts': "import '@/ui/strings/registerEditor'; void import('./shared');",
      'src/shared.ts': "export const k = 'editor.only';",
      ...REG,
    });
    expect(checkLazyTargets(input)).toEqual([]);
  });

  it('P6b: the not-an-icon marker exempts icon names on its line or the next, never string keys', () => {
    const run = (src: string): string[] =>
      checkLibraryClosure({
        ...base,
        host: { read: (f) => (f === 'src/s.ts' ? src : ''), exists: () => true },
        closure: new Set(['src/s.ts']),
      });
    expect(run("const a = 'eraser';")).toHaveLength(1);
    expect(run("const a = 'eraser'; // catalogue-guard: not-an-icon")).toEqual([]);
    expect(run("// catalogue-guard: not-an-icon\nconst a = 'eraser';")).toEqual([]);
    expect(run("// catalogue-guard: not-an-icon\n\nconst a = 'eraser';")).toHaveLength(1);
    expect(
      run("const a = ['eraser', 'editor.only']; // catalogue-guard: not-an-icon"),
    ).toHaveLength(1);
    const msg = run("const a = 'eraser';")[0] ?? '';
    expect(msg).toContain('CORE_ICON_MAP');
    expect(msg).toContain('catalogue-guard: not-an-icon');
  });

  it('P10: type-only clauses are not edges, mixed clauses are, trailing comma import() is read', () => {
    expect(staticImportSpecifiers("import { type A, type B } from './a';")).toEqual([]);
    expect(staticImportSpecifiers("export { type A } from './a';")).toEqual([]);
    expect(staticImportSpecifiers("import { type A, B } from './a';")).toEqual(['./a']);
    expect(staticImportSpecifiers("import D, { type A } from './a';")).toEqual(['./a']);
    expect(staticImportSpecifiers("import * as N from './a';")).toEqual(['./a']);
    expect(staticImportSpecifiers("import {} from './a';")).toEqual(['./a']);
    expect(dynamicImportSpecifiers("void import('./x',);")).toEqual(['./x']);
  });

  it('P5: an unknown tPlural form key fails and a known one passes', () => {
    const run = (src: string): string[] =>
      checkCatalogueKeys({
        ...base,
        host: { read: () => src, exists: () => true },
        allSourceFiles: ['src/x.ts'],
      });
    expect(run("tPlural(n, { one: 'core.one', other: 'core.one' });")).toEqual([]);
    expect(run("tPlural(n, { one: 'core.one', other: 'nope.missing' });")).toEqual([
      'src/x.ts: tPlural form "nope.missing" is in neither en.ts nor editor.ts.',
    ]);
  });

  it('passes a clean input', () => {
    expect(checkLibraryClosure({ ...base, closure: new Set(['src/a.ts']) })).toEqual([]);
    expect(checkCatalogueKeys(base)).toEqual([]);
  });
});

/**
 * P1 slice B entry guard: modules that must stay out of the library's static initial closure. They are loaded with
 * `import()` on first use (startup GC, export) or are lazy sheets. A failure names the import chain that pulled the
 * module back in, so the culprit (often a barrel re-export such as `src/storage/index.ts`) is obvious.
 */
export const MUST_STAY_OUT_OF_ENTRY: readonly string[] = [
  'src/storage/purge.ts',
  'src/storage/blobGc.ts',
  'src/app/services/exportNotebook.ts',
];

/** Breadth-first static closure that remembers, for every file, the file that first imported it. */
export function entryChains(
  host: SourceHost,
  roots: readonly string[],
  forbidden: readonly string[],
  where = 'the library entry',
): string[] {
  const parent = new Map<string, string | null>();
  const queue = [...roots];
  for (const root of roots) parent.set(root, null);
  for (const file of queue) {
    for (const specifier of staticImportSpecifiers(host.read(file))) {
      const resolved = resolveImport(host, file, specifier);
      if (resolved === null || TEST_FILE_RE.test(resolved) || parent.has(resolved)) continue;
      parent.set(resolved, file);
      queue.push(resolved);
    }
  }
  const failures: string[] = [];
  for (const target of forbidden) {
    if (!parent.has(target)) continue;
    const chain: string[] = [];
    for (let at: string | null | undefined = target; at != null; at = parent.get(at))
      chain.unshift(at);
    failures.push(`${target} is in ${where}: ${chain.join(' -> ')}`);
  }
  return failures;
}

describe('entry guard (P1 slice B)', () => {
  it('keeps the lazy modules out of the static initial closure', () => {
    const host = repoHost();
    expect(entryChains(host, INITIAL_ROOTS, MUST_STAY_OUT_OF_ENTRY)).toEqual([]);
  });

  it('names the chain when a barrel value re-export pulls a lazy module back in', () => {
    const files: Record<string, string> = {
      'src/main.tsx': "import { a } from '@/storage';\nexport const m = a;",
      'src/storage/index.ts':
        "export { a } from './x';\nexport { copyNotebookFromScratch } from './purge';",
      'src/storage/x.ts': 'export const a = 1;',
      'src/storage/purge.ts': 'export const copyNotebookFromScratch = 1;',
    };
    const host: SourceHost = {
      read: (f) => files[f] ?? '',
      exists: (f) => f in files,
    };
    expect(entryChains(host, ['src/main.tsx'], ['src/storage/purge.ts'])).toEqual([
      'src/storage/purge.ts is in the library entry: src/main.tsx -> src/storage/index.ts -> src/storage/purge.ts',
    ]);
    files['src/storage/index.ts'] =
      "export { a } from './x';\nexport type { copyNotebookFromScratch } from './purge';";
    expect(entryChains(host, ['src/main.tsx'], ['src/storage/purge.ts'])).toEqual([]);
  });
});

/**
 * C6b kit guard: the dash geometry (`src/ink/dash.ts`) and the arrow geometry (`src/ink/shapes/arrow.ts`) stay out of
 * the static closures of the library entry and of the editor route's chunk. Both load only through `import()`: the
 * kits (`src/ink/dashKit.ts`, `src/ink/shapes/arrowKit.ts`), which the editor starts when it opens and the thumbnail
 * worker awaits. The export chunk, which itself only loads through `import()`, may import them statically. A failure
 * names the import chain that pulled the geometry back in.
 */
export const KIT_GEOMETRY: readonly string[] = ['src/ink/dash.ts', 'src/ink/shapes/arrow.ts'];
/**
 * The editor route's chunk roots: the module the router loads lazily for the editor
 * (`registerScreen('editor', { load: () => import('@/app/editor') })` in `src/app/compose.ts`) and the editor installs
 * that compose loads with it (`import('@/app/editor/installs')`), which start both kits and idle-warm T14l chunks.
 */
export const EDITOR_ROOTS = ['src/app/editor/index.tsx', 'src/app/editor/installs.ts'] as const;
/** Each kit loader and the geometry module it may reach only through `import()`. */
const KIT_LOADERS = [
  ['src/ink/dashKit.ts', 'src/ink/dash.ts'],
  ['src/ink/shapes/arrowKit.ts', 'src/ink/shapes/arrow.ts'],
] as const;

/**
 * T14l editor closure guard: on-demand editor modules that must stay out of `EDITOR_ROOTS`'s
 * static import closure. Each is loaded dynamically on first use (or warmed at idle after the
 * editor's first frame).
 */
export const MUST_STAY_OUT_OF_EDITOR: readonly string[] = [
  'src/features/templates/thumbnails.ts',
  'src/app/editor/hud/DiagnosticsHud.tsx',
  'src/app/editor/hud/touchDetails.ts',
  'src/app/editor/tools/ui/ColorPicker.tsx',
  'src/features/images/ingest.ts',
  'src/features/images/header.ts',
  'src/features/images/strip.ts',
  'src/features/recognition/convert.ts',
  'src/features/search/extension.ts',
  'src/features/search/find.ts',
  'src/features/search/highlights.ts',
  'src/features/search/sources.ts',
  'src/features/search/text.ts',
];

describe('editor closure and kit guard (C6b + T14l)', () => {
  it('keeps the dash and arrow geometry out of the library entry', () => {
    expect(entryChains(repoHost(), INITIAL_ROOTS, KIT_GEOMETRY)).toEqual([]);
  });

  it('keeps the dash and arrow geometry out of the editor route chunk', () => {
    const host = repoHost();
    for (const root of EDITOR_ROOTS) expect(host.exists(root)).toBe(true);
    expect(entryChains(host, EDITOR_ROOTS, KIT_GEOMETRY, 'the editor chunk')).toEqual([]);
  });

  it('keeps on-demand editor modules out of the editor static closure', () => {
    const host = repoHost();
    for (const root of EDITOR_ROOTS) expect(host.exists(root)).toBe(true);
    expect(entryChains(host, EDITOR_ROOTS, MUST_STAY_OUT_OF_EDITOR, 'the editor chunk')).toEqual(
      [],
    );
  });

  it('each kit loader reaches its geometry through import() only', () => {
    const host = repoHost();
    for (const [loader, geometry] of KIT_LOADERS) {
      const source = host.read(loader);
      const resolve = (specifier: string): string | null => resolveImport(host, loader, specifier);
      expect(staticImportSpecifiers(source).map(resolve)).not.toContain(geometry);
      expect(dynamicImportSpecifiers(source).map(resolve)).toContain(geometry);
    }
  });

  it('names the chain when an editor module imports the geometry statically; import() and type imports pass', () => {
    const files: Record<string, string> = {
      'src/app/editor/index.tsx': "export { default } from './EditorScreen';",
      'src/app/editor/EditorScreen.tsx':
        "import { tiles } from '@/engine/render/tiles';\nexport default tiles;",
      'src/engine/render/tiles.ts':
        "import { loadDashKit } from '@/ink/dashKit';\nimport type { DashOptions } from '@/ink/dash';\nexport const tiles = loadDashKit;",
      'src/ink/dashKit.ts': "export const loadDashKit = () => import('./dash');",
      'src/ink/dash.ts': 'export const dashOutline = 1;',
      'src/ink/shapes/arrow.ts': 'export const arrowHeadRanges = 1;',
    };
    const host: SourceHost = {
      read: (f) => files[f] ?? '',
      exists: (f) => f in files,
    };
    const roots = ['src/app/editor/index.tsx'];
    expect(entryChains(host, roots, KIT_GEOMETRY, 'the editor chunk')).toEqual([]);
    files['src/engine/render/tiles.ts'] =
      "import { loadDashKit } from '@/ink/dashKit';\nimport { dashOutline } from '@/ink/dash';\nimport { arrowHeadRanges } from '@/ink/shapes/arrow';\nexport const tiles = [loadDashKit, dashOutline, arrowHeadRanges];";
    expect(entryChains(host, roots, KIT_GEOMETRY, 'the editor chunk')).toEqual([
      'src/ink/dash.ts is in the editor chunk: src/app/editor/index.tsx -> src/app/editor/EditorScreen.tsx -> src/engine/render/tiles.ts -> src/ink/dash.ts',
      'src/ink/shapes/arrow.ts is in the editor chunk: src/app/editor/index.tsx -> src/app/editor/EditorScreen.tsx -> src/engine/render/tiles.ts -> src/ink/shapes/arrow.ts',
    ]);
  });

  it('names the chain when an editor module statically imports a lazy feature', () => {
    const files: Record<string, string> = {
      'src/app/editor/index.tsx': "import { x } from './installs';\nexport const e = x;",
      'src/app/editor/installs.ts':
        "import { ColorPicker } from './tools/ui/ColorPicker';\nexport const x = ColorPicker;",
      'src/app/editor/tools/ui/ColorPicker.tsx': 'export const ColorPicker = 1;',
    };
    const host: SourceHost = {
      read: (f) => files[f] ?? '',
      exists: (f) => f in files,
    };
    expect(
      entryChains(
        host,
        ['src/app/editor/index.tsx'],
        ['src/app/editor/tools/ui/ColorPicker.tsx'],
        'the editor chunk',
      ),
    ).toEqual([
      'src/app/editor/tools/ui/ColorPicker.tsx is in the editor chunk: src/app/editor/index.tsx -> src/app/editor/installs.ts -> src/app/editor/tools/ui/ColorPicker.tsx',
    ]);
    files['src/app/editor/installs.ts'] =
      "import type { ColorPicker } from './tools/ui/ColorPicker';\nexport type X = typeof ColorPicker;";
    expect(
      entryChains(
        host,
        ['src/app/editor/index.tsx'],
        ['src/app/editor/tools/ui/ColorPicker.tsx'],
        'the editor chunk',
      ),
    ).toEqual([]);
  });
});
