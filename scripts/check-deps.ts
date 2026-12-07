import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXCLUDED_EXACT_PACKAGES, isExcludedPackage } from './excluded-packages.js';
import { resolveNpmInvocation } from './npm.ts';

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
 * Normalised licence families that may never be approved even via dev exceptions (ADR-0005 §10 & ADR-0007 §8).
 */
export const FORBIDDEN_LICENSE_FAMILIES: ReadonlySet<string> = new Set([
  'AGPL',
  'GPL',
  'LGPL',
  'SSPL',
  'BUSL',
  'CC-BY-SA',
]);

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
 * Re-exported from the shared `scripts/excluded-packages.js` module (ADR-0005 §1, §10).
 */
export const EXCLUDED_PACKAGES: ReadonlySet<string> = EXCLUDED_EXACT_PACKAGES;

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

/**
 * Normalises a licence identifier to its canonical uppercase family:
 * case-insensitive, `WITH ...` exception stripped, `+`/`-only`/`-or-later` suffixes stripped,
 * and version suffixes (`v3`, `-3.0`, `-2.1`, `-4.0`, etc.) stripped.
 */
export function normalizeLicenseFamily(id: string): string {
  const withoutWith = (id.split(/\s+WITH\s+/i)[0] ?? id).trim().toUpperCase();
  const withoutGnu = withoutWith.replace(/^GNU[- ]+/g, '');
  const withoutRangeSuffix = withoutGnu.replace(/(?:\+|-OR-LATER|-ONLY)+$/g, '');
  return withoutRangeSuffix.replace(/(?:[- ]?V?\d+(?:\.\d+)*)+$/g, '');
}

export function isNeverAllowedLicenseId(id: string): boolean {
  const family = normalizeLicenseFamily(id);
  return FORBIDDEN_LICENSE_FAMILIES.has(family);
}

function expressionContainsNeverAllowed(expression: string): boolean {
  try {
    const tokens = tokenizeSpdx(expression);
    return tokens.some((tok) => tok.kind === 'id' && isNeverAllowedLicenseId(tok.value));
  } catch {
    return true;
  }
}

const NPM_PACKAGE_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const EXACT_SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Validates that an exception package key is `name@exact-version` (scoped names included).
 */
export function isValidExactPackageKey(pkg: string): boolean {
  const atIdx = pkg.lastIndexOf('@');
  if (atIdx <= 0) {
    return false;
  }
  const name = pkg.slice(0, atIdx);
  const version = pkg.slice(atIdx + 1);
  return NPM_PACKAGE_NAME_RE.test(name) && EXACT_SEMVER_RE.test(version);
}

export function getLocalIsoDate(now: Date = new Date()): string {
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates that `approvedDate` is a real calendar `YYYY-MM-DD` date not after `todayIso`.
 */
export function isValidApprovedDate(
  dateStr: string,
  todayIso: string = getLocalIsoDate(),
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const parts = dateStr.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== dateStr) {
    return false;
  }
  return dateStr <= todayIso;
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
  readonly warnings: readonly string[];
  readonly singletonVersions: Readonly<Record<string, readonly string[]>>;
}

export function auditDependencies(
  packages: readonly InstalledPackageInfo[],
  exceptions: readonly LicenceExceptionEntry[] = [],
  todayIso: string = getLocalIsoDate(),
): DepsAuditResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const exceptionMap = new Map<string, LicenceExceptionEntry>();

  for (const ex of exceptions) {
    if (!isValidExactPackageKey(ex.pkg)) {
      errors.push(
        `Invalid package key "${ex.pkg}" in scripts/licence-exceptions.json: must be exact "name@version" (scoped names included).`,
      );
      continue;
    }
    if (!ex.license.trim() || !ex.reason.trim()) {
      errors.push(
        `Invalid entry in scripts/licence-exceptions.json for "${ex.pkg}": requires non-empty license and reason.`,
      );
      continue;
    }
    if (!isValidApprovedDate(ex.approvedDate, todayIso)) {
      errors.push(
        `Invalid approvedDate "${ex.approvedDate}" for "${ex.pkg}" in scripts/licence-exceptions.json: must be an ISO YYYY-MM-DD date not in the future.`,
      );
      continue;
    }
    if (
      isNeverAllowedLicenseId(ex.license) ||
      expressionContainsNeverAllowed(ex.license) ||
      ex.license.trim().toUpperCase() === 'UNKNOWN' ||
      ex.license.trim().toUpperCase() === 'UNLICENSED'
    ) {
      errors.push(
        `Forbidden copyleft/source-available licence "${ex.license}" on "${ex.pkg}" may never be exempted.`,
      );
      continue;
    }
    exceptionMap.set(ex.pkg, ex);
  }

  const versionsByName = new Map<string, Set<string>>();
  const installedIds = new Set<string>();

  for (const pkg of packages) {
    const id = `${pkg.name}@${pkg.version}`;
    installedIds.add(id);
    const verSet = versionsByName.get(pkg.name) ?? new Set<string>();
    verSet.add(pkg.version);
    versionsByName.set(pkg.name, verSet);

    if (isExcludedPackage(pkg.name)) {
      errors.push(`${id}: package is on the ADR-0005 §10 exclusion list.`);
    }

    if (!pkg.license || pkg.license === 'UNLICENSED' || pkg.license === 'UNKNOWN') {
      errors.push(`${id}: missing or unknown licence "${pkg.license || 'UNKNOWN'}".`);
      continue;
    }

    if (pkg.isRuntime) {
      if (exceptionMap.has(id)) {
        errors.push(
          `${id} (runtime): runtime packages may never be exempted in scripts/licence-exceptions.json (ADR-0007 §8).`,
        );
      }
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

  for (const pkgKey of exceptionMap.keys()) {
    if (!installedIds.has(pkgKey)) {
      warnings.push(
        `Stale licence exception "${pkgKey}" in scripts/licence-exceptions.json matches no installed package.`,
      );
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
    warnings,
    singletonVersions,
  };
}

interface NpmLsNode {
  version?: string;
  dependencies?: Record<string, NpmLsNode>;
}

function runNpmLsJson(extraArgs: readonly string[]): NpmLsNode {
  const npm = resolveNpmInvocation(['ls', '--all', '--json', ...extraArgs]);
  const res = spawnSync(npm.command, npm.args, {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
    shell: npm.shell,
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
  for (const warn of result.warnings) {
    process.stderr.write(`WARN: ${warn}\n`);
  }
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
