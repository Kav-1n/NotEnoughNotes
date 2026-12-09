/**
 * `[PDF-1]` "pdf.js renders under the header CSP" has a unit half (ambiguity 53): the shipped pdf.js main and worker
 * builds never evaluate strings (`eval`, the `Function` constructor), which the header's `script-src` (no
 * `'unsafe-eval'`) would block. A pdf.js upgrade that brings either back fails here before it fails in Safari. When a
 * production build exists, its pdf.js chunks, the export worker chunk and the inline font chunks are scanned too;
 * `npm run check:dist` runs that scan in CI and fails when the build or a chunk is missing.
 *
 * The one allowed site is the `function-bind` polyfill that `@pdf-lib/fontkit` 1.1.1 inlines
 * (`Function.prototype.bind || function bind(…) { … Function('binder', …) … }`): it runs only where `bind` is
 * missing, which no supported engine is, and the E2E header-CSP rows export under the policy with no violation.
 */
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath } from '@/test/nodeFs';

const fs = getNodeFs();
const path = getNodePath();
const ROOT = path.resolve('.');

/** `eval(` and `Function(` / `new Function(` as calls, not as part of a longer name (`new FunctionBasedShading(`). */
const STRING_EVAL = /(?<![\w$.])(?:eval|(?:new\s+)?Function)\s*\(/g;

function evalSites(source: string): string[] {
  return [...source.matchAll(STRING_EVAL)].map((m) =>
    source.slice(Math.max(0, m.index - 40), m.index + 40),
  );
}

function pdfjsBuild(file: string): string {
  return fs.readFileSync(path.join(ROOT, 'node_modules/pdfjs-dist/build', file), 'utf8');
}

/** fontkit's inlined `function-bind` fallback, minified (template literals) or not. */
const BIND_POLYFILL = /Function\s*\(\s*['"`]binder['"`]/;

/** A built `new Worker(new URL('…/export-<hash>.js', …))`, any quotes; group 1 is the chunk's file name. */
const WORKER_URL = /new Worker\(\s*new URL\(\s*['"`](?:[^'"`]*\/)?(export-[\w-]+\.m?js)['"`]/g;

/** String evaluation other than the guarded bind polyfill. */
function unguardedSites(source: string): string[] {
  const sites = evalSites(source);
  const polyfill = sites.filter((site) => BIND_POLYFILL.test(site));
  // The fallback is dead only behind the native check; without it every site counts.
  const guarded = polyfill.length <= 1 && /Function\.prototype\.bind\s*\|\|/.test(source);
  return guarded ? sites.filter((site) => !BIND_POLYFILL.test(site)) : sites;
}

describe('pdf.js under a CSP without unsafe-eval', () => {
  it('the pattern finds string evaluation and nothing else', () => {
    expect(evalSites('a=eval("1");b=new Function("x","return x");c=Function("")')).toHaveLength(3);
    expect(evalSites('new FunctionBasedShading(a);o.eval(x);myFunction(1);$Function(2)')).toEqual(
      [],
    );
  });

  it('the main-thread build never evaluates strings', () => {
    const source = pdfjsBuild('pdf.mjs');
    expect(source.length).toBeGreaterThan(100_000);
    expect(evalSites(source)).toEqual([]);
  });

  it('the worker build never evaluates strings', () => {
    const source = pdfjsBuild('pdf.worker.min.mjs');
    expect(source.length).toBeGreaterThan(100_000);
    expect(evalSites(source)).toEqual([]);
  });

  it('fontkit evaluates strings only in the bind polyfill behind the native check', () => {
    const source = fs.readFileSync(
      path.join(ROOT, 'node_modules/@pdf-lib/fontkit/dist/fontkit.es.js'),
      'utf8',
    );
    expect(source.length).toBeGreaterThan(100_000);
    expect(source).toMatch(/Function\.prototype\.bind \|\| implementation/);
    expect(evalSites(source).filter((site) => BIND_POLYFILL.test(site))).toHaveLength(1);
    expect(unguardedSites(source)).toEqual([]);
  });

  it('the allow-list covers only the guarded polyfill', () => {
    const fallback = "Function('binder', 'return function () {}')";
    expect(
      unguardedSites(`var b = Function.prototype.bind || function () { ${fallback} };`),
    ).toEqual([]);
    expect(unguardedSites(`var b = function () { ${fallback} };`)).toHaveLength(1);
    expect(
      unguardedSites(`var b = Function.prototype.bind || function () { ${fallback}; eval(x) };`),
    ).toHaveLength(1);
  });

  // Skipped without a production build: `npm run check:dist` (scripts/check-dist.ts, `auditStringEval`) runs the same
  // scan on dist/ in CI and fails loudly when dist/ or an expected chunk is missing.
  const assets = path.join(ROOT, 'dist/assets');
  it.skipIf(!fs.existsSync(assets))(
    'the built pdf.js, export worker and font chunks never evaluate strings (without dist/: npm run check:dist)',
    () => {
      const names = fs
        .readdirSync(assets, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.m?js$/i.test(entry.name))
        .map((entry) => entry.name);
      const read = (name: string): string => fs.readFileSync(path.join(assets, name), 'utf8');
      const pdfjs = names.filter((name) => /pdf/i.test(name));
      // The export worker is the `export-*` chunk that compose starts with `new Worker(new URL(…))`. A name match
      // alone is not enough: `src/features/export/index.ts` (the lazy .nen backup loaders, a shared chunk since
      // B11v's version history imports it) builds to an `export-*` chunk too.
      const workerUrls = new Set(
        names.flatMap((name) => [...read(name).matchAll(WORKER_URL)].map((match) => match[1])),
      );
      const exportWorker = names.filter((name) => workerUrls.has(name));
      const fonts = names.filter((name) =>
        /^(?:inter|jetbrains-mono|newsreader|patrick-hand)-latin-\d{3}-(?:normal|italic)-[\w-]+\.js$/.test(
          name,
        ),
      );
      expect(exportWorker).toHaveLength(1);
      expect(fonts).toHaveLength(13);
      for (const name of [...pdfjs, ...exportWorker, ...fonts]) {
        expect({ name, sites: unguardedSites(read(name)) }).toEqual({ name, sites: [] });
      }
    },
  );
});
