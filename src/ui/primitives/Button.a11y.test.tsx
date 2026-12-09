// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

function readRepoFile(relPath: string): string {
  const fs = getNodeFs();
  const path = getNodePath();
  return fs.readFileSync(path.join(getRepoRoot(), relPath), 'utf8');
}

describe('[TOOL-1] Q2 Stage 2 Part 1 CSS accessibility regressions', () => {
  it('Button.module.css preserves active tool tile distinction under @media (forced-colors: active) (D4c Issue 9)', () => {
    const css = readRepoFile('src/ui/primitives/Button.module.css');
    expect(css).toMatch(
      /@media\s*\(forced-colors:\s*active\)\s*\{[\s\S]*?\.toolSelected\s*\{[\s\S]*?background:\s*Highlight;[\s\S]*?color:\s*HighlightText;/,
    );
  });

  it('Toolbar.module.css gives low-contrast idle preset faces and add well --border-control (>= 3:1) in light and dark (WCAG 1.4.11)', () => {
    const css = readRepoFile('src/ui/toolbar/Toolbar.module.css');
    expect(css).toMatch(
      /\.presetAddWell\s*\{[^}]*border:\s*1\.5px dashed var\(--border-control\);/,
    );
    expect(css).toMatch(
      /\.presetFace\[data-low-contrast-light='true'\]\s*\{[^}]*border-color:\s*var\(--border-control\);/,
    );
    expect(css).toMatch(
      /\.presetFace\[data-low-contrast-dark='true'\]\s*\{[^}]*border-color:\s*var\(--border-control\);/,
    );
  });

  it('Forms.module.css sizes SegmentedControl segments by label width (flex: 1 1 auto) (KNOWN_ISSUES:300)', () => {
    const css = readRepoFile('src/ui/primitives/Forms.module.css');
    expect(css).toMatch(/\.segBtn\s*\{[^}]*flex:\s*1 1 auto;/);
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
