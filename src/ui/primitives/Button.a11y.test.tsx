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

  it('Toolbar.module.css uses --border-control (>= 3:1) on idle preset faces and add well in light and dark (WCAG 1.4.11)', () => {
    const css = readRepoFile('src/ui/toolbar/Toolbar.module.css');
    expect(css).toMatch(/\.presetFace\s*\{[^}]*border:\s*1px solid var\(--border-control\);/);
    expect(css).not.toMatch(/\.presetFace\s*\{\s*border-color:\s*var\(--glass-rt-border\)/);
  });

  it('Forms.module.css sizes SegmentedControl segments by label width (flex: 1 1 auto) (KNOWN_ISSUES:300)', () => {
    const css = readRepoFile('src/ui/primitives/Forms.module.css');
    expect(css).toMatch(/\.segBtn\s*\{[^}]*flex:\s*1 1 auto;/);
  });
});
