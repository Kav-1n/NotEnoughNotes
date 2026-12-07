import path from 'node:path';

export interface NpmInvocation {
  readonly command: string;
  readonly args: string[];
  readonly shell: boolean;
}

/**
 * Resolves how to invoke the active npm CLI across `ci.ts`, `audit.ts`, and `check-deps.ts`.
 * Prefers `env.npm_execpath` when set (populated by `npm run`), falling back to the bundled
 * `node_modules/npm/bin/npm-cli.js` beside `process.execPath`.
 */
export function resolveNpmInvocation(
  npmArgs: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
  execPath: string = process.execPath,
): NpmInvocation {
  const npmExecPath = env.npm_execpath?.trim();
  if (npmExecPath) {
    if (/\.(?:m|c)?js$/i.test(npmExecPath)) {
      return {
        command: execPath,
        args: [npmExecPath, ...npmArgs],
        shell: false,
      };
    }
    const isWindowsBatch = /\.(?:cmd|bat)$/i.test(npmExecPath);
    return {
      command: npmExecPath,
      args: [...npmArgs],
      shell: isWindowsBatch,
    };
  }

  const fallbackCli = path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  return {
    command: execPath,
    args: [fallbackCli, ...npmArgs],
    shell: false,
  };
}
