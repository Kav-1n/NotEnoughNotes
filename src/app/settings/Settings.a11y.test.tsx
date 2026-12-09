// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

describe('[SET-1] Q2 Settings compact 320 pt edge-band clearance (Finding 7)', () => {
  it('pads .stackHeader and .stackBody inline by --size-edge-band (20px) while preserving D4b --nen-status-band on .detailBody', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const css = fs.readFileSync(
      path.join(getRepoRoot(), 'src/app/settings/Settings.module.css'),
      'utf8',
    );
    expect(css).toMatch(/\.stackHeader\s*\{[^}]*padding-inline:\s*var\(--size-edge-band\);/);
    expect(css).toMatch(/\.stackBody\s*\{[^}]*padding-inline:\s*var\(--size-edge-band\);/);
    expect(css).toMatch(/\.detailBody\s*\{[^}]*--nen-status-band/);
  });
});
