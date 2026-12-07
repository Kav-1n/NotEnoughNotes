import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const EXCEPTIONS_PATH = path.join(SCRIPT_DIR, 'licence-exceptions.json');

/**
 * Runtime licence allowlist from ADR-0007 §8.
 */
export const RUNTIME_ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'CC0-1.0',
  'Unlicense',
  'BlueOak-1.0.0',
  'OFL-1.1',
  'Python-2.0',
  'Zlib',
]);

/**
 * Dev-only licence allowlist = runtime allowlist + MPL-2.0 (`@axe-core/playwright`, ADR-0007 §8).
 */
export const DEV_ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  ...RUNTIME_ALLOWED_LICENSES,
  'MPL-2.0',
]);

/**
 * Licences that may never be approved even via dev exceptions (ADR-0005 §10 & ADR-0007 §8).
 */
export const FORBIDDEN_LICENSE_PREFIXES = [
  'AGPL',
  'GPL',
  'LGPL',
  'SSPL',
  'BUSL',
  'CC-BY-SA',
] as const;

/**
 * Singleton packages that must never have more than one installed version (ADR-0005 §1, ADR-0007 §8).
 */
export const SINGLETON_PACKAGES = [
  'yjs',
  'prosemirror-model',
  'prosemirror-state',
  'prosemirror-view',
  'prosemirror-transform',
] as const;

/**
 * Packages explicitly excluded by ADR-0005 §1, §10.
 */
export const EXCLUDED_PACKAGES: ReadonlySet<string> = new Set([
  'mupdf',
  'tldraw',
  'texify',
  'myscript',
  'lamejs',
  'waveform-data',
  'lunr',
  '@huggingface/transformers',
  'y-prosemirror',
  'y-indexeddb',
  '@tiptap/react',
  '@tiptap/extension-collaboration',
  'happy-dom',
  'eslint-plugin-jsx-a11y',
  '@types/rbush',
]);

export interface LicenceExceptionEntry {
  readonly pkg: string; // exact `name@version`
  readonly license: string;
  readonly reason: string;
  readonly approvedDate: string;
}

interface LicenceExceptionsFile {
  readonly exceptions: readonly LicenceExceptionEntry[];
}

type SpdxToken =
  | { readonly kind: 'lparen' }
  | { readonly kind: 'rparen' }
  | { readonly kind: 'and' }
  | { readonly kind: 'or' }
  | { readonly kind: 'id'; readonly value: string };

function tokenizeSpdx(expression: string): SpdxToken[] {
  const trimmed = expression.trim();
  if (trimmed === '') {
    throw new Error('Empty SPDX licence expression.');
  }

  const tokens: SpdxToken[] = [];
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === undefined || /\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i++;
      continue;
    }
    let end = i;
    while (end < trimmed.length && !/[\s()]/.test(trimmed[end] ?? '')) {
      end++;
    }
    const word = trimmed.slice(i, end);
    const upper = word.toUpperCase();
    if (upper === 'AND') {
      tokens.push({ kind: 'and' });
    } else if (upper === 'OR') {
      tokens.push({ kind: 'or' });
    } else if (upper === 'WITH') {
      i = end;
      while (i < trimmed.length && /\s/.test(trimmed[i] ?? '')) i++;
      let excEnd = i;
      while (excEnd < trimmed.length && !/[\s()]/.test(trimmed[excEnd] ?? '')) excEnd++;
      const exc = trimmed.slice(i, excEnd);
      const prev = tokens.pop();
      if (prev?.kind !== 'id' || !exc) {
        throw new Error(`Malformed SPDX WITH clause in "${expression}".`);
      }
      tokens.push({ kind: 'id', value: `${prev.value} WITH ${exc}` });
      i = excEnd;
      continue;
    } else {
      tokens.push({ kind: 'id', value: word });
    }
    i = end;
  }
  return tokens;
}

export function isNeverAllowedLicenseId(id: string): boolean {
  const upper = id.toUpperCase();
  return FORBIDDEN_LICENSE_PREFIXES.some(
    (prefix) =>
      upper === prefix || upper.startsWith(`${prefix}-`) || upper.startsWith(`${prefix} `),
  );
}

/**
 * Evaluates an SPDX licence expression against an allowlist:
 * - Every operand of `AND` must be allowed (`&&`).
 * - At least one operand of `OR` must be allowed (`||`).
 * - Parentheses and standard precedence (`AND` binds tighter than `OR`) are respected.
 */
