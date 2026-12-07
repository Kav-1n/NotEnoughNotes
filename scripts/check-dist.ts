import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CSP_POLICY } from './csp.ts';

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

/**
 * Scans a text asset in `dist/` for forbidden test hooks and leaked OAuth/API secrets.
 */
export function scanTextForForbiddenTokens(relPath: string, content: string): string[] {
  const errors: string[] = [];
  if (/\b__nen\b/.test(content)) {
    errors.push(`${relPath}: contains forbidden E2E test hook identifier "__nen".`);
  }
  if (content.includes('GOCSPX-')) {
    errors.push(`${relPath}: contains forbidden Google OAuth secret prefix "GOCSPX-".`);
  }
  if (/client_secret/i.test(content)) {
    errors.push(`${relPath}: contains forbidden "client_secret" token.`);
  }
  return errors;
}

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
  const htmlFilesChecked: string[] = [];

  for (const required of ['index.html', 'manifest.webmanifest', 'sw.js']) {
    if (!allFiles.includes(required)) {
      errors.push(`Missing required production artifact "${required}" in dist/.`);
    }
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
