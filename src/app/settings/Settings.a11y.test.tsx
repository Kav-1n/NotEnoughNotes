// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

/**
 * Plain stylesheet marker (Minor 9): jsdom does not compute CSS-module styles.
 * The binding R3 regression proof for Finding 7 is `e2e/q2-a11y-audit.spec.ts` Settings on `webkit-slim`.
 */
describe('[SET-1] Q2 Settings compact edge-band marker (binding R3 proof: webkit-slim Settings audit)', () => {
  it('Settings.module.css references --size-edge-band for compact stack padding and preserves --nen-status-band', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const css = fs.readFileSync(
      path.join(getRepoRoot(), 'src/app/settings/Settings.module.css'),
      'utf8',
    );
    expect(css).toContain('--size-edge-band');
    expect(css).toContain('--nen-status-band');
  });
});
