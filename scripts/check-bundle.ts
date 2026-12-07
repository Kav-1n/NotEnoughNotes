import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(SCRIPT_DIR, '..', 'dist');

export const INITIAL_JS_GZIP_BUDGET_BYTES = 200 * 1024; // 200 KB gzip
export const EDITOR_JS_GZIP_BUDGET_BYTES = 250 * 1024; // 250 KB gzip
export const PRECACHE_RAW_BUDGET_BYTES = 12 * 1024 * 1024; // 12 MB raw

export interface ViteManifestChunk {
  readonly file: string;
  readonly name?: string;
  readonly src?: string;
  readonly isEntry?: boolean;
  readonly isDynamicEntry?: boolean;
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly css?: readonly string[];
}

export type ViteManifest = Readonly<Record<string, ViteManifestChunk>>;

function collectStaticJsFiles(
  manifest: ViteManifest,
  entryKey: string,
  visited = new Set<string>(),
): Set<string> {
  const files = new Set<string>();
  if (visited.has(entryKey)) {
    return files;
  }
  visited.add(entryKey);

  const chunk = manifest[entryKey];
  if (!chunk) {
    throw new Error(`Vite manifest key "${entryKey}" not found.`);
  }
  if (chunk.file.endsWith('.js') || chunk.file.endsWith('.mjs')) {
    files.add(chunk.file);
  }
  for (const importedKey of chunk.imports ?? []) {
    for (const subFile of collectStaticJsFiles(manifest, importedKey, visited)) {
      files.add(subFile);
    }
  }
  return files;
}

function findEditorManifestKey(manifest: ViteManifest): string | null {
  for (const [key, chunk] of Object.entries(manifest)) {
    if (key === 'index.html') continue;
    const src = chunk.src ?? key;
    if (chunk.name === 'editor' || /(?:^|\/)(?:app\/editor|engine\/index)\.[jt]sx?$/.test(src)) {
      return key;
    }
  }
  return null;
}

