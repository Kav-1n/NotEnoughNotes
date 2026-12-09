// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

/**
 * Plain stylesheet markers (Minor 9): jsdom does not compute CSS-module styles.
 * The binding R3 regression proofs for Findings 1, 2, and 6 are the computed-style E2E assertions
 * in `e2e/q2-a11y-audit.spec.ts` (Reflow / forced-colors / preset rings / SegmentedControl).
 */
function readRepoFile(relPath: string): string {
  const fs = getNodeFs();
  const path = getNodePath();
  return fs.readFileSync(path.join(getRepoRoot(), relPath), 'utf8');
}

describe('[TOOL-1] Q2 CSS accessibility markers (binding R3 proof: e2e/q2-a11y-audit.spec.ts)', () => {
  it('Button.module.css contains forced-colors Highlight rule for .toolSelected', () => {
    const css = readRepoFile('src/ui/primitives/Button.module.css');
    expect(css).toContain('forced-colors: active');
    expect(css).toContain('.toolSelected');
    expect(css).toContain('HighlightText');
  });

  it('Toolbar.module.css contains low-contrast preset face and add-well --border-control rules', () => {
    const css = readRepoFile('src/ui/toolbar/Toolbar.module.css');
    expect(css).toContain('.presetAddWell');
    expect(css).toContain("data-low-contrast-light='true'");
    expect(css).toContain("data-low-contrast-dark='true'");
    expect(css).toContain('--border-control');
  });

  it('Forms.module.css contains SegmentedControl flex-auto sizing and compact label wrap rules', () => {
    const css = readRepoFile('src/ui/primitives/Forms.module.css');
    expect(css).toContain('flex: 1 1 auto');
    expect(css).toContain('white-space: normal');
  });

  it('Toolbar.module.css gives low-contrast preset ink bars a hairline border in light and dark (Q2 review nit 15)', () => {
    const css = readRepoFile('src/ui/toolbar/Toolbar.module.css');
    expect(css).toMatch(
      /\.presetFace\[data-low-contrast-light='true'\]\s+\.presetInkBar\s*\{[^}]*box-shadow:\s*0 0 0 1px var\(--border-control\);/,
    );
    expect(css).toMatch(
      /\.presetFace\[data-low-contrast-dark='true'\]\s+\.presetInkBar\s*\{[^}]*box-shadow:\s*0 0 0 1px var\(--border-control\);/,
    );
  });
});
