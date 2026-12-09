/**
 * B7 item 1 (ARCH §5 step 4, B4-fix ruling 7, ambiguity 71): the library entry carries only the `boot.ts` entries and
 * their late-bound runtimes. Their static import graph reaches no package, no other B7 module, no feature `index.ts`
 * and no editor code: the rest of B7 (the lazy boot halves, the hosts, pdf.js, pdf-lib, fontkit) loads by literal
 * `import()`. Compose's region B7 imports nothing but the boots, registers each host's fill on first use and, under R8,
 * passes B11w's late `requestBlob` and `writeExport` and lazily registers the PDF backups; only `src/app/**` imports
 * the boots.
 */
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath } from '@/test/nodeFs';

const fs = getNodeFs();
const path = getNodePath();
const ROOT = path.resolve('.');

const HEAVY_PACKAGES = /^(?:pdfjs-dist|@cantoo\/pdf-lib|@pdf-lib\/fontkit)(?:\/|$)/;

/** The B7 modules the boots may reach statically: the two boots and their late-bound runtimes. */
const BOOT_SIDE = new Set([
  'src/features/pdf/boot.ts',
  'src/features/pdf/runtime.ts',
  'src/features/export/boot.ts',
  'src/features/export/runtime.ts',
]);

/** Each boot's lazy half, loaded by literal `import()` on first use (ambiguity 71). */
const LAZY_HALVES = [
  { boot: 'src/features/pdf/boot.ts', half: 'src/features/pdf/lateBoot.ts', spec: './lateBoot' },
  { boot: 'src/features/export/boot.ts', half: 'src/features/export/host.ts', spec: './host' },
] as const;

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Static runtime import specifiers (`import type` and `export type` are erased; `import()` is not static). */
function staticImports(source: string): string[] {
  const code = stripComments(source);
  const out: string[] = [];
  const statement =
    /(?:^|;|\n)\s*(import|export)\s+(type\s+)?([^;'"`]*?)\s*(?:from\s+)?['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = statement.exec(code)) !== null) {
    const [, keyword, typeOnly, clause = '', spec] = m;
    if (typeOnly !== undefined || spec === undefined) continue;
    // `export const x = …` and friends have no module specifier; only `export {…} from` / `export * from` re-export.
    if (keyword === 'export' && !/^(?:\{[\s\S]*\}|\*(?:\s+as\s+\w+)?)$/.test(clause.trim()))
      continue;
    out.push(spec);
  }
  return out;
}

const EXTENSIONS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

/** A repo-relative source file for a relative or `@/` specifier; `null` for a package or a non-code asset. */
function resolveSpecifier(from: string, spec: string): string | null {
  const bare = spec.replace(/\?.*$/, '');
  let base: string;
  if (bare.startsWith('@/')) base = path.join('src', bare.slice(2));
  else if (bare.startsWith('.')) base = path.join(path.join(from, '..'), bare);
  else return null;
  if (/\.(?:css|svg|png|woff2?|json)$/.test(bare)) return null;
  for (const ext of EXTENSIONS) {
    const candidate = `${base}${ext}`;
    if (/\.(?:ts|tsx)$/.test(candidate) && fs.existsSync(path.join(ROOT, candidate))) {
      return candidate.split('\\').join('/');
    }
  }
  throw new Error(`cannot resolve ${spec} from ${from}`);
}

interface Graph {
  readonly files: ReadonlySet<string>;
  readonly packages: ReadonlyMap<string, string>;
}

function staticGraph(entries: readonly string[]): Graph {
  const files = new Set<string>();
  const packages = new Map<string, string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.shift();
    if (file === undefined || files.has(file)) continue;
    files.add(file);
    for (const spec of staticImports(read(file))) {
      const target = resolveSpecifier(file, spec);
      if (target === null) {
        if (!spec.startsWith('.') && !spec.startsWith('@/')) packages.set(spec, file);
        continue;
      }
      queue.push(target);
    }
  }
  return { files, packages };
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel, out);
    else if (
      entry.isFile() &&
      /\.tsx?$/.test(entry.name) &&
      !/\.(?:test|bench)\.tsx?$/.test(entry.name)
    ) {
      out.push(rel);
    }
  }
  return out;
}

describe('the scan itself', () => {
  it('reads static imports and skips type-only ones, comments and dynamic imports', () => {
    const source = [
      "import { a } from './a';",
      "import type { B } from './b';",
      "import './side';",
      "export { c } from './c';",
      "export type { D } from './d';",
      "export * from './e';",
      "export const f = 'not-a-module';",
      "// import { g } from './g';",
      "/* import { h } from './h'; */",
      "const lazy = () => import('./lazy');",
      'import {\n  m,\n  n,\n} from "@/multi";',
    ].join('\n');
    expect(staticImports(source)).toEqual(['./a', './side', './c', './e', '@/multi']);
  });
});

