import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import type { LicensesBundle } from './sections/About';

const MAX_LICENSES_JSON_BYTES = 200 * 1024;

interface LockPkg {
  readonly version?: string;
  readonly dev?: boolean;
  readonly devOptional?: boolean;
}

describe('[SET-2] Open-source licences bundle freshness', () => {
  it('keeps src/app/settings/licenses.json fresh against package-lock.json and under 200 KB', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();

    const licensesPath = path.join(root, 'src', 'app', 'settings', 'licenses.json');
    const rawLicenses = fs.readFileSync(licensesPath, 'utf8');
    const bytes = new TextEncoder().encode(rawLicenses).byteLength;
    expect(bytes).toBeLessThanOrEqual(MAX_LICENSES_JSON_BYTES);

    const bundle = JSON.parse(rawLicenses) as LicensesBundle;
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')) as {
      readonly packages?: Readonly<Record<string, LockPkg>>;
    };

    const byNameVersion = new Set(bundle.packages.map((p) => `${p.name}@${p.version}`));
    const missing: string[] = [];

    for (const [lockKey, pkg] of Object.entries(lock.packages ?? {})) {
      if (lockKey === '' || pkg.dev === true || pkg.devOptional === true) continue;
      const idx = lockKey.lastIndexOf('node_modules/');
      if (idx < 0 || !pkg.version) continue;
      const name = lockKey.slice(idx + 'node_modules/'.length);
      const id = `${name}@${pkg.version}`;
      if (!byNameVersion.has(id)) {
        missing.push(id);
      }
    }

    expect(
      missing,
      `Missing or mismatched production packages in src/app/settings/licenses.json — run npm run gen:licenses:\n${missing.join('\n')}`,
    ).toEqual([]);
  });
});
