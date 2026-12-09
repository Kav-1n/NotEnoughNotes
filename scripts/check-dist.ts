import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractPrecacheUrlsFromSw } from './check-bundle.ts';
import { CSP_POLICY, formatHeadersFile, HTTP_SECURITY_HEADERS } from './csp.ts';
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
// region S1: more secret shapes (PRD §10: 0 bundled secrets)
/** A Google API key: `AIza` and 35 key characters. */
const GOOGLE_API_KEY_RE = /AIza[0-9A-Za-z_-]{35}/;
/** A Google OAuth access token (`ya29.` and its body) or refresh token (`1//0` and its body). */
const GOOGLE_TOKEN_RE = /\bya29\.[0-9A-Za-z_-]{20,}|\b1\/\/0[0-9A-Za-z_-]{30,}/;
/** A PEM private key of any kind (`RSA`, `EC`, `OPENSSH`, `ENCRYPTED`, PKCS #8). */
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;
// endregion S1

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
  // region S1
  if (GOOGLE_API_KEY_RE.test(content)) {
    errors.push(`${relPath}: contains a Google API key ("AIza…") (S1, PRD §10).`);
  }
  if (GOOGLE_TOKEN_RE.test(content)) {
    errors.push(`${relPath}: contains a Google OAuth token ("ya29.…" or "1//0…") (S1, PRD §10).`);
  }
  if (PRIVATE_KEY_RE.test(content)) {
    errors.push(`${relPath}: contains a PEM private key (S1, PRD §10).`);
  }
  // endregion S1
  return errors;
}

// region H2
/**
 * Stands in for owner input (such as the public contact address on the legal pages) until the owner supplies it
 * (H2). Nothing that still holds it may ship, so the audit scans every file in `dist/`, text or binary.
 */
export const OWNER_INPUT_MARKER = 'PENDING-OWNER-INPUT';

/** Errors when a `dist/` file still holds {@link OWNER_INPUT_MARKER} (H2). */
export function findOwnerInputMarker(relPath: string, content: string | Uint8Array): string[] {
  const found =
    typeof content === 'string'
      ? content.includes(OWNER_INPUT_MARKER)
      : Buffer.from(content.buffer, content.byteOffset, content.byteLength).includes(
          OWNER_INPUT_MARKER,
        );
  return found
    ? [
        `${relPath}: contains the "${OWNER_INPUT_MARKER}" placeholder; replace it with the owner's input before release (H2).`,
      ]
    : [];
}
// endregion H2

// region S1
/** A start tag opens wherever `<` meets an ASCII letter (WHATWG HTML §13.2.5.6, tag open state). */
const TAG_OPEN_RE = /<[a-z]/gi;
/** What ends a script element's text: `</script` and then whitespace, `/` or `>`, whatever follows (`</script foo>`). */
const SCRIPT_END_TAG_RE = /<\/script[\t\n\f\r />]/i;
/** An inline event handler attribute name (`onerror`, `onload`); `data-onload` and the like are not. */
const EVENT_HANDLER_NAME_RE = /^on[a-z]+$/;
/** The named character references that matter in a URL scheme: `&Tab;`, `&NewLine;` and `&colon;` (any case). */
const URL_NAMED_REFERENCES: Readonly<Record<string, string>> = {
  tab: '\t',
  newline: '\n',
  colon: ':',
};

interface HtmlAttribute {
  readonly name: string;
  readonly value: string;
}

interface HtmlStartTag {
  readonly name: string;
  readonly attributes: readonly HtmlAttribute[];
  /** The index just past the tag's `>`, or the end of the file for an unclosed tag. */
  readonly end: number;
}

function isHtmlSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\f' || ch === '\r';
}

/**
 * The start tag at `html[start]` (a `<` and an ASCII letter), read as the HTML tokenizer reads it (WHATWG §13.2.5.8 to
 * §13.2.5.40): a quoted value runs to its closing quote wherever `>` falls, and `/` or a closing quote ends an
 * attribute without any whitespace (`<svg/onload=…>`, `<img src="x"onerror=…>`). Names are lower-cased; values stay
 * raw. An unclosed tag runs to the end of the file.
 */