describe('B7 boot entries', () => {
  const graph = staticGraph(['src/features/pdf/boot.ts', 'src/features/export/boot.ts']);

  it('follow relative and @/ imports through the app (the scan is not vacuous)', () => {
    const host = staticGraph(['src/features/pdf/ui/PdfHostUi.tsx']);
    expect(host.packages.has('react')).toBe(true);
    expect([...host.files].some((file) => file.startsWith('src/ui/strings/'))).toBe(true);
  });

  it('reach exactly the boots and their runtimes, and no package', () => {
    expect([...graph.files].sort()).toEqual([...BOOT_SIDE].sort());
    expect([...graph.packages.keys()]).toEqual([]);
  });

  it('never statically reach pdf.js, pdf-lib or fontkit', () => {
    const heavy = [...graph.packages].filter(([spec]) => HEAVY_PACKAGES.test(spec));
    expect(heavy).toEqual([]);
  });

  it('load lazy halves that never statically reach pdf.js, pdf-lib or fontkit either', () => {
    for (const { boot, spec } of LAZY_HALVES) expect(read(boot)).toContain(`import('${spec}')`);
    const late = staticGraph(LAZY_HALVES.map(({ half }) => half));
    const heavy = [...late.packages].filter(([spec]) => HEAVY_PACKAGES.test(spec));
    expect(heavy).toEqual([]);
  });

  it('never statically reach a feature index, the engine or editor code', () => {
    const forbidden = [...graph.files].filter(
      (file) =>
        /^src\/features\/[^/]+\/index\.tsx?$/.test(file) ||
        file.startsWith('src/engine/') ||
        file.startsWith('src/ink/') ||
        file.startsWith('src/app/editor/'),
    );
    expect(forbidden).toEqual([]);
  });

  it('reach no B7 module beyond the boot side', () => {
    const b7 = [...graph.files].filter((file) =>
      /^src\/(?:features\/(?:pdf|export)|workers\/export|app\/editor\/pdf)/.test(file),
    );
    expect(b7.filter((file) => !BOOT_SIDE.has(file))).toEqual([]);
    expect(b7).toContain('src/features/pdf/boot.ts');
    expect(b7).toContain('src/features/export/boot.ts');
  });

  it('are imported only by src/app/**', () => {
    const importers: string[] = [];
    for (const file of walk('src')) {
      if (file.startsWith('src/app/')) continue;
      for (const spec of staticImports(read(file))) {
        const target = resolveSpecifier(file, spec);
        if (target === 'src/features/pdf/boot.ts' || target === 'src/features/export/boot.ts') {
          importers.push(file);
        }
      }
    }
    expect(importers).toEqual([]);
  });
});

describe('compose region B7', () => {
  const source = read('src/app/compose.ts');
  const start = source.indexOf('// region B7');
  const end = source.indexOf('// endregion B7');
  const region = source.slice(start, end);

  it('exists', () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });

  it('statically imports only the two boots and the app’s own registries', () => {
    const b7Imports = [...source.matchAll(/from\s+'([^']+)';\s*\/\/ B7\b/g)].map((m) => m[1]);
    // `registerSlotFill` and `createLateRequestBlob` come from the shared `./slots` and `// B8` lines (train 8).
    expect(b7Imports.sort()).toEqual(
      ['./library/extensions', '@/features/export/boot', '@/features/pdf/boot'].sort(),
    );
    expect(source).toMatch(/import \{ registerSlotFill, resetSlots \} from '\.\/slots';/);
    expect(source).toMatch(
      /import \{ createLateRequestBlob \} from '@\/app\/sync\/lateRequestBlob';/,
    );
    expect(region).not.toMatch(/\bfrom\s+['"]/);
  });

  it('loads editor installs, the Trash’s permanent delete and B11w’s exporter registry by literal import() and starts workers from their own entries', () => {
    const dynamic = [...region.matchAll(/import\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
    expect(dynamic).toEqual(['@/app/editor/installs', '@/app/library/trash', './sync/extensions']);
    // Fix round 1 (review #1): not destructured, so Vite adds no tree-shaking wrapper to the library entry.
    expect(region).toMatch(
      /import\('@\/app\/library\/trash'\)\.then\(\(trash\) => trash\.deleteFromTrash\(services, item\)\)/,
    );
    const workers = [...region.matchAll(/new URL\(\s*'([^']+)'/g)].map((m) => m[1]);
    expect(workers.sort()).toEqual(['../workers/export.ts', 'pdfjs-dist/build/pdf.worker.min.mjs']);
  });

  it('passes one late requestBlob to both boots and B11w’s Drive writer to the export boot only while its write gate is open (R8, B7-int issue 1)', () => {
    expect(region.match(/createLateRequestBlob\(/g)).toHaveLength(1);
    expect(region).toContain('const requestBlob = createLateRequestBlob(() => services.sync);');
    expect(region.match(/^\s*requestBlob,$/gm)).toHaveLength(2);
    expect(region.match(/\bwriteExport: \(\) => \{/g)).toHaveLength(1);
    expect(region).toContain('const { account, state } = sync.engine.status();');
    expect(region).toMatch(
      /return account !== null && state !== 'reconnect' && state !== 'error'\s*\?\s*sync\.writeExport\.bind\(sync\)\s*:\s*null;/,
    );
  });

  it('registers the PDF backups with B11w’s exporter registry once, unregistering on dispose (R8)', () => {
    expect(region.match(/registerPdfBackupExporter\(/g)).toHaveLength(1);
    // Not destructured, so Vite adds no tree-shaking wrapper to the library entry.
    expect(region).toMatch(/import\('\.\/sync\/extensions'\)\s*\.then\(\(extensions\) => \{/);
    expect(region).toMatch(
      /if \(!exporterDisposed\) offExporter = extensions\.registerPdfBackupExporter\(exportPdfBackups\);/,
    );
    expect(region).toMatch(
      /cleanups\.push\(\(\) => \{\s*exporterDisposed = true;\s*offExporter\?\.\(\);\s*\}\);/,
    );
    expect(region).toContain('.catch(() => undefined);');
  });

  it('registers each host as an app.overlay fill only through its boot’s registerHost, with a cleanup', () => {
    expect(region.match(/registerSlotFill\(/g)).toHaveLength(2);
    const fills = [
      ...region.matchAll(
        /registerHost: \(Component\) => \{\s*cleanups\.push\(registerSlotFill\('app\.overlay', \{ id: '([^']+)', Component \}\)\);\s*\}/g,
      ),
    ].map((m) => m[1]);
    expect(fills).toEqual(['b7.pdfHost', 'b7.exportHost']);
  });
});
