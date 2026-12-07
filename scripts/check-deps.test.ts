import { describe, expect, it } from 'vitest';
import {
  DEV_ALLOWED_LICENSES,
  RUNTIME_ALLOWED_LICENSES,
  auditDependencies,
  evaluateSpdxExpression,
  isNeverAllowedLicenseId,
  isValidApprovedDate,
  isValidExactPackageKey,
  type InstalledPackageInfo,
} from './check-deps.ts';

describe('scripts/check-deps.ts — SPDX evaluation & normalisation', () => {
  it('accepts individual allowlisted licences and rejects copyleft', () => {
    expect(evaluateSpdxExpression('MIT', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('OFL-1.1', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('Zlib', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('AGPL-3.0-only', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('LGPL-2.1', DEV_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('CC-BY-SA-4.0', DEV_ALLOWED_LICENSES)).toBe(false);
  });

  it('normalises never-allowed licence IDs across casing, versions, and + / -or-later suffixes', () => {
    for (const bad of [
      'GPLv3',
      'gplv3',
      'GPL-3.0+',
      'GPL-2.0-or-later',
      'AGPL-3.0-only',
      'LGPL-2.1',
      'LGPLv2.1+',
      'SSPL-1.0',
      'BUSL-1.1',
      'CC-BY-SA-4.0',
      'GPL-2.0 WITH Classpath-exception-2.0',
    ]) {
      expect(isNeverAllowedLicenseId(bad), `expected ${bad} to be forbidden`).toBe(true);
    }

    expect(isNeverAllowedLicenseId('CC-BY-4.0')).toBe(false);
    expect(isNeverAllowedLicenseId('MIT')).toBe(false);
    expect(isNeverAllowedLicenseId('MPL-2.0')).toBe(false);
  });

  it('allows MPL-2.0 for dev-only packages and blocks it for runtime packages', () => {
    expect(evaluateSpdxExpression('MPL-2.0', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('MPL-2.0', DEV_ALLOWED_LICENSES)).toBe(true);
  });

  it('evaluates compound AND, OR, and nested parenthesized SPDX expressions', () => {
    expect(evaluateSpdxExpression('(MIT AND Zlib)', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('(MIT AND LGPL-3.0)', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('(GPL-3.0-only OR MIT)', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('(GPL-3.0-only OR LGPL-2.1)', DEV_ALLOWED_LICENSES)).toBe(false);
    expect(
      evaluateSpdxExpression('((BSD-2-Clause AND Zlib) OR GPL-2.0)', RUNTIME_ALLOWED_LICENSES),
    ).toBe(true);
    expect(evaluateSpdxExpression('(MIT', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('', RUNTIME_ALLOWED_LICENSES)).toBe(false);
  });
});

describe('scripts/check-deps.ts — singleton, exclusion, and exception auditing', () => {
  const cleanBase: InstalledPackageInfo[] = [
    { name: 'yjs', version: '13.6.33', license: 'MIT', isRuntime: true },
    { name: 'prosemirror-model', version: '1.25.13', license: 'MIT', isRuntime: true },
    { name: 'prosemirror-state', version: '1.4.4', license: 'MIT', isRuntime: true },
    { name: 'prosemirror-view', version: '1.44.1', license: 'MIT', isRuntime: true },
    { name: 'prosemirror-transform', version: '1.12.8', license: 'MIT', isRuntime: true },
    { name: 'pako', version: '2.1.0', license: '(MIT AND Zlib)', isRuntime: true },
    { name: '@axe-core/playwright', version: '4.14.1', license: 'MPL-2.0', isRuntime: false },
  ];

  it('passes when licences, singletons, and exclusions are clean', () => {
    const res = auditDependencies(cleanBase, [], '2026-12-06');
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
  });

  it('fails when multiple versions of yjs or prosemirror-* are installed', () => {
    const res = auditDependencies(
      [
        ...cleanBase,
        { name: 'yjs', version: '13.6.30', license: 'MIT', isRuntime: true },
        { name: 'prosemirror-view', version: '1.40.0', license: 'MIT', isRuntime: true },
      ],
      [],
      '2026-12-06',
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('Singleton violation for "yjs"'))).toBe(true);
    expect(res.errors.some((e) => e.includes('Singleton violation for "prosemirror-view"'))).toBe(
      true,
    );
  });

  it('fails when an excluded ADR-0005 §10 package is installed', () => {
    const res = auditDependencies(
      [
        ...cleanBase,
        {
          name: '@huggingface/transformers',
          version: '4.3.2',
          license: 'Apache-2.0',
          isRuntime: true,
        },
      ],
      [],
      '2026-12-06',
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('exclusion list'))).toBe(true);
  });

  it('validates exact name@version keys (including scoped names) and ISO non-future approvedDate', () => {
    expect(isValidExactPackageKey('caniuse-lite@1.0.30001830')).toBe(true);
    expect(isValidExactPackageKey('@scope/pkg@2.3.4-beta.1')).toBe(true);
    expect(isValidExactPackageKey('@scope/pkg')).toBe(false);
    expect(isValidExactPackageKey('caniuse-lite@^1.0.0')).toBe(false);
    expect(isValidExactPackageKey('caniuse-lite@latest')).toBe(false);

    expect(isValidApprovedDate('2026-12-06', '2026-12-06')).toBe(true);
    expect(isValidApprovedDate('sometime', '2026-12-06')).toBe(false);
    expect(isValidApprovedDate('2026-02-30', '2026-12-06')).toBe(false);
    expect(isValidApprovedDate('2026-12-07', '2026-12-06')).toBe(false);
  });

  it('rejects GPLv3, bad approvedDate, bad package key, and runtime exceptions, and warns on stale exceptions', () => {
    const withDevCcBy: InstalledPackageInfo[] = [
      ...cleanBase,
      { name: 'caniuse-lite', version: '1.0.30001830', license: 'CC-BY-4.0', isRuntime: false },
      { name: '@scope/dev-data', version: '1.2.3', license: 'CC-BY-4.0', isRuntime: false },
    ];

    const approved = auditDependencies(
      withDevCcBy,
      [
        {
          pkg: 'caniuse-lite@1.0.30001830',
          license: 'CC-BY-4.0',
          reason: 'Browserslist dev data table',
          approvedDate: '2026-12-06',
        },
        {
          pkg: '@scope/dev-data@1.2.3',
          license: 'CC-BY-4.0',
          reason: 'Scoped dev data',
          approvedDate: '2026-12-06',
        },
        {
          pkg: 'uninstalled-pkg@0.9.0',
          license: 'CC-BY-4.0',
          reason: 'Old version left behind',
          approvedDate: '2026-12-05',
        },
      ],
      '2026-12-06',
    );
    expect(approved.ok).toBe(true);
    expect(approved.warnings).toHaveLength(1);
    expect(approved.warnings[0]).toContain('uninstalled-pkg@0.9.0');

    // GPLv3 exception must be rejected
    const gplv3Res = auditDependencies(
      [...cleanBase, { name: 'bad-tool', version: '1.0.0', license: 'GPLv3', isRuntime: false }],
      [
        {
          pkg: 'bad-tool@1.0.0',
          license: 'GPLv3',
          reason: 'Never allowed',
          approvedDate: '2026-12-06',
        },
      ],
      '2026-12-06',
    );
    expect(gplv3Res.ok).toBe(false);
    expect(gplv3Res.errors.some((e) => e.includes('Forbidden copyleft'))).toBe(true);

    // Non-ISO / future approvedDate must be rejected
    const badDateRes = auditDependencies(
      withDevCcBy,
      [
        {
          pkg: 'caniuse-lite@1.0.30001830',
          license: 'CC-BY-4.0',
          reason: 'Bad date',
          approvedDate: 'sometime',
        },
        {
          pkg: '@scope/dev-data@1.2.3',
          license: 'CC-BY-4.0',
          reason: 'Future date',
          approvedDate: '2027-01-01',
        },
      ],
      '2026-12-06',
    );
    expect(badDateRes.ok).toBe(false);
    expect(badDateRes.errors.filter((e) => e.includes('Invalid approvedDate'))).toHaveLength(2);

    // Runtime packages cannot be exempted
    const runtimeCcBy = auditDependencies(
      [
        ...cleanBase,
        { name: 'caniuse-lite', version: '1.0.30001830', license: 'CC-BY-4.0', isRuntime: true },
      ],
      [
        {
          pkg: 'caniuse-lite@1.0.30001830',
          license: 'CC-BY-4.0',
          reason: 'Should fail for runtime',
          approvedDate: '2026-12-06',
        },
      ],
      '2026-12-06',
    );
    expect(runtimeCcBy.ok).toBe(false);
    expect(
      runtimeCcBy.errors.some((e) => e.includes('runtime packages may never be exempted')),
    ).toBe(true);
  });
});
