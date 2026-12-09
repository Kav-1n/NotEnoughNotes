import { describe, expect, it } from 'vitest';
import {
  DEV_ALLOWED_LICENSES,
  RUNTIME_ALLOWED_LICENSES,
  auditDependencies,
  auditLicenceNotices, // S1
  evaluateSpdxExpression,
  isNeverAllowedLicenseId,
  isValidApprovedDate,
  isValidExactPackageKey,
  loadLicenceNoticeInputs, // S1
  parseLicenceNoticeRows, // S1
  type InstalledPackageInfo,
  type LicenceNoticeInputs, // S1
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

// region S1
describe('scripts/check-deps.ts — licence-notice parity (S1, PRD §10)', () => {
  const NOTICES = [
    '# Third-Party Licences',
    '## 1. Runtime npm Dependencies',
    '| Package | Version | Licence | Source URL | Where Used |',
    '|---|---|---|---|---|',
    '| `react` | `19.3.1` | MIT | https://github.com/facebook/react | `src/app/` |',
    '| `@tiptap/core` | `3.35.1` | MIT | https://github.com/ueberdosis/tiptap | `src/features/text/` |',
    '| `onnxruntime-web` | `1.31.1` | MIT | https://github.com/microsoft/onnxruntime | recognition |',
    '## 2. Self-Hosted Fonts',
    '| `@fontsource/inter` | `5.3.1` | OFL-1.1 | https://github.com/rsms/inter | export |',
    '## 3. Iconography',
    '| **Lucide Icons** (`lucide-react`) | `1.88.0` | ISC | https://lucide.dev/license | UI icons |',
    '## 4. Vendored Source',
    '| `perfect-freehand` (Stephen Ruiz) | `1.2.3` | MIT | https://github.com/steveruizok/perfect-freehand | ink |',
    '## 5. Opt-in Model Files',
    '| **TrOCR** `Xenova/trocr-small-handwritten` | revision `abc123`: `onnx/encoder.onnx`, `onnx/decoder.onnx` | MIT | x | y |',
    '| **ONNX Runtime Web** (`ort-wasm-simd-threaded.wasm`, `ort-wasm-simd-threaded.mjs`) | `1.31.1` | MIT | x | y |',
    '',
  ].join('\n');
  const DIRECT = [
    { name: '@fontsource/inter', version: '5.3.1', license: 'OFL-1.1' },
    { name: '@tiptap/core', version: '3.35.1', license: 'MIT' },
    { name: 'onnxruntime-web', version: '1.31.1', license: 'MIT' },
    { name: 'react', version: '19.3.1', license: 'MIT' },
  ] as const;
  const LOCK = {
    ort: {
      version: '1.31.1',
      license: 'MIT',
      files: [
        { name: 'ort-wasm-simd-threaded.wasm', license: 'MIT' },
        { name: 'ort-wasm-simd-threaded.mjs', license: 'MIT' },
      ],
    },
    model: {
      repo: 'Xenova/trocr-small-handwritten',
      revision: 'abc123',
      license: 'MIT',
      files: [
        { path: 'onnx/encoder.onnx', license: 'MIT' },
        { path: 'onnx/decoder.onnx', license: 'MIT' },
      ],
    },
  };
  const clean = (): LicenceNoticeInputs => ({
    directProduction: DIRECT,
    noticesMarkdown: NOTICES,
    licensesJson: {
      generatedFrom: 'package-lock.json',
      packages: [
        ...DIRECT.map((p) => ({ ...p, textKey: 't1' })),
        { name: 'pako', version: '2.1.0', license: '(MIT AND Zlib)', textKey: 't2' },
        { name: 'perfect-freehand (vendored)', version: '1.2.3', license: 'MIT', textKey: 't1' },
        {
          name: 'fdlibm k_sin / k_cos (vendored)',
          version: 'FreeBSD 0dd5a56',
          license: 'SunPro',
          textKey: 't3',
        },
      ],
      texts: { t1: 'MIT', t2: 'pako', t3: 'fdlibm' },
    },
    modelsLock: LOCK,
  });

  it('reads only the npm rows of sections 1 and 2, never asset, vendored or model rows', () => {
    expect(parseLicenceNoticeRows(NOTICES)).toEqual([
      { name: 'react', version: '19.3.1', license: 'MIT' },
      { name: '@tiptap/core', version: '3.35.1', license: 'MIT' },
      { name: 'onnxruntime-web', version: '1.31.1', license: 'MIT' },
      { name: '@fontsource/inter', version: '5.3.1', license: 'OFL-1.1' },
    ]);
    expect(auditLicenceNotices(clean())).toEqual([]);
  });

  it('holds for the real THIRD_PARTY_LICENSES.md, package.json, node_modules, licenses.json and models.lock.json', () => {
    const inputs = loadLicenceNoticeInputs();
    expect(inputs.directProduction.length).toBeGreaterThanOrEqual(30);
    expect(parseLicenceNoticeRows(inputs.noticesMarkdown)).toHaveLength(
      inputs.directProduction.length,
    );
    expect(auditLicenceNotices(inputs)).toEqual([]);
  });

  it('fails on a missing, stale, duplicated or out-of-date row', () => {
    const base = clean();
    const missing = auditLicenceNotices({
      ...base,
      directProduction: [...DIRECT, { name: 'zustand', version: '5.1.0', license: 'MIT' }],
    });
    expect(missing).toEqual([
      'THIRD_PARTY_LICENSES.md has no row for the production dependency "zustand@5.1.0" (S1, ADR-0007 §8).',
    ]);
    const stale = auditLicenceNotices({
      ...base,
      directProduction: DIRECT.filter((p) => p.name !== 'react'),
    });
    expect(stale).toEqual([
      'THIRD_PARTY_LICENSES.md has a row for "react", which is not a production dependency in package.json (S1).',
    ]);
    const bumped = auditLicenceNotices({
      ...base,
      directProduction: DIRECT.map((p) =>
        p.name === '@tiptap/core' ? { ...p, version: '3.36.0', license: 'Apache-2.0' } : p,
      ),
    });
    expect(bumped).toEqual([
      'THIRD_PARTY_LICENSES.md lists "@tiptap/core" at 3.35.1, but 3.36.0 is installed (S1).',
      'THIRD_PARTY_LICENSES.md lists "@tiptap/core" under "MIT", but its package.json says "Apache-2.0" (S1).',
    ]);
    const twice = auditLicenceNotices({
      ...base,
      noticesMarkdown: `${NOTICES}| \`react\` | \`19.3.1\` | MIT | x | again |\n`,
    });
    expect(twice).toEqual(['THIRD_PARTY_LICENSES.md has 2 rows for "react" (S1).']);
  });

  it('fails when licenses.json lacks a row, disagrees on its version or licence, or is malformed', () => {
    const base = clean();
    const json = base.licensesJson as { packages: { name: string; license: string }[] };
    const lacking = auditLicenceNotices({
      ...base,
      licensesJson: { ...json, packages: json.packages.filter((p) => p.name !== 'react') },
    });
    expect(lacking).toEqual([
      expect.stringContaining('src/app/settings/licenses.json lacks "react@19.3.1" (MIT)'),
    ]);
    const relicensed = auditLicenceNotices({
      ...base,
      licensesJson: {
        ...json,
        packages: json.packages.map((p) =>
          p.name === '@fontsource/inter' ? { ...p, license: 'MIT' } : p,
        ),
      },
    });
    expect(relicensed).toEqual([
      expect.stringContaining('lacks "@fontsource/inter@5.3.1" (OFL-1.1)'),
    ]);
    for (const broken of [null, [], { packages: {} }, { packages: [{ name: 'react' }] }]) {
      expect(auditLicenceNotices({ ...base, licensesJson: broken })).toEqual([
        expect.stringContaining('src/app/settings/licenses.json: not a { packages'),
      ]);
    }
  });

  it('fails when a licenses.json textKey names no non-empty licence text (S1 nit 4)', () => {
    const base = clean();
    const json = base.licensesJson as {
      packages: { name: string; textKey?: unknown }[];
      texts: Record<string, string>;
    };
    const withTexts = (texts: unknown): string[] =>
      auditLicenceNotices({ ...base, licensesJson: { ...json, texts } });
    expect(withTexts({})).toHaveLength(json.packages.length);
    expect(withTexts(null)).toHaveLength(json.packages.length);
    expect(withTexts({ ...json.texts, t2: '  \n' })).toEqual([
      'src/app/settings/licenses.json: "pako@2.1.0" has textKey "t2", which names no licence text; run `npm run gen:licenses` (S1).',
    ]);
    expect(withTexts({ ...json.texts, t3: 42 })).toEqual([
      expect.stringContaining('"fdlibm k_sin / k_cos (vendored)@FreeBSD 0dd5a56" has textKey "t3"'),
    ]);
    for (const textKey of [undefined, '', 't9', '__proto__', 'toString', 7]) {
      const errors = auditLicenceNotices({
        ...base,
        licensesJson: {
          ...json,
          packages: json.packages.map((p) => (p.name === 'react' ? { ...p, textKey } : p)),
        },
      });
      expect(errors).toEqual([
        `src/app/settings/licenses.json: "react@19.3.1" has textKey "${String(textKey)}", which names no licence text; run \`npm run gen:licenses\` (S1).`,
      ]);
    }
  });

  it('fails when either §4 vendored notice is missing from licenses.json (S1 nit 4)', () => {
    const base = clean();
    const json = base.licensesJson as { packages: { name: string }[] };
    const without = (name: string): string[] =>
      auditLicenceNotices({
        ...base,
        licensesJson: { ...json, packages: json.packages.filter((p) => p.name !== name) },
      });
    expect(without('perfect-freehand (vendored)')).toEqual([
      'src/app/settings/licenses.json lacks the THIRD_PARTY_LICENSES.md §4 vendored notice "perfect-freehand (vendored)"; run `npm run gen:licenses` (S1).',
    ]);
    expect(without('fdlibm k_sin / k_cos (vendored)')).toEqual([
      'src/app/settings/licenses.json lacks the THIRD_PARTY_LICENSES.md §4 vendored notice "fdlibm k_sin / k_cos (vendored)"; run `npm run gen:licenses` (S1).',
    ]);
  });

  it('fails when the model notice drifts from models.lock.json or a model licence is not allowlisted', () => {
    const base = clean();
    const newRevision = auditLicenceNotices({
      ...base,
      modelsLock: { ...LOCK, model: { ...LOCK.model, revision: 'def456' } },
    });
    expect(newRevision).toEqual([
      'THIRD_PARTY_LICENSES.md §5 does not name "def456" from scripts/models.lock.json (S1, ADR-0005 §6).',
    ]);
    const newOrt = auditLicenceNotices({
      ...base,
      modelsLock: { ...LOCK, ort: { ...LOCK.ort, version: '1.32.0' } },
    });
    expect(newOrt).toEqual([expect.stringContaining('does not name "`1.32.0`"')]);
    const gpl = auditLicenceNotices({
      ...base,
      modelsLock: {
        ...LOCK,
        model: { ...LOCK.model, files: [{ path: 'onnx/encoder.onnx', license: 'GPL-3.0' }] },
      },
    });
    expect(gpl).toEqual([
      'scripts/models.lock.json: licence "GPL-3.0" is not on the ADR-0007 §8 runtime allowlist (S1).',
    ]);
    expect(auditLicenceNotices({ ...base, modelsLock: {} })).toEqual([
      'scripts/models.lock.json: missing model.repo, model.revision or ort.version (S1).',
    ]);
  });
});
// endregion S1
