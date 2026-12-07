import { describe, expect, it } from 'vitest';
import {
  getNodeFs,
  getNodePath,
  getRepoRoot,
  getTypeScript,
  type TsNodeLike,
} from '@/test/nodeFs';

const CHECKED_ATTRS: ReadonlySet<string> = new Set([
  'alt',
  'title',
  'placeholder',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
]);

const HAS_LETTER_RE = /\p{L}/u;
// Shortcut strings made of modifier glyphs (⌘ ⌥ ⇧ ⌃) plus one key
const SHORTCUT_GLYPH_RE = /^[⌘⌥⇧⌃]+[A-Za-z0-9/.,[\]\\\-= ]$/u;

function isForbiddenUserString(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  if (!HAS_LETTER_RE.test(trimmed)) return false;
  if (SHORTCUT_GLYPH_RE.test(trimmed)) return false;
  return true;
}

/**
 * TypeScript compiler AST scanner (F5): parses TSX with `ts.createSourceFile(..., ScriptKind.TSX)`
 * so comments and URLs need zero regex hacks, and catches multi-line JSX text, `alt`,
 * `aria-label={'...'}`, template literals, and all user-facing accessibility attributes.
 */
export function scanTsxForInlineLiterals(filePath: string, source: string): string[] {
  const ts = getTypeScript();
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const issues: string[] = [];

  const checkAttrValue = (attrName: string, expr: TsNodeLike | undefined): void => {
    if (!expr) return;
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      if (isForbiddenUserString(expr.text)) {
        issues.push(
          `${filePath}: inline literal ${attrName}=${JSON.stringify(expr.text)} (must come from en.ts)`,
        );
      }
      return;
    }
    if (ts.isTemplateExpression(expr)) {
      const parts = [expr.head.text, ...expr.templateSpans.map((s) => s.literal.text)];
      const combined = parts.join(' ');
      if (isForbiddenUserString(combined)) {
        issues.push(
          `${filePath}: inline template literal on ${attrName} (${JSON.stringify(combined.trim())}; must come from en.ts)`,
        );
      }
    }
  };

  const visit = (node: TsNodeLike): void => {
    if (ts.isJsxText(node)) {
      if (isForbiddenUserString(node.text)) {
        issues.push(
          `${filePath}: inline JSX text ${JSON.stringify(node.text.trim())} (must come from en.ts)`,
        );
      }
    } else if (ts.isJsxAttribute(node)) {
      const attrName = ts.isIdentifier(node.name) ? node.name.text : '';
      if (CHECKED_ATTRS.has(attrName) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          checkAttrValue(attrName, node.initializer);
        } else if (ts.isJsxExpression(node.initializer)) {
          checkAttrValue(attrName, node.initializer.expression);
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return issues;
}

export function scanForRawColors(filePath: string, source: string): string[] {
  const issues: string[] = [];
  // Strip block and line comments so documentation comments don't false-positive
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  const colorRe = /(#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/g;
  let match: RegExpExecArray | null = colorRe.exec(stripped);
  while (match !== null) {
    issues.push(`${filePath}: raw color literal "${match[0]}" (must use tokens.css variable)`);
    match = colorRe.exec(stripped);
  }
  return issues;
}

function collectFiles(
  dir: string,
  exts: readonly string[],
  excludeDirNames: ReadonlySet<string> = new Set(),
): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (excludeDirNames.has(entry.name)) continue;
      results.push(...collectFiles(full, exts, excludeDirNames));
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

function collectFeatureUiFiles(exts: readonly string[]): string[] {
  const fs = getNodeFs();
  const path = getNodePath();
  const featuresDir = path.join(getRepoRoot(), 'src', 'features');
  if (!fs.existsSync(featuresDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(featuresDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const uiDir = path.join(featuresDir, entry.name, 'ui');
    if (fs.existsSync(uiDir)) {
      results.push(...collectFiles(uiDir, exts));
    }
  }
  return results;
}

describe('src/ui, src/app & src/features/*/ui — AST literal scanner & raw-color audit (F5)', () => {
  it('finds zero hardcoded JSX text or user-facing attribute string/template literals', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const files = [
      ...collectFiles(path.join(root, 'src', 'ui'), ['.tsx'], new Set(['strings'])),
      ...collectFiles(path.join(root, 'src', 'app'), ['.tsx'], new Set(['gallery'])),
      ...collectFeatureUiFiles(['.tsx']),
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

  it('finds zero raw hex/rgb/hsl color literals in src/ui, src/app, and src/features/*/ui CSS modules and TSX files', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();
    const files = [
      ...collectFiles(path.join(root, 'src', 'ui'), ['.tsx', '.css']),
      ...collectFiles(path.join(root, 'src', 'app'), ['.tsx', '.css']),
      ...collectFeatureUiFiles(['.tsx', '.css']),
    ];

    const allIssues: string[] = [];
    for (const file of files) {
      const rel = path.relative(root, file).replaceAll('\\', '/');
      const src = fs.readFileSync(file, 'utf8');
      allIssues.push(...scanForRawColors(rel, src));
    }
    expect(allIssues).toEqual([]);
  });

  it('catches multi-line JSX text, alt, expression-container string/template literals, and allows symbols/shortcuts/comments/URLs', () => {
    const broken = `
      // Comment mentioning aria-label="Ignored" and https://example.com
      export function Probe({ n }: { n: number }) {
        return (
          <div>
            <img alt="Notebook cover" src="https://example.com/a.png" />
            <button
              aria-label={'Save now'}
              aria-description={\`Item \${n} ready\`}
              aria-roledescription="panel"
              aria-valuetext="Half full"
              title="Hover tip"
              placeholder={'Search here'}
            >
              Multi-line
              button label
            </button>
          </div>
        );
      }
    `;
    const issues = scanTsxForInlineLiterals('probe.tsx', broken);
    expect(issues.length).toBe(8);
    expect(issues.some((m) => m.includes('alt="Notebook cover"'))).toBe(true);
    expect(issues.some((m) => m.includes('aria-label="Save now"'))).toBe(true);
    expect(issues.some((m) => m.includes('aria-description'))).toBe(true);
    expect(issues.some((m) => m.includes('aria-roledescription="panel"'))).toBe(true);
    expect(issues.some((m) => m.includes('aria-valuetext="Half full"'))).toBe(true);
    expect(issues.some((m) => m.includes('title="Hover tip"'))).toBe(true);
    expect(issues.some((m) => m.includes('placeholder="Search here"'))).toBe(true);
    expect(issues.some((m) => m.includes('Multi-line'))).toBe(true);

    // Allowed: punctuation/symbols without letters & modifier-glyph shortcuts (⌘Z, ⇧⌘Z, ⌘F)
    const allowed = `
      export function Ok() {
        return (
          <div>
            <span>+</span>
            <span>−</span>
            <kbd>⌘Z</kbd>
            <kbd>⇧⌘Z</kbd>
            <span aria-label="⌘F">100%</span>
          </div>
        );
      }
    `;
    expect(scanTsxForInlineLiterals('ok.tsx', allowed)).toEqual([]);

    const colorIssues = scanForRawColors(
      'probe.module.css',
      '.x { color: #9373D1; background: rgb(0, 0, 0); }',
    );
    expect(colorIssues.length).toBe(2);
  });
});
