import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractPrecacheUrlsFromSw } from './check-bundle.ts';
import { CSP_POLICY, formatHeadersFile } from './csp.ts';
import { SP1_DIST_MARKER } from '../src/app/sync/sp1/marker.ts'; // B11w

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(SCRIPT_DIR, '..', 'dist');

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
  '.xml',
]);

export interface DistAuditResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly htmlFilesChecked: readonly string[];
  readonly totalFilesChecked: number;
}

/**
 * Extracts all `<meta http-equiv="Content-Security-Policy" content="...">` values from HTML.
 */
export function extractCspMetaContents(html: string): string[] {
  const results: string[] = [];
  const metaTagRe = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaTagRe.exec(html)) !== null) {
    const tag = match[0];
    if (!/\bhttp-equiv\s*=\s*(?:"Content-Security-Policy"|'Content-Security-Policy')/i.test(tag)) {
      continue;
    }
    const doubleQuoted = /\bcontent\s*=\s*"([^"]*)"/i.exec(tag);
    if (doubleQuoted?.[1] !== undefined) {
      results.push(doubleQuoted[1]);
      continue;
    }
    const singleQuoted = /\bcontent\s*=\s*'([^']*)'/i.exec(tag);
    if (singleQuoted?.[1] !== undefined) {
      results.push(singleQuoted[1]);
    }
  }
  return results;
}

/**
 * Checks whether `<meta name="referrer" content="no-referrer">` is present in `<head>`.
 */
export function hasNoReferrerMeta(html: string): boolean {
  const metaTagRe = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaTagRe.exec(html)) !== null) {
    const tag = match[0];
    if (
      /\bname\s*=\s*(?:"referrer"|'referrer')(?=\s|>|\/)/i.test(tag) &&
      /\bcontent\s*=\s*(?:"no-referrer"|'no-referrer')(?=\s|>|\/)/i.test(tag)
    ) {
      return true;
    }
  }
  return false;
}

