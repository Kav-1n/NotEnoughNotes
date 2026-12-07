/**
 * Test-only access to Node.js `fs` and `path` built-ins via `process.getBuiltinModule` (Node 22.3+).
 * Used by node-environment Vitest suites (e.g., string catalog parity and inline-literal checks)
 * without importing `node:*` built-ins inside `src/` (preserving `tsconfig.app.json` and ESLint boundaries).
 */

export interface NodeFsLike {
  readFileSync(filePath: string, encoding: 'utf8'): string;
  readdirSync(
    dirPath: string,
    options: { withFileTypes: true },
  ): readonly {
    readonly name: string;
    isDirectory(): boolean;
    isFile(): boolean;
  }[];
  existsSync(filePath: string): boolean;
}

export interface NodePathLike {
  resolve(...segments: string[]): string;
  join(...segments: string[]): string;
  relative(from: string, to: string): string;
}

interface NodeProcessLike {
  cwd(): string;
  getBuiltinModule?(id: string): unknown;
}

function getNodeProcess(): NodeProcessLike {
  const proc = (globalThis as unknown as { process?: NodeProcessLike }).process;
  if (!proc || typeof proc.getBuiltinModule !== 'function') {
    throw new Error('Node.js process.getBuiltinModule is unavailable in this environment.');
  }
  return proc;
}

export function getNodeFs(): NodeFsLike {
  const mod = getNodeProcess().getBuiltinModule?.('node:fs');
  if (!mod) {
    throw new Error('Failed to load node:fs via process.getBuiltinModule.');
  }
  return mod as NodeFsLike;
}

export function getNodePath(): NodePathLike {
  const mod = getNodeProcess().getBuiltinModule?.('node:path');
  if (!mod) {
    throw new Error('Failed to load node:path via process.getBuiltinModule.');
  }
  return mod as NodePathLike;
}

export interface TsNodeLike {
  readonly kind: number;
}

export interface TsJsxTextLike extends TsNodeLike {
  readonly text: string;
}

export interface TsIdentifierLike extends TsNodeLike {
  readonly text: string;
}

export interface TsJsxAttributeLike extends TsNodeLike {
  readonly name: TsIdentifierLike;
  readonly initializer?: TsNodeLike | undefined;
}

export interface TsStringLiteralLike extends TsNodeLike {
  readonly text: string;
}

export interface TsJsxExpressionLike extends TsNodeLike {
  readonly expression?: TsNodeLike | undefined;
}

export interface TsTemplateSpanLike extends TsNodeLike {
  readonly literal: TsStringLiteralLike;
}

export interface TsTemplateExpressionLike extends TsNodeLike {
  readonly head: TsStringLiteralLike;
  readonly templateSpans: readonly TsTemplateSpanLike[];
}

export interface TsSourceFileLike extends TsNodeLike {
  getLineAndCharacterOfPosition(pos: number): { readonly line: number; readonly character: number };
}

export interface TsCompilerLike {
  readonly ScriptTarget: { readonly Latest: number };
  readonly ScriptKind: { readonly TSX: number };
  createSourceFile(
    fileName: string,
    sourceText: string,
    languageVersion: number,
    setParentNodes?: boolean,
    scriptKind?: number,
  ): TsSourceFileLike;
  forEachChild<T>(node: TsNodeLike, cbNode: (node: TsNodeLike) => T | undefined): T | undefined;
  isJsxText(node: TsNodeLike): node is TsJsxTextLike;
  isJsxAttribute(node: TsNodeLike): node is TsJsxAttributeLike;
  isStringLiteral(node: TsNodeLike): node is TsStringLiteralLike;
  isNoSubstitutionTemplateLiteral(node: TsNodeLike): node is TsStringLiteralLike;
  isTemplateExpression(node: TsNodeLike): node is TsTemplateExpressionLike;
  isJsxExpression(node: TsNodeLike): node is TsJsxExpressionLike;
  isIdentifier(node: TsNodeLike): node is TsIdentifierLike;
}

interface NodeModuleBuiltinLike {
  createRequire(filename: string): (id: string) => unknown;
}

export function getTypeScript(): TsCompilerLike {
  const mod = getNodeProcess().getBuiltinModule?.('node:module') as
    | NodeModuleBuiltinLike
    | undefined;
  if (!mod || typeof mod.createRequire !== 'function') {
    throw new Error('Failed to load node:module via process.getBuiltinModule.');
  }
  const path = getNodePath();
  const req = mod.createRequire(path.join(getRepoRoot(), 'package.json'));
  return req('typescript') as TsCompilerLike;
}

export function getRepoRoot(): string {
  return getNodeProcess().cwd();
}
