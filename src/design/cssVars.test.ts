import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

/** CSS custom properties set dynamically from TypeScript at runtime. */
export const RUNTIME_SET_VARS: ReadonlySet<string> = new Set([
  '--nen-zoom', // src/engine/core/engine.ts (world zoom scale)
  '--nen-box-light', // src/features/text/kind.ts (text box colour on light paper)
  '--nen-box-dark', // src/features/text/kind.ts (adapted text box colour on dark paper)
  '--nen-hl-light', // src/features/text/static/render.ts & editor/schema.ts (text highlight on light paper)
  '--nen-hl-dark', // src/features/text/static/render.ts & editor/schema.ts (adapted text highlight on dark paper)
  '--nen-text-light', // src/features/text/static/render.ts & editor/schema.ts (text span colour on light paper)
  '--nen-text-dark', // src/features/text/static/render.ts & editor/schema.ts (adapted text span colour on dark paper)
  '--vv-height', // src/app/layout/viewport.ts (startVisualViewportSync)
  '--vv-offset-top', // src/app/layout/viewport.ts (startVisualViewportSync)
  '--popover-space', // src/ui/overlays/Popover.tsx (computePopoverPosition)
  '--nen-audio-banner-top', // src/features/audio/ui/bottomClearance.ts
  '--nen-editor-bottom-clearance', // src/features/audio/ui/bottomClearance.ts
]);

/**
 * Undefined CSS custom properties present at CP-19 base 3e87139.
 * D4b and D4c fix these without editing this test (no staleness check); D4d empties the map.
 */
export const KNOWN_UNDEFINED: Readonly<Record<string, readonly string[]>> = {
  'src/app/editor/inkExtras/ZoomBoxPane.module.css': ['--z-base'],
  'src/app/editor/tools/ui/ToolsUi.module.css': [
    '--accent-soft',
    '--duration-snappy',
    '--ease-snappy',
    '--font-mono',
    '--glass-blur',
    '--surface-canvas',
    '--surface-elevated',
    '--text-sm',
    '--text-xs',
    '--z-overlay',
  ],
  'src/app/library/smartViews/SmartViews.module.css': [
    '--border-default',
    '--dur-fast',
    '--ease-standard',
    '--radius-pill',
    '--text-footnote',
    '--text-subheadline',
    '--weight-medium',
  ],
  'src/features/audio/ui/Audio.module.css': ['--accent-highlight'],
  'src/features/text/text.module.css': ['--surface-raised'],
  'src/features/text/ui/FormatBar.module.css': ['--surface-glass', '--surface-raised'],
};

const DECL_RE = /(--[A-Za-z0-9_-]+)\s*:/g;
const VAR_RE = /var\(\s*(--[A-Za-z0-9_-]+)/g;

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function collectCssFiles(dir: string): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectCssFiles(full));
    } else if (entry.name.endsWith('.css')) {
      files.push(full);
    }
  }
  return files.sort();
}

describe('CSS custom property audit', () => {
  it('[APP-1] every var() in src CSS is declared, runtime-set or a listed D4 offender', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const cssFiles = collectCssFiles(path.join(root, 'src'));
    expect(cssFiles.length).toBeGreaterThan(0);

    const sources = cssFiles.map((fullPath) => ({
      relPath: path.relative(root, fullPath).replaceAll('\\', '/'),
      cleaned: stripComments(fs.readFileSync(fullPath, 'utf8')),
    }));

    const declared = new Set<string>();
    for (const { cleaned } of sources) {
      for (const match of cleaned.matchAll(DECL_RE)) {
        if (match[1]) {
          declared.add(match[1]);
        }
      }
    }

    const unexpected: string[] = [];
    for (const { relPath, cleaned } of sources) {
      const allowed = new Set(KNOWN_UNDEFINED[relPath] ?? []);
      const seen = new Set<string>();
      for (const match of cleaned.matchAll(VAR_RE)) {
        const name = match[1];
        if (!name || seen.has(name)) continue;
        seen.add(name);
        if (!declared.has(name) && !RUNTIME_SET_VARS.has(name) && !allowed.has(name)) {
          unexpected.push(`${relPath}: ${name}`);
        }
      }
    }

    expect(unexpected).toEqual([]);
  });
});
