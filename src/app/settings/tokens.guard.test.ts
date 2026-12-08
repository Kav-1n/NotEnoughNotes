import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const TOKENS_CSS = join(REPO_ROOT, 'src/design/tokens.css');
const TARGET_DIRS = [
  join(REPO_ROOT, 'src/app/settings'),
  join(REPO_ROOT, 'src/app/onboarding'),
];

function stripCssComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

function collectDefinedVars(css: string): Set<string> {
  const defined = new Set<string>();
  const clean = stripCssComments(css);
  const re = /(--[a-zA-Z0-9_-]+)\s*:/g;
  for (const match of clean.matchAll(re)) {
    if (match[1]) defined.add(match[1]);
  }
  return defined;
}

function collectUsedVars(css: string): Array<{ name: string; line: number }> {
  const used: Array<{ name: string; line: number }> = [];
  const clean = stripCssComments(css);
  const lines = clean.split('\n');
  const re = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    for (const match of line.matchAll(re)) {
      if (match[1]) used.push({ name: match[1], line: i + 1 });
    }
  }
  return used;
}

function walkCssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkCssFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out.sort();
}

describe('B13 CSS design tokens guard', () => {
  it('every var(--x) in src/app/settings/** and src/app/onboarding/** is defined in tokens.css or locally', () => {
    const rootDefined = collectDefinedVars(readFileSync(TOKENS_CSS, 'utf8'));
    expect(rootDefined.size).toBeGreaterThan(50);

    const cssFiles = TARGET_DIRS.flatMap((dir) => walkCssFiles(dir));
    expect(cssFiles.length).toBeGreaterThanOrEqual(3);

    const missing: string[] = [];
    for (const file of cssFiles) {
      const content = readFileSync(file, 'utf8');
      const localDefined = collectDefinedVars(content);
      const used = collectUsedVars(content);
      const rel = relative(REPO_ROOT, file);
      for (const ref of used) {
        if (!rootDefined.has(ref.name) && !localDefined.has(ref.name)) {
          missing.push(`${rel}:${ref.line} uses undefined ${ref.name}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
