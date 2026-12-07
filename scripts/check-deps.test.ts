import { describe, expect, it } from 'vitest';
import {
  DEV_ALLOWED_LICENSES,
  RUNTIME_ALLOWED_LICENSES,
  auditDependencies,
  evaluateSpdxExpression,
  type InstalledPackageInfo,
} from './check-deps.ts';

describe('scripts/check-deps.ts — SPDX evaluation', () => {
  it('accepts individual allowlisted licences and rejects copyleft', () => {
    expect(evaluateSpdxExpression('MIT', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('OFL-1.1', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('Zlib', RUNTIME_ALLOWED_LICENSES)).toBe(true);
    expect(evaluateSpdxExpression('AGPL-3.0-only', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('LGPL-2.1', DEV_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('CC-BY-SA-4.0', DEV_ALLOWED_LICENSES)).toBe(false);
  });

  it('allows MPL-2.0 for dev-only packages and blocks it for runtime packages', () => {
    expect(evaluateSpdxExpression('MPL-2.0', RUNTIME_ALLOWED_LICENSES)).toBe(false);
    expect(evaluateSpdxExpression('MPL-2.0', DEV_ALLOWED_LICENSES)).toBe(true);
  });

  it('evaluates compound AND, OR, and nested parenthesized SPDX expressions', () => {
    // pako uses (MIT AND Zlib)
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
    const res = auditDependencies(cleanBase);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('fails when multiple versions of yjs or prosemirror-* are installed', () => {
    const res = auditDependencies([
      ...cleanBase,
      { name: 'yjs', version: '13.6.30', license: 'MIT', isRuntime: true },
      { name: 'prosemirror-view', version: '1.40.0', license: 'MIT', isRuntime: true },
    ]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('Singleton violation for "yjs"'))).toBe(true);
    expect(res.errors.some((e) => e.includes('Singleton violation for "prosemirror-view"'))).toBe(
      true,
    );
  });

  it('fails when an excluded ADR-0005 §10 package is installed', () => {
    const res = auditDependencies([
      ...cleanBase,
      {
        name: '@huggingface/transformers',
        version: '4.3.2',
        license: 'Apache-2.0',
        isRuntime: true,
      },
    ]);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('exclusion list'))).toBe(true);
  });

  it('allows coordinator-approved dev-only exceptions, never runtime or copyleft exceptions', () => {
    const withDevCcBy: InstalledPackageInfo[] = [
      ...cleanBase,
      { name: 'caniuse-lite', version: '1.0.30001830', license: 'CC-BY-4.0', isRuntime: false },
    ];
    expect(auditDependencies(withDevCcBy, []).ok).toBe(false);

    const approved = auditDependencies(withDevCcBy, [
      {
        pkg: 'caniuse-lite@1.0.30001830',
        license: 'CC-BY-4.0',
        reason: 'Browserslist dev data table',
        approvedDate: '2026-12-06',
      },
    ]);
    expect(approved.ok).toBe(true);

    // Runtime packages cannot use licence-exceptions.json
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
    );
    expect(runtimeCcBy.ok).toBe(false);

    // Copyleft AGPL/LGPL may never be exempted even for dev
    const devAgpl = auditDependencies(
      [...cleanBase, { name: 'bad-tool', version: '1.0.0', license: 'AGPL-3.0', isRuntime: false }],
      [
        {
          pkg: 'bad-tool@1.0.0',
          license: 'AGPL-3.0',
          reason: 'Forbidden',
          approvedDate: '2026-12-06',
        },
      ],
    );
    expect(devAgpl.ok).toBe(false);
  });
});
