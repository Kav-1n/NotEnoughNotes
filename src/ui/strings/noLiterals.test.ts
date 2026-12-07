import { describe, expect, it } from 'vitest';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';

/**
 * Scans production TSX files in `src/ui/` and `src/app/` for hardcoded user-facing JSX text
 * or string literal `aria-label` / `title` / `placeholder` props (D3 guidance item 15),
 * and scans CSS modules & TSX for raw hex/rgb/hsl color literals (D3 guidance item 12).
 */
export function scanTsxForInlineLiterals(filePath: string, source: string): string[] {
  const issues: string[] = [];
  // Strip block and line comments so JSDoc examples do not false-positive
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  // 1. Check string-literal aria-label="...", title="...", placeholder="..."
  const attrRe = /\b(aria-label|title|placeholder)\s*=\s*(["'])([^"']+)\2/g;
  let attrMatch: RegExpExecArray | null = attrRe.exec(stripped);
  while (attrMatch !== null) {
    const attrName = attrMatch[1] ?? '';
    const value = attrMatch[3] ?? '';
    if (/[A-Za-z]{2,}/.test(value)) {
      issues.push(
        `${filePath}: inline literal ${attrName}=${JSON.stringify(value)} (must come from en.ts)`,
      );
    }
    attrMatch = attrRe.exec(stripped);
  }

  // 2. Check literal JSX text nodes containing words (excluding pure punctuation/symbols like − / +)
  const jsxTextRe = />([^<>{}\n]*[A-Za-z]{2,}[^<>{}\n]*)</g;
  let textMatch: RegExpExecArray | null = jsxTextRe.exec(stripped);
  while (textMatch !== null) {
    const text = (textMatch[1] ?? '').trim();
    // Ignore TypeScript generics/type annotations like `Promise<void>` or `Record<IconName, LucideIcon | ComponentType<...>>`
    const beforeIdx = textMatch.index;
    const prefix = stripped.slice(Math.max(0, beforeIdx - 32), beforeIdx);
    const looksLikeCode =
      /\b(?:type|interface|extends|as|return|const|let|function|readonly|import|export)\b/.test(
        prefix,
      ) ||
      /=>\s*$/.test(prefix) ||
      /[=:(,]\s*[A-Za-z0-9_]+\s*$/.test(prefix) ||
      /^[|&]\s*[A-Za-z_]/.test(text);
    if (!looksLikeCode && text.length > 0 && !/^[\s.,:;!?+\-*/|&()[\]]+$/.test(text)) {
      issues.push(`${filePath}: inline JSX text ${JSON.stringify(text)} (must come from en.ts)`);
    }
    textMatch = jsxTextRe.exec(stripped);
  }

  return issues;
}

export function scanForRawColors(filePath: string, source: string): string[] {
  const issues: string[] = [];
  // Strip single-line and block comments so documentation comments don't false-positive
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const colorRe = /(#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/g;
  let match: RegExpExecArray | null = colorRe.exec(stripped);
  while (match !== null) {
    issues.push(`${filePath}: raw color literal "${match[0]}" (must use tokens.css variable)`);
    match = colorRe.exec(stripped);
  }
  return issues;
}

function collectFiles(dir: string, exts: readonly string[]): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, exts));
    } else if (
      entry.isFile() &&
      exts.some((ext) => entry.name.endsWith(ext)) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx')
    ) {
      results.push(full);
    }
  }
  return results;
}

describe('src/ui & src/app — zero inline user-facing literals & zero raw colors', () => {
  it('finds zero hardcoded JSX text or aria-label/title/placeholder string literals in src/ui and src/app', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const files = [
      ...collectFiles(path.join(root, 'src', 'ui'), ['.tsx']),
      ...collectFiles(path.join(root, 'src', 'app'), ['.tsx']),
    ];
    expect(files.length).toBeGreaterThan(20);

    const allIssues: string[] = [];
    for (const file of files) {
      const rel = path.relative(root, file).replaceAll('\\', '/');
      const src = fs.readFileSync(file, 'utf8');
      allIssues.push(...scanTsxForInlineLiterals(rel, src));
    }
    expect(allIssues).toEqual([]);
  });

  it('finds zero raw hex/rgb/hsl color literals in src/ui and src/app CSS modules and TSX files', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const files = [
      ...collectFiles(path.join(root, 'src', 'ui'), ['.tsx', '.css']),
      ...collectFiles(path.join(root, 'src', 'app'), ['.tsx', '.css']),
    ];

    const allIssues: string[] = [];
    for (const file of files) {
      const rel = path.relative(root, file).replaceAll('\\', '/');
      const src = fs.readFileSync(file, 'utf8');
      allIssues.push(...scanForRawColors(rel, src));
    }
    expect(allIssues).toEqual([]);
  });

  it('actually catches broken inline literals and raw colors on synthetic probes', () => {
    const literalIssues = scanTsxForInlineLiterals(
      'probe.tsx',
      '<button aria-label="Save now">Click here</button>',
    );
    expect(literalIssues.length).toBe(2);

    const colorIssues = scanForRawColors(
      'probe.module.css',
      '.x { color: #9373D1; background: rgb(0, 0, 0); }',
    );
    expect(colorIssues.length).toBe(2);
  });
});