function readStartTag(html: string, start: number): HtmlStartTag {
  const n = html.length;
  const endsName = (ch: string | undefined): boolean => isHtmlSpace(ch) || ch === '/' || ch === '>';
  let i = start + 1;
  while (i < n && !endsName(html[i])) i += 1;
  const name = html.slice(start + 1, i).toLowerCase();
  const attributes: HtmlAttribute[] = [];
  for (;;) {
    while (i < n && (isHtmlSpace(html[i]) || html[i] === '/')) i += 1;
    if (i >= n) return { name, attributes, end: n };
    if (html[i] === '>') return { name, attributes, end: i + 1 };
    const nameStart = i;
    i += 1; // The first character may be `=`, which then starts the name.
    while (i < n && !endsName(html[i]) && html[i] !== '=') i += 1;
    const attrName = html.slice(nameStart, i).toLowerCase();
    let next = i;
    while (next < n && isHtmlSpace(html[next])) next += 1;
    let value = '';
    if (html[next] === '=') {
      i = next + 1;
      while (i < n && isHtmlSpace(html[i])) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        value = html.slice(i + 1, close === -1 ? n : close);
        i = close === -1 ? n : close + 1;
      } else {
        const valueStart = i;
        while (i < n && !isHtmlSpace(html[i]) && html[i] !== '>') i += 1;
        value = html.slice(valueStart, i);
      }
    } else {
      i = next;
    }
    attributes.push({ name: attrName, value });
  }
}

function codePointText(codePoint: number): string {
  const valid =
    codePoint > 0 && codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff);
  return valid ? String.fromCodePoint(codePoint) : '\ufffd';
}

/**
 * `value` with its numeric character references (`&#106;`, `&#x6A`, with or without `;`) and the URL-relevant named
 * ones decoded, as the tokenizer decodes an attribute value. Decoding more than a browser would only adds false alarms.
 */
function decodeCharacterReferences(value: string): string {
  return value.replace(
    /&#(?:[xX]([0-9a-fA-F]+)|([0-9]+));?|&(tab|newline|colon);?/gi,
    (_match, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex !== undefined) return codePointText(Number.parseInt(hex, 16));
      if (dec !== undefined) return codePointText(Number.parseInt(dec, 10));
      return URL_NAMED_REFERENCES[(named ?? '').toLowerCase()] ?? '';
    },
  );
}

/**
 * An attribute value as the URL parser sees it (WHATWG URL): references decoded, leading and trailing C0 controls and
 * spaces stripped, tabs and newlines removed, and `\` read as `/`.
 */
function urlText(value: string): string {
  const decoded = decodeCharacterReferences(value);
  let first = 0;
  let last = decoded.length;
  while (first < last && decoded.charCodeAt(first) <= 0x20) first += 1;
  while (last > first && decoded.charCodeAt(last - 1) <= 0x20) last -= 1;
  return decoded
    .slice(first, last)
    .replace(/[\t\n\r]/g, '')
    .replace(/\\/g, '/');
}

/** Whether a value, read as a URL, has the `javascript:` or `vbscript:` scheme (any case). */
function isScriptUrl(value: string): boolean {
  return /^(?:javascript|vbscript):/i.test(urlText(value));
}

/** The problems of the `<script>` element whose start tag is `tag`. */
function scriptElementProblems(relPath: string, html: string, tag: HtmlStartTag): string[] {
  const src = tag.attributes.find((attribute) => attribute.name === 'src');
  const url = src === undefined ? '' : urlText(src.value);
  if (url === '') {
    return [`${relPath}: inline <script> (no src), which the CSP forbids (S1, PRD §10).`];
  }
  const errors: string[] = [];
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
    errors.push(`${relPath}: <script src="${url}"> is not a same-origin file (S1, PRD §10).`);
  }
  const rest = html.slice(tag.end);
  const close = rest.search(SCRIPT_END_TAG_RE);
  if (close === -1) {
    errors.push(`${relPath}: <script> without a </script> end tag (S1, PRD §10).`);
  } else if (rest.slice(0, close).trim() !== '') {
    errors.push(`${relPath}: <script> with an inline body (S1, PRD §10).`);
  }
  return errors;
}

