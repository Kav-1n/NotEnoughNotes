import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CSP_POLICY, formatHeadersFile, HTTP_SECURITY_HEADERS } from './csp.ts';
import {
  auditDistDirectory,
  auditStringEval, // B7
  EXPORT_FONT_CHUNKS, // B7
  extractCspMetaContents,
  findInlineScriptProblems, // S1
  findOwnerInputMarker, // H2
  OWNER_INPUT_MARKER, // H2
  scanTextForForbiddenTokens,
  stringEvalSites, // B7
  unguardedStringEval, // B7
  validateHeadersFile,
} from './check-dist.ts';
import { SP1_DIST_MARKER } from '../src/app/sync/sp1/marker.ts'; // B11w

const tempDirs: string[] = [];

// region B7
const B7_FONT_CHUNKS = [
  ...['inter', 'jetbrains-mono', 'newsreader'].flatMap((family) =>
    ['400-normal', '400-italic', '700-normal', '700-italic'].map(
      (cut) => `${family}-latin-${cut}-abc.js`,
    ),
  ),
  'patrick-hand-latin-400-normal-abc.js',
];
const B7_PDFJS_MAIN = 'pdf-abc.js';
const B7_PDFJS_WORKER = 'pdf.worker.min-abc.js';
const B7_EXPORT_WORKER = 'export-abc.js';
/** The chunk that starts the export worker, as Vite builds `new Worker(new URL('./worker.ts', import.meta.url))`. */
const B7_WORKER_HOST = 'app-abc.js';
const b7StartWorker = (name: string): string =>
  `const w=new Worker(new URL(\`/assets/${name}\`,\`\`+import.meta.url),{type:\`module\`});`;

/**
 * The chunks the B7 string-eval audit expects: pdf.js main and worker, the export worker (and the chunk that starts
 * it) and 13 font chunks.
 */
function writeB7Chunks(dir: string): void {
  const assets = path.join(dir, 'assets');
  const write = (name: string, text: string): void => {
    fs.writeFileSync(path.join(assets, name), text, 'utf-8');
  };
  write(B7_PDFJS_MAIN, 'throw new Error(\'No "GlobalWorkerOptions.workerSrc" specified.\');');
  write(B7_PDFJS_WORKER, 'self.onmessage = () => {};');
  write(B7_WORKER_HOST, b7StartWorker(B7_EXPORT_WORKER));
  write(
    B7_EXPORT_WORKER,
    "var bind = Function.prototype.bind || function () { return Function('binder', 'return 1'); };",
  );
  for (const name of B7_FONT_CHUNKS) write(name, 'export default "AAAA";');
}
// endregion B7

function createCompliantFixtureDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nen-dist-test-'));
  tempDirs.push(dir);

  fs.mkdirSync(path.join(dir, '.vite'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'cmaps'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'standard_fonts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'wasm'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pdfjs', 'iccs'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html lang="en"><head><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}"><title>NotEnoughNotes</title></head><body><div id="root"></div></body></html>`,
    'utf-8',
  );
  fs.writeFileSync(
    path.join(dir, 'manifest.webmanifest'),
    JSON.stringify({
      name: 'NotEnoughNotes',
      short_name: 'NotEnoughNotes',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#F8F7FC',
      background_color: '#F8F7FC',
      icons: [
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        {
          src: 'icons/icon-512-maskable.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    }),
    'utf-8',
  );
  fs.writeFileSync(path.join(dir, '.vite', 'manifest.json'), '{}', 'utf-8');
  fs.writeFileSync(path.join(dir, '_headers'), formatHeadersFile(), 'utf-8');
  fs.writeFileSync(
    path.join(dir, 'sw.js'),
    'self.__WB_MANIFEST = [{"url":"index.html","revision":"1"}];',
    'utf-8',
  );
  fs.writeFileSync(path.join(dir, 'assets', 'index-abc.js'), 'console.log("ok");', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-192.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-512.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'icons', 'icon-512-maskable.png'), 'png', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'cmaps', '78-H.bcmap'), 'cmap', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'standard_fonts', 'FoxitSans.pfb'), 'font', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'wasm', 'openjpeg.wasm'), 'wasm', 'utf-8');
  fs.writeFileSync(path.join(dir, 'pdfjs', 'iccs', 'CGATS001Compat-v2-micro.icc'), 'icc', 'utf-8');
  writeB7Chunks(dir); // B7
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/check-dist.ts', () => {
  it('validates the generated _headers file', () => {
    expect(validateHeadersFile(formatHeadersFile(), ['index.html'])).toEqual([]);
    expect(validateHeadersFile(null, [])).toHaveLength(1);
    expect(validateHeadersFile('/*\n  X: y\n', [])).not.toEqual([]);
    expect(validateHeadersFile(formatHeadersFile(), ['_headers'])).toHaveLength(1);
  });

  it('fails an audit when dist/_headers is missing', () => {
    const dir = createCompliantFixtureDist();
    fs.rmSync(path.join(dir, '_headers'));
    expect(auditDistDirectory(dir).errors.join('\n')).toContain('_headers');
  });

  it('extracts CSP meta content regardless of attribute order', () => {
    const htmlA = `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">`;
    const htmlB = `<meta content="${CSP_POLICY}" http-equiv='Content-Security-Policy' />`;
    expect(extractCspMetaContents(htmlA)).toEqual([CSP_POLICY]);
    expect(extractCspMetaContents(htmlB)).toEqual([CSP_POLICY]);
  });

  it('detects forbidden hooks and >=16-char client_secret literals while ignoring benign parameter names', () => {
    expect(scanTextForForbiddenTokens('a.js', 'window.__nen = {}')).toHaveLength(1);
    expect(scanTextForForbiddenTokens('a.js', 'const k = "GOCSPX-secret"')).toHaveLength(1);
    expect(
      scanTextForForbiddenTokens('a.js', 'const client_secret = "0123456789abcdef";'),
    ).toHaveLength(1);
    expect(
      scanTextForForbiddenTokens('a.js', '{"client_secret":"0123456789abcdef0123"}'),
    ).toHaveLength(1);
    // Benign PKCE references or short strings do not false-positive
    expect(scanTextForForbiddenTokens('a.js', '// PKCE uses no client_secret')).toEqual([]);
    expect(scanTextForForbiddenTokens('a.js', 'params.delete("client_secret")')).toEqual([]);
    expect(scanTextForForbiddenTokens('a.js', 'const client_secret = "short";')).toEqual([]);
  });

  // B11w: the SP1a check page exists only in builds made with VITE_NEN_SP1=1
  it('flags any asset that holds the SP1a check page marker', () => {
    // B11w
    const chunk = `const id = "${SP1_DIST_MARKER}";`; // B11w
    expect(scanTextForForbiddenTokens('assets/sp1.js', chunk)).toEqual([
      'assets/sp1.js: contains the SP1a check page; build without VITE_NEN_SP1.',
    ]); // B11w
    expect(scanTextForForbiddenTokens('assets/main.js', 'const sp1 = false;')).toEqual([]); // B11w
  }); // B11w

  it('passes on a clean compliant dist directory', () => {
    const dir = createCompliantFixtureDist();
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('fails if harness.html, quickjs-eval.wasm, __nen, secrets, sourcesContent, or precached .vite/manifest.json appear', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'harness.html'), '<html></html>', 'utf-8');
    fs.writeFileSync(path.join(dir, 'pdfjs', 'wasm', 'quickjs-eval.wasm'), 'bad', 'utf-8');
    fs.writeFileSync(path.join(dir, 'assets', 'leak.js'), 'window.__nen = 1; GOCSPX-123', 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'assets', 'index-abc.js.map'),
      JSON.stringify({ version: 3, sourcesContent: ['secret code'] }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'sw.js'),
      'self.__WB_MANIFEST = [{"url":".vite/manifest.json","revision":"1"}];',
      'utf-8',
    );

    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('harness.html'))).toBe(true);
    expect(res.errors.some((e) => e.includes('quickjs-eval.wasm'))).toBe(true);
    expect(res.errors.some((e) => e.includes('__nen'))).toBe(true);
    expect(res.errors.some((e) => e.includes('GOCSPX-'))).toBe(true);
    expect(res.errors.some((e) => e.includes('sourcesContent'))).toBe(true);
    expect(res.errors.some((e) => e.includes('.vite/manifest.json'))).toBe(true);
  });

  it('fails on garbage manifest, missing required icons, or missing icon files on disk', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'manifest.webmanifest'), '{"name":"x"}', 'utf-8');
    const garbageRes = auditDistDirectory(dir);
    expect(garbageRes.ok).toBe(false);
    expect(garbageRes.errors.some((e) => e.includes('short_name'))).toBe(true);
    expect(garbageRes.errors.some((e) => e.includes('standalone'))).toBe(true);
    expect(garbageRes.errors.some((e) => e.includes('icons'))).toBe(true);

    const dirMissingIcon = createCompliantFixtureDist();
    fs.rmSync(path.join(dirMissingIcon, 'icons', 'icon-512-maskable.png'));
    const missingIconRes = auditDistDirectory(dirMissingIcon);
    expect(missingIconRes.ok).toBe(false);
    expect(missingIconRes.errors.some((e) => e.includes('icon-512-maskable.png'))).toBe(true);
  });

  it('fails if CSP meta tag or no-referrer meta tag is missing or altered', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body></body></html>',
      'utf-8',
    );
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('CSP <meta> content does not match'))).toBe(true);
    expect(res.errors.some((e) => e.includes('no-referrer'))).toBe(true);
  });

  // region B7
  it('finds string evaluation as calls only, and allows only fontkit’s guarded bind polyfill (B7)', () => {
    expect(
      stringEvalSites('a=eval("1");b=new Function("x","return x");c=Function("")'),
    ).toHaveLength(3);
    expect(
      stringEvalSites('new FunctionBasedShading(a);o.eval(x);myFunction(1);$Function(2)'),
    ).toEqual([]);
    const fallback = "Function('binder', 'return function () {}')";
    expect(
      unguardedStringEval(`var b = Function.prototype.bind || function () { ${fallback} };`),
    ).toEqual([]);
    expect(unguardedStringEval(`var b = function () { ${fallback} };`)).toHaveLength(1);
    expect(
      unguardedStringEval(
        `var b = Function.prototype.bind || function () { ${fallback}; eval(x) };`,
      ),
    ).toHaveLength(1);
  });

  it.each([
    B7_PDFJS_MAIN,
    B7_PDFJS_WORKER,
    B7_EXPORT_WORKER,
    'pdf-feature-abc.js',
    B7_FONT_CHUNKS[0] ?? '',
  ])('fails when %s evaluates a string (B7)', (name) => {
    const dir = createCompliantFixtureDist();
    fs.appendFileSync(path.join(dir, 'assets', name), ';new Function("return this")();', 'utf-8');
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors).toEqual([
      expect.stringContaining(`assets/${name}: evaluates a string (eval or Function)`),
    ]);
  });

  it('fails loudly when an expected chunk is missing or renamed, so nothing passes unscanned (B7)', () => {
    const missing = (remove: readonly string[]): readonly string[] => {
      const dir = createCompliantFixtureDist();
      for (const name of remove) fs.rmSync(path.join(dir, 'assets', name));
      return auditDistDirectory(dir).errors;
    };
    expect(missing([B7_PDFJS_WORKER])).toEqual([
      expect.stringContaining('Missing the pdf.js worker chunk'),
    ]);
    expect(missing([B7_PDFJS_MAIN])).toEqual([
      expect.stringContaining('Missing the pdf.js main build'),
    ]);
    expect(missing([B7_EXPORT_WORKER])).toEqual([
      expect.stringContaining('Expected 1 export worker chunk'),
    ]);
    expect(missing([B7_FONT_CHUNKS[12] ?? ''])).toEqual([
      expect.stringContaining(`Expected ${String(EXPORT_FONT_CHUNKS)} inline font chunks`),
    ]);
    expect(auditStringEval(['assets/index-abc.js'], () => '')).toHaveLength(4);
  });

  it('finds the export worker by the `new Worker(new URL(…))` that starts it, not by its name alone (B7)', () => {
    const assets = (dir: string): string => path.join(dir, 'assets');
    // Train 9's src/features/export/index.ts (the .nen backup loaders) builds to a second `export-*` chunk.
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(assets(dir), 'export-def.js'), 'export const a = 1;', 'utf-8');
    expect(auditDistDirectory(dir).errors).toEqual([]);
    // Nothing starts a worker from an `export-*` chunk: the worker would pass unscanned.
    fs.rmSync(path.join(assets(dir), B7_WORKER_HOST));
    expect(auditDistDirectory(dir).errors).toEqual([
      expect.stringContaining('Expected 1 export worker chunk'),
    ]);
    // Two export workers: the audit cannot tell which one the PDF export uses.
    fs.writeFileSync(
      path.join(assets(dir), B7_WORKER_HOST),
      b7StartWorker(B7_EXPORT_WORKER) + b7StartWorker('export-def.js'),
      'utf-8',
    );
    expect(auditDistDirectory(dir).errors).toEqual([
      expect.stringContaining('Expected 1 export worker chunk in dist/ (an "assets/export-*.js"'),
    ]);
    expect(auditDistDirectory(dir).errors[0]).toContain('found 2 (B7)');
  });

  it('fails when dist/ does not exist, with the command to build it (B7: no silent skip)', () => {
    const res = auditDistDirectory(path.join(os.tmpdir(), 'nen-dist-test-missing-dir'));
    expect(res.ok).toBe(false);
    expect(res.errors).toEqual([expect.stringContaining('Run `npm run build` first')]);
  });
  // endregion B7

  // region S1 (PRD §10 Security gate)
  /** The two scripts the built `index.html` loads: the theme hint and the app entry, both same-origin files. */
  const S1_SCRIPTS =
    '<script src="/theme-hint.js"></script>' +
    '<script type="module" crossorigin src="/assets/index-abc.js"></script>';
  const s1Html = (head: string, body = ''): string =>
    `<!doctype html><html lang="en"><head><meta name="referrer" content="no-referrer">` +
    `<meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}">${head}</head>` +
    `<body><div id="root"></div>${body}</body></html>`;

  it('allows only body-less same-origin <script src> files in shipped HTML (S1)', () => {
    expect(findInlineScriptProblems('index.html', s1Html(S1_SCRIPTS))).toEqual([]);
    expect(
      findInlineScriptProblems('index.html', s1Html("<script src='./a.js' defer></script>")),
    ).toEqual([]);
    // Attribute values may mention handlers or schemes; only real attributes count.
    expect(
      findInlineScriptProblems(
        'index.html',
        s1Html('<meta name="description" content="a onload=x javascript: note">'),
      ),
    ).toEqual([]);
    const bad: readonly (readonly [string, string])[] = [
      ['<script>window.x = 1</script>', 'inline <script> (no src)'],
      ['<script type="module"></script>', 'inline <script> (no src)'],
      ['<script src=""></script>', 'inline <script> (no src)'],
      ['<script src="/a.js">alert(1)</script>', 'inline body'],
      ['<script src="https://cdn.example.com/a.js"></script>', 'not a same-origin file'],
      ['<script src="//cdn.example.com/a.js"></script>', 'not a same-origin file'],
      ['<script src="data:text/javascript,alert(1)"></script>', 'not a same-origin file'],
      ['<SCRIPT SRC="blob:x"></SCRIPT>', 'not a same-origin file'],
      ['<img src="x" onerror="alert(1)">', 'inline event handler'],
      ['<body ONLOAD = "go()">', 'inline event handler'],
      ['<svg><a xlink:href="javascript:alert(1)"></a></svg>', 'script URL'],
      ['<a href=" JavaScript:alert(1)">x</a>', 'script URL'],
      ['<form action="vbscript:x"></form>', 'script URL'],
    ];
    for (const [markup, message] of bad) {
      const errors = findInlineScriptProblems('index.html', s1Html('', markup));
      expect(errors, markup).toEqual([expect.stringContaining(message)]);
      expect(errors[0], markup).toContain('(S1, PRD §10)');
    }
  });

  it('reads tags as a browser does: no adjacent-attribute, end-tag or character-reference bypass (S1 fix round 1)', () => {
    const bad: readonly (readonly [string, string])[] = [
      // The S1 review's four probes.
      ['<img src="x"onerror="alert(1)">', 'inline event handler'],
      ['<svg/onload="alert(1)">', 'inline event handler'],
      ['<script>alert(1)</script foo>', 'inline <script> (no src)'],
      ['<a href="&#106;avascript:alert(1)">x</a>', 'script URL'],
      // Handlers after a quote, a slash or an unquoted value, and behind an unclosed quote.
      ["<img src='x'onerror=alert(1)>", 'inline event handler'],
      ['<img/src="x"/onerror=alert(1)>', 'inline event handler'],
      ['<img src="x" onerror=alert(1) title="a>', 'inline event handler'],
      ['<style><x a="</style><img src=x onerror=alert(1)>"></style>', 'inline event handler'],
      // Script elements: a body before an odd end tag, unclosed at the end of the file.
      ['<script src="/a.js">alert(1)</script foo>', 'inline body'],
      ['<script src="/a.js">alert(1)', 'without a </script> end tag'],
      ['<script src="/a.js">', 'without a </script> end tag'],
      ['<script>alert(1)', 'inline <script> (no src)'],
      ['<script src="&#32;"></script>', 'inline <script> (no src)'],
      ['<script src="/\\cdn.example.com/a.js"></script>', 'not a same-origin file'],
      ['<script src="/&#47;cdn.example.com/a.js"></script>', 'not a same-origin file'],
      ['<script src="/\n/cdn.example.com/a.js"></script>', 'not a same-origin file'],
      // Script URLs behind numeric and named references, controls, tabs and newlines, in any attribute.
      ['<a href="&#x6A;avascript:alert(1)">x</a>', 'script URL'],
      ['<a href="&#X6a&#x61;vascript:alert(1)">x</a>', 'script URL'],
      ['<a href="&#0000106avascript:alert(1)">x</a>', 'script URL'],
      ['<a href="java&Tab;script&colon;alert(1)">x</a>', 'script URL'],
      ['<a href="java&NewLine;script&colon;alert(1)">x</a>', 'script URL'],
      ['<a href="&#1;&#9;jav\tascript:alert(1)">x</a>', 'script URL'],
      ['<a title="x"href="javascript:alert(1)">x</a>', 'script URL'],
      ['<svg><set attributeName="href" to="vbscript:x"/></svg>', 'script URL'],
    ];
    for (const [markup, message] of bad) {
      const errors = findInlineScriptProblems('index.html', s1Html('', markup));
      expect(errors, markup).toEqual([expect.stringContaining(message)]);
      expect(errors[0], markup).toContain('(S1, PRD §10)');
    }
    const fine = [
      '<meta name="description" content="Tap to onload=x or javascript:void 0">',
      "<div title='x onclick=y' data-title=x>",
      '<div title=onload=x>',
      '<div data-onload="x" data-onclick=\'y\' aria-label="on" data-on="1">',
      '<img/src=x/onerror=alert(1)>', // one unquoted src value, as a browser reads it
      '<a href="/javascript:x">x</a><a href="https://example.com/?u=javascript:alert(1)">y</a>',
      '<a href="&amp;javascript:x">x</a>',
      '<script src="/a.js"></script >',
      '<script src="/a.js">\n  </script>',
      '<script src="/a.js"></script foo>',
    ];
    for (const markup of fine) {
      expect(findInlineScriptProblems('index.html', s1Html(S1_SCRIPTS, markup)), markup).toEqual(
        [],
      );
    }
  });

  it('passes the real index.html, with the tags Vite adds to the built copy (S1 fix round 1)', () => {
    const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'index.html'), 'utf-8');
    expect(source).toContain('<script src="/theme-hint.js"></script>');
    const built = source.replace(
      '<script type="module" src="/src/main.tsx"></script>',
      '<script type="module" crossorigin src="/assets/index-IGBUsE_o.js"></script>\n' +
        '    <link rel="modulepreload" crossorigin href="/assets/rolldown-runtime-BLXQ4ufn.js">\n' +
        '    <link rel="stylesheet" crossorigin href="/assets/index-DE0iMyHn.css">\n' +
        '  <link rel="manifest" href="/manifest.webmanifest">',
    );
    expect(built).toContain('/assets/index-IGBUsE_o.js');
    expect(findInlineScriptProblems('index.html', source)).toEqual([]);
    expect(findInlineScriptProblems('index.html', built)).toEqual([]);
  });

  it('fails the audit on inline scripts in any shipped HTML file and passes the built shape (S1)', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, 'index.html'), s1Html(S1_SCRIPTS), 'utf-8');
    fs.writeFileSync(path.join(dir, 'theme-hint.js'), 'void 0;', 'utf-8');
    expect(auditDistDirectory(dir).errors).toEqual([]);
    fs.writeFileSync(
      path.join(dir, 'index.html'),
      s1Html(S1_SCRIPTS + '<script>localStorage.x = 1</script>'),
      'utf-8',
    );
    expect(auditDistDirectory(dir).errors).toEqual([
      expect.stringContaining('index.html: inline <script> (no src)'),
    ]);
  });

  it.each([
    ['assets/index-abc.js', 'eval(location.hash.slice(1))'],
    ['assets/search-abc.js', 'const f = new Function("a", "return a");'],
    ['sw.js', 'self.__WB_MANIFEST = [{"url":"index.html","revision":"1"}];Function("x");'],
    ['workbox-abc.js', 'eval("1")'],
    ['theme-hint.js', 'eval("1")'],
    ['assets/worker-abc.mjs', 'new Function("")'],
  ])('fails when the app or worker script %s evaluates a string (S1)', (relPath, code) => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(path.join(dir, relPath), code, 'utf-8');
    const res = auditDistDirectory(dir);
    expect(res.ok).toBe(false);
    expect(res.errors).toEqual([
      expect.stringContaining(
        `${relPath}: evaluates a string (eval or Function), which the CSP blocks (S1`,
      ),
    ]);
  });

  it('allows fontkit’s guarded bind polyfill in any script, as B7 does (S1)', () => {
    const polyfill =
      "var b = Function.prototype.bind || function () { return Function('binder', 'x'); };";
    expect(auditStringEval(['assets/vendor-abc.js'], () => polyfill)).toHaveLength(4); // only B7's missing chunks
    expect(
      auditStringEval(['assets/vendor-abc.js'], () =>
        polyfill.replace('Function.prototype.bind || ', ''),
      ),
    ).toHaveLength(5);
  });

  it('fails on any source map or environment file in dist/ (S1)', () => {
    const dir = createCompliantFixtureDist();
    fs.writeFileSync(
      path.join(dir, 'assets', 'index-abc.js.map'),
      JSON.stringify({ version: 3, sources: ['a.ts'], mappings: 'AAAA' }),
      'utf-8',
    );
    fs.writeFileSync(path.join(dir, '.env'), 'VITE_X=1', 'utf-8');
    fs.writeFileSync(path.join(dir, 'assets', '.env.production.local'), 'VITE_X=1', 'utf-8');
    const errors = auditDistDirectory(dir).errors;
    expect(errors).toHaveLength(3);
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('assets/index-abc.js.map: source map in dist/'),
        expect.stringContaining('.env: environment file must never ship in dist/'),
        expect.stringContaining('assets/.env.production.local: environment file must never ship'),
      ]),
    );
  });

  it('detects Google API keys, OAuth tokens and PEM private keys (S1)', () => {
    // Built by concatenation, so no scanner ever matches this file itself.
    const apiKey = 'AI' + 'za' + 'Sy' + 'A'.repeat(33);
    const accessToken = 'ya' + '29.' + 'a0AfH6SMB'.repeat(4);
    const refreshToken = '1/' + '/0' + 'gAbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    const pem = '-----BEGIN ' + 'RSA PRIVATE' + ' KEY-----\nMIIE\n';
    const pkcs8 = '-----BEGIN ' + 'PRIVATE' + ' KEY-----\nMIIE\n';
    for (const [secret, message] of [
      [apiKey, 'Google API key'],
      [accessToken, 'Google OAuth token'],
      [refreshToken, 'Google OAuth token'],
      [pem, 'PEM private key'],
      [pkcs8, 'PEM private key'],
    ] as const) {
      expect(scanTextForForbiddenTokens('assets/a.js', `const k = "${secret}";`)).toEqual([
        expect.stringContaining(message),
      ]);
    }
    // Benign look-alikes: words, short strings, public keys, the token type name.
    for (const benign of [
      'const AIza = 1; // AIza prefix',
      'const t = "ya29.short";',
      '-----BEGIN ' + 'PUBLIC' + ' KEY-----',
      'headers.set("Authorization", `Bearer ${token}`);',
      'const ratio = 1/0;',
    ]) {
      expect(scanTextForForbiddenTokens('assets/a.js', benign), benign).toEqual([]);
    }
  });

  it('requires every exact H1 security header, COOP included, in the "/*" block of _headers (S1)', () => {
    const headers = formatHeadersFile();
    expect(HTTP_SECURITY_HEADERS).toContain('Cross-Origin-Opener-Policy: same-origin');
    expect(validateHeadersFile(headers, [])).toEqual([]);
    for (const header of HTTP_SECURITY_HEADERS) {
      const name = header.slice(0, header.indexOf(':'));
      const without = headers.replace(`  ${header}\n`, '');
      expect(validateHeadersFile(without, []), name).toContain(
        `_headers: the "/*" block lacks the exact "${name}" header (S1, H1).`,
      );
    }
    const weakCoop = headers.replace(
      'Cross-Origin-Opener-Policy: same-origin',
      'Cross-Origin-Opener-Policy: unsafe-none',
    );
    expect(validateHeadersFile(weakCoop, [])).toEqual([
      '_headers: content does not equal formatHeadersFile() from scripts/csp.ts.',
      '_headers: the "/*" block lacks the exact "Cross-Origin-Opener-Policy" header (S1, H1).',
    ]);
    // A security header that only reaches one path does not count.
    const [globalBlock = '', ...rest] = headers.split('\n\n');
    const moved = [globalBlock.replace('/*', '/index.html'), ...rest].join('\n\n');
    expect(validateHeadersFile(moved, [])).toContain(
      '_headers: the first block must apply to "/*" (S1, H1).',
    );
  });
  // endregion S1
});