export function evaluateSpdxExpression(
  expression: string,
  allowedLicenses: ReadonlySet<string>,
): boolean {
  let tokens: SpdxToken[];
  try {
    tokens = tokenizeSpdx(expression);
  } catch {
    return false;
  }
  let pos = 0;

  function parseOr(): boolean {
    let left = parseAnd();
    while (pos < tokens.length && tokens[pos]?.kind === 'or') {
      pos++;
      const right = parseAnd();
      left = left || right;
    }
    return left;
  }

  function parseAnd(): boolean {
    let left = parsePrimary();
    while (pos < tokens.length && tokens[pos]?.kind === 'and') {
      pos++;
      const right = parsePrimary();
      left = left && right;
    }
    return left;
  }

  function parsePrimary(): boolean {
    const tok = tokens[pos];
    if (!tok) {
      throw new Error('Unexpected end of SPDX expression.');
    }
    if (tok.kind === 'lparen') {
      pos++;
      const inner = parseOr();
      if (tokens[pos]?.kind !== 'rparen') {
        throw new Error('Unclosed parenthesis in SPDX expression.');
      }
      pos++;
      return inner;
    }
    if (tok.kind === 'id') {
      pos++;
      if (isNeverAllowedLicenseId(tok.value)) {
        return false;
      }
      return allowedLicenses.has(tok.value);
    }
    throw new Error(`Unexpected token "${tok.kind}" in SPDX expression.`);
  }

  try {
    const result = parseOr();
    if (pos !== tokens.length) {
      return false;
    }
    return result;
  } catch {
    return false;
  }
}

export interface InstalledPackageInfo {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly isRuntime: boolean;
}

export interface DepsAuditResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly singletonVersions: Readonly<Record<string, readonly string[]>>;
}