/**
 * S1 (PRD §10, ADR-0002 §10): an HTML file in `dist/` runs no inline script. Every `<script>` loads a same-origin file
 * (`src` root-relative or relative, no `//host` or scheme), has no body and is closed; no start tag carries an inline
 * event handler (`onload=`) or a `javascript:` / `vbscript:` URL in any attribute. The meta CSP would block them
 * anyway; this keeps the shipped markup from depending on that. Fix round 1: every `<` and letter is read as a start
 * tag the way a browser tokenizes it (even inside another tag's quoted value, so nothing hides there), and character
 * references are decoded before the scheme check.
 */
export function findInlineScriptProblems(relPath: string, html: string): string[] {
  const errors: string[] = [];
  for (const match of html.matchAll(TAG_OPEN_RE)) {
    const tag = readStartTag(html, match.index);
    const shown = html.slice(match.index, tag.end).slice(0, 80);
    if (tag.attributes.some((attribute) => EVENT_HANDLER_NAME_RE.test(attribute.name))) {
      errors.push(`${relPath}: inline event handler in ${shown} (S1, PRD §10).`);
    }
    if (tag.attributes.some((attribute) => isScriptUrl(attribute.value))) {
      errors.push(`${relPath}: script URL in ${shown} (S1, PRD §10).`);
    }
    if (tag.name === 'script') errors.push(...scriptElementProblems(relPath, html, tag));
  }
  return errors;
}
// endregion S1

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
/** S1: any script file anywhere in `dist/`. */
const SCRIPT_FILE_RE = /\.(?:m?js|cjs)$/i;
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
 * S1 (PRD §10: 0 `eval` / `new Function`): every other script in `dist/` is scanned the same way (app and worker
 * chunks, `sw.js`, the Workbox runtime, `theme-hint.js`).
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
  // region S1
  const scanned = new Set([...pdf, ...exportWorker, ...fonts]);
  for (const relPath of allFiles) {
    if (scanned.has(relPath) || !SCRIPT_FILE_RE.test(relPath)) continue;
    for (const site of unguardedStringEval(source(relPath))) {
      errors.push(
        `${relPath}: evaluates a string (eval or Function), which the CSP blocks (S1, PRD §10): …${site}…`,
      );
    }
  }
  // endregion S1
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
  // region S1: the `/*` block carries every H1 security header (COOP included, R2).
  const globalBlock = (content.split(/\n[ \t]*\n/)[0] ?? '').split('\n');
  if (globalBlock[0]?.trim() !== '/*') {
    errors.push('_headers: the first block must apply to "/*" (S1, H1).');
  }
  for (const header of HTTP_SECURITY_HEADERS) {
    if (!globalBlock.some((line) => line.trim() === header)) {
      const name = header.slice(0, header.indexOf(':'));
      errors.push(`_headers: the "/*" block lacks the exact "${name}" header (S1, H1).`);
    }
  }
  // endregion S1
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

    errors.push(...findOwnerInputMarker(relPath, fs.readFileSync(fullPath))); // H2

    if (relPath === 'harness.html' || /(?:^|\/)harness(?:\.|\/|-)/.test(relPath)) {
      errors.push(`${relPath}: E2E harness artifact must never be emitted into production dist/.`);
    }

    if (baseName.startsWith('quickjs-eval.')) {
      errors.push(
        `${relPath}: pdf.js scripting sandbox "${baseName}" must be excluded from dist/ (ADR-0005 §2).`,
      );
    }

    // region S1
    if (/^\.env(?:\.|$)/i.test(baseName)) {
      errors.push(`${relPath}: environment file must never ship in dist/ (S1, PRD §10).`);
    }
    if (relPath.endsWith('.map')) {
      errors.push(
        `${relPath}: source map in dist/; vite.config.ts builds without source maps (S1, PRD §10).`,
      );
    }
    // endregion S1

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
        errors.push(...findInlineScriptProblems(relPath, text)); // S1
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
        // H2: every page, not only the shell (the legal pages are static HTML beside index.html).
        if (!hasNoReferrerMeta(text)) {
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
