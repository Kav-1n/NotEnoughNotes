import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

function collectCssFiles(dir: string): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectCssFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out.sort();
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('Elements CSS design tokens guard (RC2-1)', () => {
  it('declares every fallback-free var(--x) in src/app/editor/elements/**/*.css in tokens.css', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const elementsDir = path.join(root, 'src', 'app', 'editor', 'elements');
    const tokensCssPath = path.join(root, 'src', 'design', 'tokens.css');

    const tokensCss = stripCssComments(fs.readFileSync(tokensCssPath, 'utf8'));
    const declared = new Set<string>();
    for (const match of tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
      if (match[1] !== undefined) declared.add(match[1]);
    }
    expect(declared.size).toBeGreaterThan(50);

    const cssFiles = collectCssFiles(elementsDir);
    expect(cssFiles.length).toBeGreaterThan(0);

    const undefinedTokens: string[] = [];
    for (const file of cssFiles) {
      const content = stripCssComments(fs.readFileSync(file, 'utf8'));
      const rel = path.relative(elementsDir, file);
      // Match var(--token-name) with no fallback comma inside the parens.
      for (const match of content.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/gi)) {
        const token = match[1];
        if (token !== undefined && !declared.has(token)) {
          undefinedTokens.push(`${rel}: ${token}`);
        }
      }
    }

    const uniqueUndefined = [...new Set(undefinedTokens)].sort();
    expect(uniqueUndefined).toEqual([]);
  });

  it('does not override prefers-reduced-transparency locally (global tokens.css handles it)', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const elementsDir = path.join(getRepoRoot(), 'src', 'app', 'editor', 'elements');
    const cssFiles = collectCssFiles(elementsDir);
    for (const file of cssFiles) {
      const content = stripCssComments(fs.readFileSync(file, 'utf8'));
      expect(content).not.toMatch(/prefers-reduced-transparency/);
    }
  });
});