export function extractPrecacheUrlsFromSw(swSource: string): string[] {
  const urls = new Set<string>();
  const entryRe = /\{\s*(?:url|["']url["'])\s*:\s*["']([^"']+)["']\s*,/g;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(swSource)) !== null) {
    if (match[1]) {
      urls.add(match[1]);
    }
  }
  return [...urls].sort();
}

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface BundleCheckResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly initialJsGzipBytes: number;
  readonly editorJsGzipBytes: number | null;
  readonly precacheRawBytes: number;
  readonly precacheEntryCount: number;
  readonly table: string;
}

export function checkBundleBudgets(distDir: string): BundleCheckResult {
  const errors: string[] = [];
  const manifestPath = path.join(distDir, '.vite', 'manifest.json');
  const swPath = path.join(distDir, 'sw.js');

  if (!fs.existsSync(manifestPath)) {
    return {
      ok: false,
      errors: [
        `Missing Vite manifest at "${manifestPath}". Ensure \`build.manifest: true\` is set.`,
      ],
      initialJsGzipBytes: 0,
      editorJsGzipBytes: null,
      precacheRawBytes: 0,
      precacheEntryCount: 0,
      table: '',
    };
  }
  if (!fs.existsSync(swPath)) {
    return {
      ok: false,
      errors: [`Missing generated service worker at "${swPath}".`],
      initialJsGzipBytes: 0,
      editorJsGzipBytes: null,
      precacheRawBytes: 0,
      precacheEntryCount: 0,
      table: '',
    };
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as ViteManifest;
  if (!manifest['index.html']) {
    errors.push('Vite manifest is missing the "index.html" entry.');
  }

  const initialJsFiles = manifest['index.html']
    ? collectStaticJsFiles(manifest, 'index.html')
    : new Set<string>();

  let initialJsGzipBytes = 0;
  for (const relFile of initialJsFiles) {
    const raw = fs.readFileSync(path.join(distDir, relFile));
    initialJsGzipBytes += zlib.gzipSync(raw, { level: 9 }).byteLength;
  }

  if (initialJsGzipBytes > INITIAL_JS_GZIP_BUDGET_BYTES) {
    errors.push(
      `Initial library JS (${formatKb(initialJsGzipBytes)} gzip) exceeds budget of ${formatKb(INITIAL_JS_GZIP_BUDGET_BYTES)}.`,
    );
  }

  const editorKey = findEditorManifestKey(manifest);
  let editorJsGzipBytes: number | null = null;
  if (editorKey !== null) {
    const editorFiles = collectStaticJsFiles(manifest, editorKey);
    let sum = 0;
    for (const relFile of editorFiles) {
      if (initialJsFiles.has(relFile)) continue;
      const raw = fs.readFileSync(path.join(distDir, relFile));
      sum += zlib.gzipSync(raw, { level: 9 }).byteLength;
    }
    editorJsGzipBytes = sum;
    if (editorJsGzipBytes > EDITOR_JS_GZIP_BUDGET_BYTES) {
      errors.push(
        `Editor chunk JS (${formatKb(editorJsGzipBytes)} gzip) exceeds budget of ${formatKb(EDITOR_JS_GZIP_BUDGET_BYTES)}.`,
      );
    }
  }

  const swSource = fs.readFileSync(swPath, 'utf-8');
  const precacheUrls = extractPrecacheUrlsFromSw(swSource);
  if (precacheUrls.length === 0) {
    errors.push('Service worker precache manifest in dist/sw.js is empty.');
  }

  let precacheRawBytes = 0;
  let hasIndexHtml = false;
  let hasPdfjsAsset = false;

  for (const rawUrl of precacheUrls) {
    const cleanUrl = (rawUrl.split('?')[0] ?? rawUrl).replace(/^\/+/, '');
    if (cleanUrl === 'index.html') {
      hasIndexHtml = true;
    }
    if (cleanUrl.startsWith('pdfjs/')) {
      hasPdfjsAsset = true;
    }
    if (
      cleanUrl === 'harness.html' ||
      cleanUrl.startsWith('models/') ||
      cleanUrl.startsWith('ort/') ||
      cleanUrl.includes('quickjs-eval')
    ) {
      errors.push(`Forbidden URL "${rawUrl}" found in Workbox precache manifest.`);
    }

    const diskPath = path.join(distDir, cleanUrl);
    if (!fs.existsSync(diskPath)) {
      errors.push(`Precache entry "${rawUrl}" does not exist on disk at "${diskPath}".`);
      continue;
    }
    precacheRawBytes += fs.statSync(diskPath).size;
  }

  if (!hasIndexHtml) {
    errors.push('Workbox precache manifest is missing "index.html".');
  }
  if (!hasPdfjsAsset) {
    errors.push('Workbox precache manifest is missing "/pdfjs/*" assets (ADR-0005 §2).');
  }
  if (precacheRawBytes > PRECACHE_RAW_BUDGET_BYTES) {
    errors.push(
      `Precache raw total (${formatMb(precacheRawBytes)}) exceeds budget of ${formatMb(PRECACHE_RAW_BUDGET_BYTES)}.`,
    );
  }

  const rows: (readonly [string, string, string, string])[] = [
    [
      'Initial JS (library entry, gzip)',
      formatKb(initialJsGzipBytes),
      `<= ${formatKb(INITIAL_JS_GZIP_BUDGET_BYTES)}`,
      initialJsGzipBytes <= INITIAL_JS_GZIP_BUDGET_BYTES ? 'PASS' : 'FAIL',
    ],
    [
      'Editor chunk JS (gzip)',
      editorJsGzipBytes === null ? 'not built yet' : formatKb(editorJsGzipBytes),
      `<= ${formatKb(EDITOR_JS_GZIP_BUDGET_BYTES)}`,
      editorJsGzipBytes === null
        ? 'N/A (not built yet)'
        : editorJsGzipBytes <= EDITOR_JS_GZIP_BUDGET_BYTES
          ? 'PASS'
          : 'FAIL',
    ],
    [
      `Precache raw total (${String(precacheUrls.length)} files)`,
      formatMb(precacheRawBytes),
      `<= ${formatMb(PRECACHE_RAW_BUDGET_BYTES)}`,
      precacheRawBytes <= PRECACHE_RAW_BUDGET_BYTES && hasIndexHtml && hasPdfjsAsset
        ? 'PASS'
        : 'FAIL',
    ],
  ];

  const colWidths = [36, 18, 16, 20] as const;
  const pad = (val: string, w: number): string => val.padEnd(w, ' ');
  const sep = '-'.repeat(colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + 9);
  const tableLines = [
    sep,
    `${pad('Budget Metric', colWidths[0])} | ${pad('Measured', colWidths[1])} | ${pad('Limit', colWidths[2])} | ${pad('Status', colWidths[3])}`,
    sep,
    ...rows.map(
      ([m, val, lim, st]) =>
        `${pad(m, colWidths[0])} | ${pad(val, colWidths[1])} | ${pad(lim, colWidths[2])} | ${pad(st, colWidths[3])}`,
    ),
    sep,
  ];

  return {
    ok: errors.length === 0,
    errors,
    initialJsGzipBytes,
    editorJsGzipBytes,
    precacheRawBytes,
    precacheEntryCount: precacheUrls.length,
    table: tableLines.join('\n'),
  };
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_DIST_DIR;
  const result = checkBundleBudgets(targetDir);
  if (result.table) {
    process.stdout.write(`${result.table}\n`);
  }
  if (!result.ok) {
    process.stderr.write('check:bundle FAILED:\n');
    for (const err of result.errors) {
      process.stderr.write(`  - ${err}\n`);
    }
    process.exit(1);
  }
}
