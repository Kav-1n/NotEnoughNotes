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

// region S1: licence-notice parity (PRD §10, ADR-0007 §8, B13 `licenses.json`)
export interface LicenceNoticePackage {
  readonly name: string;
  readonly version: string;
  readonly license: string;
}

/**
 * An npm row of `THIRD_PARTY_LICENSES.md` (§1 runtime packages, §2 fonts): the first cell is exactly one backticked
 * package name and the second exactly one backticked version. Asset rows (§3 to §5) start with prose, so they never
 * match.
 */
const NOTICE_ROW_RE =
  /^\|[ \t]*`((?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*)`[ \t]*\|[ \t]*`([^`|\r\n]+)`[ \t]*\|[ \t]*([^|\r\n]*?)[ \t]*\|/gm;

/** The npm package rows of `THIRD_PARTY_LICENSES.md`, in file order. */
export function parseLicenceNoticeRows(markdown: string): LicenceNoticePackage[] {
  return [...markdown.matchAll(NOTICE_ROW_RE)].map((m) => ({
    name: m[1] ?? '',
    version: m[2] ?? '',
    license: m[3] ?? '',
  }));
}

export interface LicenceNoticeInputs {
  /** `package.json` `dependencies`, each with its installed version and `license` field. */
  readonly directProduction: readonly LicenceNoticePackage[];
  /** The text of `THIRD_PARTY_LICENSES.md`. */
  readonly noticesMarkdown: string;
  /** The parsed `src/app/settings/licenses.json` (B13's in-app licence list). */
  readonly licensesJson: unknown;
  /** The parsed `scripts/models.lock.json` (B10's opt-in model and ONNX Runtime pin). */
  readonly modelsLock: unknown;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function licensesJsonPackages(licensesJson: unknown): LicenceNoticePackage[] | null {
  const packages = asRecord(licensesJson)?.packages;
  if (!Array.isArray(packages)) return null;
  const out: LicenceNoticePackage[] = [];
  for (const entry of packages) {
    const rec = asRecord(entry);
    const name = asString(rec?.name);
    const version = asString(rec?.version);
    const license = asString(rec?.license);
    if (name === null || version === null || license === null) return null;
    out.push({ name, version, license });
  }
  return out;
}

/**
 * The two `THIRD_PARTY_LICENSES.md` §4 vendored notices that `scripts/gen-licenses.ts` (`VENDORED_RECORDS`) adds to
 * `licenses.json`; neither comes from the lockfile, so only this list notices when one goes missing (S1 nit 4).
 */
const VENDORED_NOTICE_NAMES: readonly string[] = [
  'perfect-freehand (vendored)',
  'fdlibm k_sin / k_cos (vendored)',
];

/**
 * S1 nit 4: every `licenses.json` package names, through its `textKey`, an own non-empty entry of `texts` (the text
 * Settings → Licences shows), and both §4 vendored notices are listed. Call only on a well-formed package list.
 */
function auditLicenceTexts(
  licensesJson: unknown,
  inApp: readonly LicenceNoticePackage[],
): string[] {
  const errors: string[] = [];
  const json = asRecord(licensesJson);
  const texts = asRecord(json?.texts);
  const packages: readonly unknown[] = Array.isArray(json?.packages) ? json.packages : [];
  for (const entry of packages) {
    const rec = asRecord(entry);
    const key = asString(rec?.textKey);
    const text = key !== null && texts !== null && Object.hasOwn(texts, key) ? texts[key] : null;
    if (typeof text !== 'string' || text.trim().length === 0) {
      errors.push(
        `src/app/settings/licenses.json: "${String(rec?.name)}@${String(rec?.version)}" has textKey "${String(rec?.textKey)}", which names no licence text; run \`npm run gen:licenses\` (S1).`,
      );
    }
  }
  const names = new Set(inApp.map((p) => p.name));
  for (const name of VENDORED_NOTICE_NAMES) {
    if (!names.has(name)) {
      errors.push(
        `src/app/settings/licenses.json lacks the THIRD_PARTY_LICENSES.md §4 vendored notice "${name}"; run \`npm run gen:licenses\` (S1).`,
      );
    }
  }
  return errors;
}

