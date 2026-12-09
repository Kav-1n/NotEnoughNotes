import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

const fs = getNodeFs();
const path = getNodePath();
const REPO_ROOT = getRepoRoot();
const TOKENS_CSS = path.join(REPO_ROOT, 'src/design/tokens.css');
const SHELL_HOST_CSS = [path.join(REPO_ROOT, 'src/app/status/StatusHost.module.css')];
const TARGET_DIRS = [
  path.join(REPO_ROOT, 'src/app/settings'),
  path.join(REPO_ROOT, 'src/app/onboarding'),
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

function collectUsedVars(css: string): { name: string; line: number }[] {
  const used: { name: string; line: number }[] = [];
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
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkCssFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      out.push(full);
    }
  }
  return out.sort();
}

describe('B13 CSS design tokens guard', () => {
  it('every var(--x) in src/app/settings/** and src/app/onboarding/** is defined in tokens.css, StatusHost.module.css, or locally', () => {
    const rootDefined = collectDefinedVars(fs.readFileSync(TOKENS_CSS, 'utf8'));
    for (const hostCss of SHELL_HOST_CSS) {
      for (const name of collectDefinedVars(fs.readFileSync(hostCss, 'utf8'))) {
        rootDefined.add(name);
      }
    }
    expect(rootDefined.size).toBeGreaterThan(50);

    const cssFiles = TARGET_DIRS.flatMap((dir) => walkCssFiles(dir));
    expect(cssFiles.length).toBeGreaterThanOrEqual(3);

    const missing: string[] = [];
    for (const file of cssFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const localDefined = collectDefinedVars(content);
      const used = collectUsedVars(content);
      const rel = path.relative(REPO_ROOT, file);
      for (const ref of used) {
        if (!rootDefined.has(ref.name) && !localDefined.has(ref.name)) {
          missing.push(`${rel}:${String(ref.line)} uses undefined ${ref.name}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
