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

export function getRepoRoot(): string {
  return getNodeProcess().cwd();
}