/** Checks the `THIRD_PARTY_LICENSES.md` §5 notice for the opt-in model and ONNX Runtime files. */
function auditModelNotice(markdown: string, modelsLock: unknown): string[] {
  const lock = asRecord(modelsLock);
  const model = asRecord(lock?.model);
  const ort = asRecord(lock?.ort);
  const repo = asString(model?.repo);
  const revision = asString(model?.revision);
  const ortVersion = asString(ort?.version);
  if (model === null || ort === null || repo === null || revision === null || ortVersion === null) {
    return ['scripts/models.lock.json: missing model.repo, model.revision or ort.version (S1).'];
  }
  const errors: string[] = [];
  const files = [
    ...(Array.isArray(model.files) ? model.files : []).map((f) => asString(asRecord(f)?.path)),
    ...(Array.isArray(ort.files) ? ort.files : []).map((f) => asString(asRecord(f)?.name)),
  ];
  const needles = [repo, revision, `\`${ortVersion}\``, ...files];
  for (const needle of needles) {
    if (needle === null) {
      errors.push(
        'scripts/models.lock.json: a model or ONNX Runtime file has no path or name (S1).',
      );
    } else if (!markdown.includes(needle)) {
      errors.push(
        `THIRD_PARTY_LICENSES.md §5 does not name "${needle}" from scripts/models.lock.json (S1, ADR-0005 §6).`,
      );
    }
  }
  const licences = [
    model.license,
    ort.license,
    ...[model.files, ort.files].flatMap((list) =>
      (Array.isArray(list) ? list : []).map((f) => asRecord(f)?.license),
    ),
  ];
  for (const license of licences) {
    const id = asString(license);
    if (id === null || !evaluateSpdxExpression(id, RUNTIME_ALLOWED_LICENSES)) {
      errors.push(
        `scripts/models.lock.json: licence "${String(license)}" is not on the ADR-0007 §8 runtime allowlist (S1).`,
      );
    }
  }
  return errors;
}

/**
 * S1 (PRD §10, ADR-0007 §8): the licence notices match what ships. Every direct production dependency has exactly one
 * npm row in `THIRD_PARTY_LICENSES.md` with its installed version and licence; every npm row names a direct
 * production dependency (no stale rows); every row's package, version and licence appear in B13's
 * `src/app/settings/licenses.json` (the in-app list, which `npm run gen:licenses` regenerates from the lockfile), whose
 * every package resolves to a non-empty licence text and which keeps both §4 vendored notices; and
 * the §5 opt-in model notice names the repo, revision, files and ONNX Runtime version pinned in
 * `scripts/models.lock.json`, all under allowlisted licences.
 */