const CLIENT_SECRET_LITERAL_RE = /\bclient_?secret\b\s*["']?\s*[:=]\s*["'][^"'\r\n]{16,}["']/i;

/**
 * Scans a text asset in `dist/` for forbidden test hooks and leaked OAuth/API secrets.
 * `client_secret` is scoped to assignments/properties with a quoted literal >= 16 characters
 * so benign PKCE parameter names or comments do not false-positive.
 */
export function scanTextForForbiddenTokens(relPath: string, content: string): string[] {
  const errors: string[] = [];
  if (/\b__nen\b/.test(content)) {
    errors.push(`${relPath}: contains forbidden E2E test hook identifier "__nen".`);
  }
  if (content.includes('GOCSPX-')) {
    errors.push(`${relPath}: contains forbidden Google OAuth secret prefix "GOCSPX-".`);
  }
  if (CLIENT_SECRET_LITERAL_RE.test(content)) {
    errors.push(
      `${relPath}: contains forbidden "client_secret" assignment with a >=16-char literal.`,
    );
  }
  if (content.includes(SP1_DIST_MARKER)) {
    // B11w: the SP1a check page is development-only (built only with VITE_NEN_SP1=1)
    errors.push(`${relPath}: contains the SP1a check page; build without VITE_NEN_SP1.`); // B11w
  } // B11w
  return errors;
}

interface ManifestIconEntry {
  readonly src?: unknown;
  readonly sizes?: unknown;
  readonly purpose?: unknown;
}

export function validateWebManifest(rawJson: string, allFilesSet: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return ['manifest.webmanifest: invalid JSON.'];
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return ['manifest.webmanifest: root value must be a JSON object.'];
  }

  const obj = parsed as Record<string, unknown>;
  const requiredStrings = [
    'name',
    'short_name',
    'id',
    'start_url',
    'scope',
    'theme_color',
    'background_color',
  ] as const;

  for (const field of requiredStrings) {
    const val = obj[field];
    if (typeof val !== 'string' || val.trim() === '') {
      errors.push(`manifest.webmanifest: missing or empty required string field "${field}".`);
    }
  }

  if (obj.display !== 'standalone') {
    errors.push(
      `manifest.webmanifest: expected "display" to be "standalone", got "${String(obj.display)}".`,
    );
  }

  if (!Array.isArray(obj.icons) || obj.icons.length === 0) {
    errors.push('manifest.webmanifest: missing non-empty "icons" array.');
    return errors;
  }

  const scopePrefix =
    typeof obj.scope === 'string' && obj.scope.startsWith('/') && obj.scope !== '/'
      ? obj.scope.replace(/\/+$/, '/')
      : '';

  let has192Any = false;
  let has512Any = false;
  let has512Maskable = false;

  for (const rawIcon of obj.icons as unknown[]) {
    if (typeof rawIcon !== 'object' || rawIcon === null) {
      errors.push('manifest.webmanifest: icon entry must be an object.');
      continue;
    }
    const icon = rawIcon as ManifestIconEntry;
    const src = typeof icon.src === 'string' ? icon.src.trim() : '';
    if (!src) {
      errors.push('manifest.webmanifest: icon entry is missing "src".');
      continue;
    }

    let cleanSrc = src.split('?')[0] ?? src;
    if (scopePrefix && cleanSrc.startsWith(scopePrefix)) {
      cleanSrc = cleanSrc.slice(scopePrefix.length);
    }
    cleanSrc = cleanSrc.replace(/^(?:\.\/|\/)+/, '');

    if (!allFilesSet.has(cleanSrc)) {
      errors.push(`manifest.webmanifest: icon "${src}" does not exist in dist/ ("${cleanSrc}").`);
    }

    const sizes =
      typeof icon.sizes === 'string' ? icon.sizes.trim().toLowerCase().split(/\s+/) : [];
    const purposes =
      typeof icon.purpose === 'string' && icon.purpose.trim() !== ''
        ? icon.purpose.trim().toLowerCase().split(/\s+/)
        : ['any'];

    if (sizes.includes('192x192') && purposes.includes('any')) {
      has192Any = true;
    }
    if (sizes.includes('512x512') && purposes.includes('any')) {
      has512Any = true;
    }
    if (sizes.includes('512x512') && purposes.includes('maskable')) {
      has512Maskable = true;
    }
  }

  if (!has192Any) {
    errors.push('manifest.webmanifest: missing 192x192 icon with purpose "any".');
  }
  if (!has512Any) {
    errors.push('manifest.webmanifest: missing 512x512 icon with purpose "any".');
  }
  if (!has512Maskable) {
    errors.push('manifest.webmanifest: missing 512x512 icon with purpose "maskable".');
  }

  return errors;
}

