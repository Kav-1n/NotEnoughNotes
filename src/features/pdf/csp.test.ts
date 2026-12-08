/**
 * `[PDF-1]` "pdf.js renders under the header CSP" has a unit half (ambiguity 53): the shipped pdf.js main and worker
 * builds never evaluate strings (`eval`, the `Function` constructor), which the header's `script-src` (no
 * `'unsafe-eval'`) would block. A pdf.js upgrade that brings either back fails here before it fails in Safari. When a
 * production build exists, its pdf.js chunks are scanned too.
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

  it('the built pdf.js chunks never evaluate strings (when a build exists)', () => {
    const assets = path.join(ROOT, 'dist/assets');
    if (!fs.existsSync(assets)) return;
    const chunks = fs
      .readdirSync(assets, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /pdf.*\.m?js$/i.test(entry.name))
      .map((entry) => entry.name);
    for (const name of chunks) {
      expect({ name, sites: evalSites(fs.readFileSync(path.join(assets, name), 'utf8')) }).toEqual({
        name,
        sites: [],
      });
    }
  });
});