export function auditDependencies(
  packages: readonly InstalledPackageInfo[],
  exceptions: readonly LicenceExceptionEntry[] = [],
): DepsAuditResult {
  const errors: string[] = [];
  const exceptionMap = new Map<string, LicenceExceptionEntry>();

  for (const ex of exceptions) {
    if (!ex.pkg.includes('@') || !ex.reason.trim() || !ex.approvedDate.trim()) {
      errors.push(
        `Invalid entry in scripts/licence-exceptions.json for "${ex.pkg}": requires exact name@version, license, reason, and approvedDate.`,
      );
      continue;
    }
    if (isNeverAllowedLicenseId(ex.license)) {
      errors.push(
        `Forbidden copyleft/source-available licence "${ex.license}" on "${ex.pkg}" may never be exempted.`,
      );
      continue;
    }
    exceptionMap.set(ex.pkg, ex);
  }

  const versionsByName = new Map<string, Set<string>>();

  for (const pkg of packages) {
    const id = `${pkg.name}@${pkg.version}`;
    const verSet = versionsByName.get(pkg.name) ?? new Set<string>();
    verSet.add(pkg.version);
    versionsByName.set(pkg.name, verSet);

    if (EXCLUDED_PACKAGES.has(pkg.name) || pkg.name.startsWith('@tldraw/')) {
      errors.push(`${id}: package is on the ADR-0005 §10 exclusion list.`);
    }

    if (!pkg.license || pkg.license === 'UNLICENSED' || pkg.license === 'UNKNOWN') {
      errors.push(`${id}: missing or unknown licence "${pkg.license || 'UNKNOWN'}".`);
      continue;
    }

    if (pkg.isRuntime) {
      if (!evaluateSpdxExpression(pkg.license, RUNTIME_ALLOWED_LICENSES)) {
        errors.push(
          `${id} (runtime): licence "${pkg.license}" is not on the ADR-0007 §8 runtime allowlist.`,
        );
      }
    } else {
      if (!evaluateSpdxExpression(pkg.license, DEV_ALLOWED_LICENSES)) {
        const ex = exceptionMap.get(id);
        if (ex?.license !== pkg.license) {
          errors.push(
            `${id} (dev): licence "${pkg.license}" is not on the ADR-0007 §8 allowlist (and has no matching entry in scripts/licence-exceptions.json).`,
          );
        }
      }
    }
  }

  const singletonVersions: Record<string, readonly string[]> = {};
  for (const singleton of SINGLETON_PACKAGES) {
    const versions = [...(versionsByName.get(singleton) ?? new Set<string>())].sort();
    singletonVersions[singleton] = versions;
    if (versions.length > 1) {
      errors.push(
        `Singleton violation for "${singleton}": multiple versions installed (${versions.join(', ')}) (ADR-0005 §1, ADR-0007 §8).`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    singletonVersions,
  };
}

interface NpmLsNode {
  version?: string;
  dependencies?: Record<string, NpmLsNode>;
}

function runNpmLsJson(extraArgs: readonly string[]): NpmLsNode {
  const npmCli = path.join(
    path.dirname(process.execPath),
    'node_modules',
    'npm',
    'bin',
    'npm-cli.js',
  );
  const res = spawnSync(process.execPath, [npmCli, 'ls', '--all', '--json', ...extraArgs], {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`\`npm ls ${extraArgs.join(' ')}\` failed:\n${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as NpmLsNode;
}

function extractLicenseFromPackageJson(pkgJsonPath: string): string {
  const raw = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
    license?: unknown;
    licenses?: unknown;
  };
  if (typeof raw.license === 'string' && raw.license.trim() !== '') {
    return raw.license.trim();
  }
  if (typeof raw.license === 'object' && raw.license !== null && 'type' in raw.license) {
    return String(raw.license.type).trim();
  }
  if (Array.isArray(raw.licenses) && raw.licenses.length > 0) {
    const types = raw.licenses
      .map((item) =>
        typeof item === 'string'
          ? item
          : typeof item === 'object' && item !== null && 'type' in item
            ? String((item as { type: unknown }).type)
            : '',
      )
      .filter(Boolean);
    if (types.length === 1) return types[0] ?? 'UNKNOWN';
    if (types.length > 1) return `(${types.join(' OR ')})`;
  }
  return 'UNKNOWN';
}

function indexNodeModulesPackages(
  nodeModulesDir: string,
  out = new Map<string, string>(),
): Map<string, string> {
  if (!fs.existsSync(nodeModulesDir)) {
    return out;
  }
  for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue;
    }
    const fullEntry = path.join(nodeModulesDir, entry.name);
    if (entry.name.startsWith('@')) {
      for (const scoped of fs.readdirSync(fullEntry, { withFileTypes: true })) {
        if (!scoped.isDirectory()) continue;
        const pkgDir = path.join(fullEntry, scoped.name);
        const pkgJson = path.join(pkgDir, 'package.json');
        if (fs.existsSync(pkgJson)) {
          const parsed = JSON.parse(fs.readFileSync(pkgJson, 'utf-8')) as {
            name?: string;
            version?: string;
          };
          if (parsed.name && parsed.version) {
            out.set(`${parsed.name}@${parsed.version}`, pkgJson);
          }
        }
        indexNodeModulesPackages(path.join(pkgDir, 'node_modules'), out);
      }
      continue;
    }

    const pkgJson = path.join(fullEntry, 'package.json');
    if (fs.existsSync(pkgJson)) {
      const parsed = JSON.parse(fs.readFileSync(pkgJson, 'utf-8')) as {
        name?: string;
        version?: string;
      };
      if (parsed.name && parsed.version) {
        out.set(`${parsed.name}@${parsed.version}`, pkgJson);
      }
    }
    indexNodeModulesPackages(path.join(fullEntry, 'node_modules'), out);
  }
  return out;
}

function walkNpmTree(node: NpmLsNode, out: Map<string, { name: string; version: string }>): void {
  if (!node.dependencies) return;
  for (const [depName, child] of Object.entries(node.dependencies)) {
    if (child.version) {
      const key = `${depName}@${child.version}`;
      if (!out.has(key)) {
        out.set(key, { name: depName, version: child.version });
      }
    }
    walkNpmTree(child, out);
  }
}

function runCli(): void {
  const pkgJsonIndex = indexNodeModulesPackages(path.join(ROOT_DIR, 'node_modules'));
  const allTree = runNpmLsJson([]);
  const prodTree = runNpmLsJson(['--omit=dev']);

  const allMap = new Map<string, { name: string; version: string }>();
  const prodMap = new Map<string, { name: string; version: string }>();
  walkNpmTree(allTree, allMap);
  walkNpmTree(prodTree, prodMap);

  const packages: InstalledPackageInfo[] = [];
  for (const [key, info] of allMap.entries()) {
    const pkgJsonPath = pkgJsonIndex.get(key);
    const license =
      pkgJsonPath && fs.existsSync(pkgJsonPath)
        ? extractLicenseFromPackageJson(pkgJsonPath)
        : 'UNKNOWN';
    packages.push({
      name: info.name,
      version: info.version,
      license,
      isRuntime: prodMap.has(key),
    });
  }

  const exceptionsFile = JSON.parse(
    fs.readFileSync(EXCEPTIONS_PATH, 'utf-8'),
  ) as LicenceExceptionsFile;

  const result = auditDependencies(packages, exceptionsFile.exceptions);
  if (!result.ok) {
    process.stderr.write('check:deps FAILED:\n');
    for (const err of result.errors) {
      process.stderr.write(`  - ${err}\n`);
    }
    process.exit(1);
  }

  const singletonSummary = Object.entries(result.singletonVersions)
    .map(([name, vers]) => `${name}@${vers[0] ?? 'none'}`)
    .join(', ');

  process.stdout.write(
    `check:deps passed (${String(packages.length)} packages verified, ${String(prodMap.size)} runtime; singletons: ${singletonSummary}).\n`,
  );
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  runCli();
}