// region H2
describe('scripts/check-dist.ts (H2 public pages)', () => {
  const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
  const MARKER_ERROR = (relPath: string): string =>
    `${relPath}: contains the "PENDING-OWNER-INPUT" placeholder; replace it with the owner's input before release (H2).`;
  const page = (body: string): string =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="${CSP_POLICY}"><title>Privacy policy | NotEnoughNotes</title></head><body><main>${body}</main></body></html>`;

  it('flags the owner-input placeholder in text and in binary content', () => {
    expect(OWNER_INPUT_MARKER).toBe('PENDING-OWNER-INPUT');
    expect(
      findOwnerInputMarker(
        'about.html',
        '<a href="mailto:PENDING-OWNER-INPUT">PENDING-OWNER-INPUT</a>',
      ),
    ).toEqual([MARKER_ERROR('about.html')]);
    const marker = new TextEncoder().encode(OWNER_INPUT_MARKER);
    expect(findOwnerInputMarker('icons/a.png', new Uint8Array([0x89, 0x50, ...marker, 0]))).toEqual(
      [MARKER_ERROR('icons/a.png')],
    );
    // A view is read within its own bounds only.
    expect(findOwnerInputMarker('a.bin', marker.subarray(0, marker.length - 1))).toEqual([]);
    expect(
      findOwnerInputMarker(
        'about.html',
        '<a href="mailto:kav1nraavii@gmail.com">kav1nraavii@gmail.com</a>',
      ),
    ).toEqual([]);
    expect(findOwnerInputMarker('a.bin', new Uint8Array([1, 2, 3]))).toEqual([]);
  });

  it('fails the audit while any dist file holds the placeholder, and passes once it is replaced', () => {
    const dir = createCompliantFixtureDist();
    expect(auditDistDirectory(dir).errors).toEqual([]);
    fs.writeFileSync(
      path.join(dir, 'privacy.html'),
      page('<a href="mailto:PENDING-OWNER-INPUT">PENDING-OWNER-INPUT</a>'),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(dir, 'icons', 'icon-192.png'),
      Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(OWNER_INPUT_MARKER)]),
    );
    expect(auditDistDirectory(dir).errors).toEqual([
      MARKER_ERROR('icons/icon-192.png'),
      MARKER_ERROR('privacy.html'),
    ]);

    fs.writeFileSync(
      path.join(dir, 'privacy.html'),
      page('<a href="mailto:kav1nraavii@gmail.com">kav1nraavii@gmail.com</a>'),
      'utf-8',
    );
    fs.writeFileSync(path.join(dir, 'icons', 'icon-192.png'), 'png', 'utf-8');
    expect(auditDistDirectory(dir).errors).toEqual([]);
  });

  it('passes the shipped About, Privacy and Terms pages and their stylesheet', () => {
    const dir = createCompliantFixtureDist();
    for (const name of ['about.html', 'privacy.html', 'terms.html', 'legal.css']) {
      fs.copyFileSync(path.join(PUBLIC_DIR, name), path.join(dir, name));
    }
    const result = auditDistDirectory(dir);
    expect(result.errors).toEqual([]);
    expect(result.htmlFilesChecked).toEqual([
      'about.html',
      'index.html',
      'privacy.html',
      'terms.html',
    ]);
  });

  it('requires the no-referrer meta on every page, not only on the shell', () => {
    const dir = createCompliantFixtureDist();
    const terms = fs.readFileSync(path.join(PUBLIC_DIR, 'terms.html'), 'utf-8');
    const without = terms.replace('<meta name="referrer" content="no-referrer" />', '');
    expect(without).not.toBe(terms);
    fs.writeFileSync(path.join(dir, 'terms.html'), without, 'utf-8');
    expect(auditDistDirectory(dir).errors).toEqual([
      'terms.html: missing <meta name="referrer" content="no-referrer"> tag.',
    ]);
  });

  it('rejects a _headers file that does not revalidate "/" (Cloudflare serves the shell there)', () => {
    const current = formatHeadersFile();
    // The pre-H2 file: `/index.html`, `/sw.js` and `/manifest.webmanifest` only.
    const preH2 = current.replace('\n/\n  Cache-Control: no-cache\n', '\n');
    expect(preH2).not.toBe(current);
    expect(validateHeadersFile(preH2, [])).toEqual([
      '_headers: content does not equal formatHeadersFile() from scripts/csp.ts.',
    ]);
  });
});
// endregion H2