export function auditLicenceNotices(inputs: LicenceNoticeInputs): string[] {
  const errors: string[] = [];
  const rows = parseLicenceNoticeRows(inputs.noticesMarkdown);
  const rowsByName = new Map<string, LicenceNoticePackage[]>();
  for (const row of rows) rowsByName.set(row.name, [...(rowsByName.get(row.name) ?? []), row]);
  const direct = new Map(inputs.directProduction.map((p) => [p.name, p]));

  for (const dep of inputs.directProduction) {
    const found = rowsByName.get(dep.name) ?? [];
    if (found.length === 0) {
      errors.push(
        `THIRD_PARTY_LICENSES.md has no row for the production dependency "${dep.name}@${dep.version}" (S1, ADR-0007 §8).`,
      );
      continue;
    }
    for (const row of found) {
      if (row.version !== dep.version) {
        errors.push(
          `THIRD_PARTY_LICENSES.md lists "${dep.name}" at ${row.version}, but ${dep.version} is installed (S1).`,
        );
      }
      if (row.license !== dep.license) {
        errors.push(
          `THIRD_PARTY_LICENSES.md lists "${dep.name}" under "${row.license}", but its package.json says "${dep.license}" (S1).`,
        );
      }
    }
  }
  for (const [name, found] of rowsByName) {
    if (found.length > 1) {
      errors.push(`THIRD_PARTY_LICENSES.md has ${String(found.length)} rows for "${name}" (S1).`);
    }
    if (!direct.has(name)) {
      errors.push(
        `THIRD_PARTY_LICENSES.md has a row for "${name}", which is not a production dependency in package.json (S1).`,
      );
    }
  }

  const inApp = licensesJsonPackages(inputs.licensesJson);
  if (inApp === null) {
    errors.push(
      'src/app/settings/licenses.json: not a { packages: [{ name, version, license }] } list; run `npm run gen:licenses` (S1).',
    );
  } else {
    const inAppIds = new Set(inApp.map((p) => `${p.name}@${p.version}\u0000${p.license}`));
    for (const row of rows) {
      if (!inAppIds.has(`${row.name}@${row.version}\u0000${row.license}`)) {
        errors.push(
          `src/app/settings/licenses.json lacks "${row.name}@${row.version}" (${row.license}) from THIRD_PARTY_LICENSES.md; run \`npm run gen:licenses\` (S1).`,
        );
      }
    }
    errors.push(...auditLicenceTexts(inputs.licensesJson, inApp));
  }

  errors.push(...auditModelNotice(inputs.noticesMarkdown, inputs.modelsLock));
  return errors;
}

/** Reads the inputs of {@link auditLicenceNotices} from the repository and its installed `node_modules`. */
export function loadLicenceNoticeInputs(rootDir: string = ROOT_DIR): LicenceNoticeInputs {
  const readJson = (rel: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(rootDir, rel), 'utf-8')) as unknown;
  const dependencies = asRecord(asRecord(readJson('package.json'))?.dependencies) ?? {};
  const directProduction = Object.keys(dependencies)
    .sort()
    .map((name) => {
      const pkgJsonPath = path.join(rootDir, 'node_modules', name, 'package.json');
      if (!fs.existsSync(pkgJsonPath)) return { name, version: 'MISSING', license: 'UNKNOWN' };
      const installed = asRecord(JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as unknown);
      return {
        name,
        version: asString(installed?.version) ?? 'UNKNOWN',
        license: extractLicenseFromPackageJson(pkgJsonPath),
      };
    });
  return {
    directProduction,
    noticesMarkdown: fs.readFileSync(path.join(rootDir, 'THIRD_PARTY_LICENSES.md'), 'utf-8'),
    licensesJson: readJson(path.join('src', 'app', 'settings', 'licenses.json')),
    modelsLock: readJson(path.join('scripts', 'models.lock.json')),
  };
}
// endregion S1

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
  const noticeInputs = loadLicenceNoticeInputs(ROOT_DIR); // S1
  const noticeErrors = auditLicenceNotices(noticeInputs); // S1
  for (const warn of result.warnings) {
    process.stderr.write(`WARN: ${warn}\n`);
  }
  if (!result.ok || noticeErrors.length > 0) {
    process.stderr.write('check:deps FAILED:\n');
    for (const err of [...result.errors, ...noticeErrors]) {
      process.stderr.write(`  - ${err}\n`);
    }
    process.exit(1);
  }

  const singletonSummary = Object.entries(result.singletonVersions)
    .map(([name, vers]) => `${name}@${vers[0] ?? 'none'}`)
    .join(', ');

  process.stdout.write(
    `check:deps passed (${String(packages.length)} packages verified, ${String(prodMap.size)} runtime; singletons: ${singletonSummary}; licence notices match for ${String(noticeInputs.directProduction.length)} direct production dependencies).\n`,
  );
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  runCli();
}
