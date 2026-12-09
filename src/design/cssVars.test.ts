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
  '--nen-status-height', // src/app/status/StatusHost.tsx (ResizeObserver on docked banner host)
]);

/**
 * Undefined CSS custom properties remaining in `src/` CSS. Emptied by D4d after D4b and D4c
 * resolved all 22 CP-19 offenders; kept exported as an empty record for compatibility.
 */
export const KNOWN_UNDEFINED: Readonly<Record<string, readonly string[]>> = {};

const DECL_RE = /(--[A-Za-z0-9_-]+)\s*:/g;
const VAR_RE = /var\(\s*(--[A-Za-z0-9_-]+)/g;

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function stripHtmlAndCssComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Extracts string and template-literal contents from TS/TSX source while skipping line and block
 * comments outside literals.
 */
function extractStringLiterals(source: string): string[] {
  const literals: string[] = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      const start = i;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        i += 1;
      }
      literals.push(source.slice(start, i));
      i += 1;
      continue;
    }
    i += 1;
  }
  return literals;
}

function collectFiles(dir: string, predicate: (name: string) => boolean): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(full, predicate));
    } else if (predicate(entry.name)) {
      files.push(full);
    }
  }
  return files.sort();
}

function collectDeclaredCssVars(): {
  readonly sources: readonly { readonly relPath: string; readonly cleaned: string }[];
  readonly declared: ReadonlySet<string>;
} {
  const fs = getNodeFs();
  const path = getNodePath();
  const root = getRepoRoot();
  const cssFiles = collectFiles(path.join(root, 'src'), (name) => name.endsWith('.css'));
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

  return { sources, declared };
}

describe('CSS custom property audit', () => {
  it('[APP-1] every var() in src CSS is declared or runtime-set', () => {
    expect(Object.keys(KNOWN_UNDEFINED)).toEqual([]);
    const { sources, declared } = collectDeclaredCssVars();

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

  it('[APP-1] every var() in src TS/TSX strings and index.html is declared or runtime-set', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const { declared } = collectDeclaredCssVars();

    const tsFiles = collectFiles(
      path.join(root, 'src'),
      (name) =>
        (name.endsWith('.ts') || name.endsWith('.tsx')) &&
        !name.endsWith('.test.ts') &&
        !name.endsWith('.test.tsx') &&
        !name.endsWith('.spec.ts'),
    );
    expect(tsFiles.length).toBeGreaterThan(0);

    const unexpected: string[] = [];
    let scannedVars = 0;

    for (const fullPath of tsFiles) {
      const relPath = path.relative(root, fullPath).replaceAll('\\', '/');
      const raw = fs.readFileSync(fullPath, 'utf8');
      const seen = new Set<string>();
      for (const lit of extractStringLiterals(raw)) {
        for (const match of lit.matchAll(VAR_RE)) {
          const name = match[1];
          if (!name) continue;
          scannedVars += 1;
          if (seen.has(name)) continue;
          seen.add(name);
          if (!declared.has(name) && !RUNTIME_SET_VARS.has(name)) {
            unexpected.push(`${relPath}: ${name}`);
          }
        }
      }
    }

    const indexPath = path.join(root, 'index.html');
    const indexHtml = stripHtmlAndCssComments(fs.readFileSync(indexPath, 'utf8'));
    const seenIndex = new Set<string>();
    for (const match of indexHtml.matchAll(VAR_RE)) {
      const name = match[1];
      if (!name) continue;
      scannedVars += 1;
      if (seenIndex.has(name)) continue;
      seenIndex.add(name);
      if (!declared.has(name) && !RUNTIME_SET_VARS.has(name)) {
        unexpected.push(`index.html: ${name}`);
      }
    }

    expect(scannedVars).toBeGreaterThan(0);
    expect(unexpected).toEqual([]);
  });
});