// region B7
/** `eval(` and `Function(` / `new Function(` as calls, not as part of a longer name (`new FunctionBasedShading(`). */
const STRING_EVAL_RE = /(?<![\w$.])(?:eval|(?:new\s+)?Function)\s*\(/g;
/** fontkit's inlined `function-bind` fallback, minified (template literals) or not, read from the call itself. */
const BIND_POLYFILL_RE = /^Function\s*\(\s*['"`]binder['"`]/;
/** pdf.js and the PDF feature's chunks (`pdfjs-*`, `pdf-*`, `pdf.worker.min-*`, `PdfHostUi-*`). */
const PDF_CHUNK_RE = /^assets\/[^/]*pdf[^/]*\.m?js$/i;
const PDFJS_WORKER_RE = /^assets\/pdf\.worker[^/]*\.m?js$/;
const EXPORT_WORKER_RE = /^assets\/export-[\w-]+\.m?js$/;
/** A built `new Worker(new URL('…/export-<hash>.js', …))`, any quotes; group 1 is the chunk's file name. */
const EXPORT_WORKER_URL_RE =
  /new Worker\(\s*new URL\(\s*['"`](?:[^'"`]*\/)?(export-[\w-]+\.m?js)['"`]/g;
const JS_CHUNK_RE = /^assets\/[^/]+\.m?js$/;
const FONT_CHUNK_RE =
  /^assets\/(?:inter|jetbrains-mono|newsreader|patrick-hand)-latin-\d{3}-(?:normal|italic)-[\w-]+\.js$/;
/** The export's inline font chunks: Inter, JetBrains Mono and Newsreader in four cuts, Patrick Hand in one. */
export const EXPORT_FONT_CHUNKS = 13;

interface EvalSite {
  /** The call with 40 characters either side. */
  readonly text: string;
  /** The call is fontkit's `Function('binder', …)`. */
  readonly polyfill: boolean;
}

function evalCalls(source: string): EvalSite[] {
  return [...source.matchAll(STRING_EVAL_RE)].map((m) => ({
    text: source.slice(Math.max(0, m.index - 40), m.index + 40),
    polyfill: BIND_POLYFILL_RE.test(source.slice(m.index, m.index + 64)),
  }));
}

/** The string evaluation sites in `source`, with 40 characters either side. */
export function stringEvalSites(source: string): string[] {
  return evalCalls(source).map((site) => site.text);
}

/**
 * String evaluation other than the `function-bind` polyfill that `@pdf-lib/fontkit` 1.1.1 inlines
 * (`Function.prototype.bind || function bind(…) { … Function('binder', …) … }`): it runs only where `bind` is
 * missing, which no supported engine is. Without the native check, or with a second polyfill site, every site counts.
 */
export function unguardedStringEval(source: string): string[] {
  const sites = evalCalls(source);
  const polyfill = sites.filter((site) => site.polyfill);
  const guarded = polyfill.length <= 1 && /Function\.prototype\.bind\s*\|\|/.test(source);
  return sites.filter((site) => !(guarded && site.polyfill)).map((site) => site.text);
}

/**
 * B7 `[PDF-1]` (ambiguity 53): the header CSP's `script-src` has no `'unsafe-eval'`, so the built pdf.js and PDF
 * chunks, the export worker chunk and the inline font chunks must never evaluate strings. A chunk that is missing (or
 * renamed, so it would pass unscanned) fails too: the pdf.js worker and main builds, one export worker, 13 fonts.
 */
export function auditStringEval(
  allFiles: readonly string[],
  read: (relPath: string) => string,
): string[] {
  const errors: string[] = [];
  const sources = new Map<string, string>();
  const source = (relPath: string): string => {
    let text = sources.get(relPath);
    if (text === undefined) {
      text = read(relPath);
      sources.set(relPath, text);
    }
    return text;
  };
  const pdf = allFiles.filter((f) => PDF_CHUNK_RE.test(f));
  // The export worker is the `export-*` chunk that a chunk starts with `new Worker(new URL(…))`. A name match alone
  // is not enough: `src/features/export/index.ts` (the lazy .nen backup loaders) builds to an `export-*` chunk too.
  const workerUrls = new Set(
    allFiles
      .filter((f) => JS_CHUNK_RE.test(f))
      .flatMap((f) =>
        [...source(f).matchAll(EXPORT_WORKER_URL_RE)].map((m) => `assets/${m[1] ?? ''}`),
      ),
  );
  const exportWorker = allFiles.filter((f) => EXPORT_WORKER_RE.test(f) && workerUrls.has(f));
  const fonts = allFiles.filter((f) => FONT_CHUNK_RE.test(f));
  if (!pdf.some((f) => PDFJS_WORKER_RE.test(f))) {
    errors.push('Missing the pdf.js worker chunk "assets/pdf.worker*.js" in dist/ (B7, [PDF-1]).');
  }
  if (exportWorker.length !== 1) {
    errors.push(
      `Expected 1 export worker chunk in dist/ (an "assets/export-*.js" that a chunk starts with new Worker(new URL(…))), found ${String(exportWorker.length)} (B7).`,
    );
  }
  if (fonts.length !== EXPORT_FONT_CHUNKS) {
    errors.push(
      `Expected ${String(EXPORT_FONT_CHUNKS)} inline font chunks in dist/assets, found ${String(fonts.length)} (B7).`,
    );
  }
  let pdfjsMain = false;
  for (const relPath of [...pdf, ...exportWorker, ...fonts]) {
    const text = source(relPath);
    if (!PDFJS_WORKER_RE.test(relPath) && text.includes('GlobalWorkerOptions.workerSrc')) {
      pdfjsMain = true;
    }
    for (const site of unguardedStringEval(text)) {
      errors.push(
        `${relPath}: evaluates a string (eval or Function), which the header CSP blocks (B7, [PDF-1]): …${site}…`,
      );
    }
  }
  if (!pdfjsMain) {
    errors.push(
      'Missing the pdf.js main build (a pdf chunk with "GlobalWorkerOptions.workerSrc") in dist/ (B7).',
    );
  }
  return errors;
}
// endregion B7

function collectFilesRecursively(dir: string, baseDir = dir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFilesRecursively(full, baseDir));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).replaceAll('\\', '/'));
    }
  }
  return out.sort();
}

/**
 * Verifies the generated `dist/_headers` (B14): byte-equal to `formatHeadersFile()`, carries
 * `frame-ancestors 'none'` and `Referrer-Policy: no-referrer`, and is never precached.
 */
export function validateHeadersFile(
  content: string | null,
  precacheUrls: readonly string[],
): string[] {
  if (content === null) return ['Missing generated "_headers" in dist/ (B14, ARCH §13).'];
  const errors: string[] = [];
  if (content !== formatHeadersFile()) {
    errors.push('_headers: content does not equal formatHeadersFile() from scripts/csp.ts.');
  }
  if (!content.includes("frame-ancestors 'none'")) {
    errors.push("_headers: missing frame-ancestors 'none' in the Content-Security-Policy header.");
  }
  if (!/^\s*Referrer-Policy: no-referrer\s*$/m.test(content)) {
    errors.push('_headers: missing "Referrer-Policy: no-referrer".');
  }
  if (precacheUrls.some((u) => /(?:^|\/)_headers(?:\?|$)/.test(u))) {
    errors.push('sw.js: "_headers" must never be precached.');
  }
  return errors;
}

export function auditDistDirectory(
  distDir: string,
  expectedCsp: string = CSP_POLICY,
): DistAuditResult {
  const errors: string[] = [];
  if (!fs.existsSync(distDir)) {
    return {
      ok: false,
      errors: [
        `Production output directory "${distDir}" does not exist. Run \`npm run build\` first.`,
      ],
      htmlFilesChecked: [],
      totalFilesChecked: 0,
    };
  }

  const allFiles = collectFilesRecursively(distDir);
  const allFilesSet = new Set(allFiles);
  const htmlFilesChecked: string[] = [];

  for (const required of ['index.html', 'manifest.webmanifest', 'sw.js', '.vite/manifest.json']) {
    if (!allFilesSet.has(required)) {
      errors.push(`Missing required production artifact "${required}" in dist/.`);
    }
  }

  if (allFilesSet.has('manifest.webmanifest')) {
    const rawManifest = fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf-8');
    errors.push(...validateWebManifest(rawManifest, allFilesSet));
  }

  if (allFilesSet.has('sw.js')) {
    const swText = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf-8');
    const precacheUrls = extractPrecacheUrlsFromSw(swText);
    for (const rawUrl of precacheUrls) {
      const cleanUrl = (rawUrl.split('?')[0] ?? rawUrl).replace(/^\/+/, '');
      if (cleanUrl === '.vite/manifest.json' || cleanUrl.startsWith('.vite/')) {
        errors.push(`sw.js: ".vite/manifest.json" ("${rawUrl}") must never be precached.`);
      }
    }
  }

  {
    const headersContent = allFilesSet.has('_headers')
      ? fs.readFileSync(path.join(distDir, '_headers'), 'utf-8')
      : null;
    const swUrls = allFilesSet.has('sw.js')
      ? extractPrecacheUrlsFromSw(fs.readFileSync(path.join(distDir, 'sw.js'), 'utf-8'))
      : [];
    errors.push(...validateHeadersFile(headersContent, swUrls));
  }

  for (const requiredPdfPrefix of [
    'pdfjs/cmaps/',
    'pdfjs/standard_fonts/',
    'pdfjs/wasm/',
    'pdfjs/iccs/',
  ]) {
    if (!allFiles.some((f) => f.startsWith(requiredPdfPrefix))) {
      errors.push(`Missing required pdf.js asset directory "${requiredPdfPrefix}" in dist/.`);
    }
  }

  errors.push(
    ...auditStringEval(allFiles, (relPath) =>
      fs.readFileSync(path.join(distDir, relPath), 'utf-8'),
    ),
  ); // B7

  for (const relPath of allFiles) {
    const baseName = path.posix.basename(relPath);
    const fullPath = path.join(distDir, relPath);

    if (relPath === 'harness.html' || /(?:^|\/)harness(?:\.|\/|-)/.test(relPath)) {
      errors.push(`${relPath}: E2E harness artifact must never be emitted into production dist/.`);
    }

    if (baseName.startsWith('quickjs-eval.')) {
      errors.push(
        `${relPath}: pdf.js scripting sandbox "${baseName}" must be excluded from dist/ (ADR-0005 §2).`,
      );
    }

    if (relPath.endsWith('.map')) {
      const rawMap = fs.readFileSync(fullPath, 'utf-8');
      try {
        const parsed = JSON.parse(rawMap) as { sourcesContent?: unknown };
        if (Array.isArray(parsed.sourcesContent) && parsed.sourcesContent.length > 0) {
          errors.push(`${relPath}: source map contains embedded "sourcesContent" (ADR-0007 §7).`);
        }
      } catch {
        errors.push(`${relPath}: invalid JSON source map in dist/.`);
      }
      errors.push(...scanTextForForbiddenTokens(relPath, rawMap));
      continue;
    }

    const ext = path.posix.extname(relPath).toLowerCase();
    if (TEXT_EXTENSIONS.has(ext)) {
      const text = fs.readFileSync(fullPath, 'utf-8');
      errors.push(...scanTextForForbiddenTokens(relPath, text));

      if (ext === '.html') {
        htmlFilesChecked.push(relPath);
        const cspMetas = extractCspMetaContents(text);
        if (cspMetas.length === 0) {
          errors.push(`${relPath}: missing <meta http-equiv="Content-Security-Policy"> tag.`);
        } else if (cspMetas.length > 1) {
          errors.push(
            `${relPath}: expected exactly 1 CSP <meta> tag, found ${String(cspMetas.length)}.`,
          );
        } else if (cspMetas[0] !== expectedCsp) {
          errors.push(
            `${relPath}: CSP <meta> content does not match ADR-0002 §10.\n  Expected: ${expectedCsp}\n  Actual:   ${cspMetas[0] ?? ''}`,
          );
        }
        if (relPath === 'index.html' && !hasNoReferrerMeta(text)) {
          errors.push(`${relPath}: missing <meta name="referrer" content="no-referrer"> tag.`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    htmlFilesChecked,
    totalFilesChecked: allFiles.length,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_DIST_DIR;
  const result = auditDistDirectory(targetDir);
  if (!result.ok) {
    process.stderr.write('check:dist FAILED:\n');
    for (const err of result.errors) {
      process.stderr.write(`  - ${err}\n`);
    }
    process.exit(1);
  }
  process.stdout.write(
    `check:dist passed (${String(result.totalFilesChecked)} files checked; CSP verified in ${result.htmlFilesChecked.join(', ')}).\n`,
  );
}
