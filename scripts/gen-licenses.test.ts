import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  extractProductionPackagesFromLock,
  MAX_LICENSES_JSON_BYTES,
  type LicensesBundle,
} from './gen-licenses.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('[SET-2] scripts/gen-licenses.ts and checked-in licenses.json freshness', () => {
  it('extractProductionPackagesFromLock excludes dev-only packages and deduplicates versions', () => {
    const extracted = extractProductionPackagesFromLock({
      packages: {
        '': { version: '0.1.0' },
        'node_modules/react': { version: '19.3.1', license: 'MIT' },
        'node_modules/nested/node_modules/react': { version: '19.3.1', license: 'MIT' },
        'node_modules/vitest': { version: '5.1.2', dev: true, license: 'MIT' },
      },
    });
    expect(extracted).toEqual([
      { lockKey: 'node_modules/react', name: 'react', version: '19.3.1', license: 'MIT' },
    ]);
  });

  it('keeps src/app/settings/licenses.json fresh against package-lock.json and under 200 KB', () => {
    const licensesPath = path.join(REPO_ROOT, 'src', 'app', 'settings', 'licenses.json');
    const rawLicenses = fs.readFileSync(licensesPath, 'utf-8');
    expect(Buffer.byteLength(rawLicenses, 'utf-8')).toBeLessThanOrEqual(MAX_LICENSES_JSON_BYTES);

    const bundle = JSON.parse(rawLicenses) as LicensesBundle;
    const lock = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf-8'),
    ) as Parameters<typeof extractProductionPackagesFromLock>[0];

    const expectedProd = extractProductionPackagesFromLock(lock);
    const byNameVersion = new Map<string, string>();
    for (const pkg of bundle.packages) {
      byNameVersion.set(`${pkg.name}@${pkg.version}`, pkg.textKey);
      expect(bundle.texts[pkg.textKey], `missing licence text for ${pkg.name}`).toBeTruthy();
    }

    const missing: string[] = [];
    for (const prod of expectedProd) {
      const id = `${prod.name}@${prod.version}`;
      if (!byNameVersion.has(id)) {
        missing.push(id);
      }
    }

    expect(
      missing,
      `Missing or mismatched production packages in src/app/settings/licenses.json — run npm run gen:licenses:\n${missing.join('\n')}`,
    ).toEqual([]);

    expect(bundle.packages.some((p) => p.name.includes('perfect-freehand'))).toBe(true);
    expect(bundle.packages.some((p) => p.name.includes('fdlibm'))).toBe(true);
  });
});
