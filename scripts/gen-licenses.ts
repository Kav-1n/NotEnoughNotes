import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'src', 'app', 'settings', 'licenses.json');

export const MAX_LICENSES_JSON_BYTES = 200 * 1024;

interface LockPackage {
  readonly version?: string;
  readonly dev?: boolean;
  readonly optional?: boolean;
  readonly devOptional?: boolean;
  readonly license?: string;
}

interface PackageLockJson {
  readonly packages?: Readonly<Record<string, LockPackage>>;
}

interface LicenceExceptionEntry {
  readonly pkg: string;
  readonly license: string;
  readonly reason: string;
}

interface LicenceExceptionsFile {
  readonly exceptions?: readonly LicenceExceptionEntry[];
}

export interface LicensePackageEntry {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly textKey: string;
}

export interface LicensesBundle {
  readonly generatedFrom: string;
  readonly packages: readonly LicensePackageEntry[];
  readonly texts: Readonly<Record<string, string>>;
}

interface RawLicenseRecord {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly text: string;
}

const LICENSE_FILE_CANDIDATES = [
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'LICENSE.MIT',
  'LICENCE',
  'LICENCE.md',
  'LICENCE.txt',
  'COPYING',
  'NOTICE',
] as const;

const VENDORED_RECORDS: readonly RawLicenseRecord[] = [
  {
    name: 'perfect-freehand (vendored)',
    version: '1.2.3',
    license: 'MIT',
    text:
      'MIT License\n\nCopyright (c) 2021 Stephen Ruiz Ltd\n\n' +
      'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\n' +
      'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\n' +
      'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
  },
  {
    name: 'fdlibm k_sin / k_cos (vendored)',
    version: 'FreeBSD 0dd5a56',
    license: 'SunPro',
    text:
      'Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.\n\n' +
      'Developed at SunPro, a Sun Microsystems, Inc. business.\n' +
      'Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is preserved.',
  },
];

function packageNameFromLockKey(lockKey: string): string | null {
  const idx = lockKey.lastIndexOf('node_modules/');
  if (idx < 0) return null;
  const name = lockKey.slice(idx + 'node_modules/'.length);
  return name.length > 0 ? name : null;
}

function readPackageLicenseField(pkgDir: string): string | null {
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {
      license?: string | { type?: string };
    };
    if (typeof parsed.license === 'string' && parsed.license.trim().length > 0) {
      return parsed.license.trim();
    }
    if (
      parsed.license !== undefined &&
      typeof parsed.license === 'object' &&
      typeof parsed.license.type === 'string' &&
      parsed.license.type.trim().length > 0
    ) {
      return parsed.license.type.trim();
    }
  } catch {
    return null;
  }
  return null;
}

function readPackageLicenseText(pkgDir: string, fallbackLicense: string): string {
  for (const candidate of LICENSE_FILE_CANDIDATES) {
    const fullPath = path.join(pkgDir, candidate);
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const content = fs.readFileSync(fullPath, 'utf-8').replace(/\r\n/g, '\n').trim();
      if (content.length > 0) {
        return content;
      }
    }
  }
  return `Licensed under ${fallbackLicense}.`;
}

export function extractProductionPackagesFromLock(
  lock: PackageLockJson,
): readonly {
  readonly lockKey: string;
  readonly name: string;
  readonly version: string;
  readonly license: string;
}[] {
  const entries = lock.packages ?? {};
  const byId = new Map<
    string,
    {
      readonly lockKey: string;
      readonly name: string;
      readonly version: string;
      readonly license: string;
    }
  >();

  for (const [lockKey, pkg] of Object.entries(entries)) {
    if (lockKey === '') continue;
    if (pkg.dev === true || pkg.devOptional === true) continue;
    const name = packageNameFromLockKey(lockKey);
    const version = pkg.version;
    if (name === null || typeof version !== 'string' || version.length === 0) continue;
    const dedupeKey = `${name}@${version}`;
    if (!byId.has(dedupeKey)) {
      byId.set(dedupeKey, {
        lockKey,
        name,
        version,
        license:
          typeof pkg.license === 'string' && pkg.license.length > 0 ? pkg.license : 'UNKNOWN',
      });
    }
  }

  return [...byId.values()].sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name),
  );
}

export function buildLicensesBundle(repoRoot: string = REPO_ROOT): LicensesBundle {
  const lockPath = path.join(repoRoot, 'package-lock.json');
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf-8')) as PackageLockJson;
  const prodPackages = extractProductionPackagesFromLock(lock);

  const exceptionsPath = path.join(repoRoot, 'scripts', 'licence-exceptions.json');
  const exceptionsMap = new Map<string, string>();
  if (fs.existsSync(exceptionsPath)) {
    const parsed = JSON.parse(fs.readFileSync(exceptionsPath, 'utf-8')) as LicenceExceptionsFile;
    for (const exc of parsed.exceptions ?? []) {
      exceptionsMap.set(exc.pkg, exc.license);
    }
  }

  const rawRecords: RawLicenseRecord[] = [];

  for (const pkg of prodPackages) {
    const pkgDir = path.join(repoRoot, pkg.lockKey);
    const fromPkgJson = readPackageLicenseField(pkgDir);
    const fromException = exceptionsMap.get(`${pkg.name}@${pkg.version}`);
    const license =
      fromPkgJson ?? (pkg.license !== 'UNKNOWN' ? pkg.license : (fromException ?? 'UNKNOWN'));
    const text = readPackageLicenseText(pkgDir, license);
    rawRecords.push({
      name: pkg.name,
      version: pkg.version,
      license,
      text,
    });
  }

  for (const vendored of VENDORED_RECORDS) {
    rawRecords.push(vendored);
  }

  rawRecords.sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name),
  );

  // Deduplicate distinct licence texts so licenses.json stays compact (< 200 KB).
  const textToKey = new Map<string, string>();
  const texts: Record<string, string> = {};
  let nextTextId = 1;

  const packages: LicensePackageEntry[] = rawRecords.map((rec) => {
    let textKey = textToKey.get(rec.text);
    if (textKey === undefined) {
      textKey = `t${String(nextTextId++)}`;
      textToKey.set(rec.text, textKey);
      texts[textKey] = rec.text;
    }
    return {
      name: rec.name,
      version: rec.version,
      license: rec.license,
      textKey,
    };
  });

  return {
    generatedFrom: 'package-lock.json',
    packages,
    texts,
  };
}

export function writeLicensesBundle(
  repoRoot: string = REPO_ROOT,
  outPath: string = DEFAULT_OUT,
): { readonly bytes: number; readonly packageCount: number; readonly uniqueTextCount: number } {
  const bundle = buildLicensesBundle(repoRoot);
  const serialized = `${JSON.stringify(bundle, null, 2)}\n`;
  const bytes = Buffer.byteLength(serialized, 'utf-8');
  if (bytes > MAX_LICENSES_JSON_BYTES) {
    throw new Error(
      `Generated licenses.json is ${String(bytes)} bytes, exceeding the ${String(MAX_LICENSES_JSON_BYTES)} byte limit.`,
    );
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, serialized, 'utf-8');
  return {
    bytes,
    packageCount: bundle.packages.length,
    uniqueTextCount: Object.keys(bundle.texts).length,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  const result = writeLicensesBundle();
  process.stdout.write(
    `Generated src/app/settings/licenses.json (${String(result.packageCount)} packages, ${String(result.uniqueTextCount)} unique texts, ${(result.bytes / 1024).toFixed(1)} KB).\n`,
  );
}
