import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveNpmInvocation } from './npm.ts';

describe('scripts/npm.ts', () => {
  it('uses process.env.npm_execpath with node when pointing to npm-cli.js', () => {
    const inv = resolveNpmInvocation(
      ['audit', '--omit=dev'],
      { npm_execpath: 'C:\\custom\\npm\\bin\\npm-cli.js' },
      'C:\\node\\node.exe',
    );
    expect(inv).toEqual({
      command: 'C:\\node\\node.exe',
      args: ['C:\\custom\\npm\\bin\\npm-cli.js', 'audit', '--omit=dev'],
      shell: false,
    });
  });

  it('handles binary or .cmd npm_execpath values directly', () => {
    const unixBin = resolveNpmInvocation(
      ['ls'],
      { npm_execpath: '/usr/local/bin/npm' },
      '/usr/local/bin/node',
    );
    expect(unixBin).toEqual({
      command: '/usr/local/bin/npm',
      args: ['ls'],
      shell: false,
    });

    const winCmd = resolveNpmInvocation(
      ['ls'],
      { npm_execpath: 'C:\\npm\\npm.cmd' },
      'C:\\node\\node.exe',
    );
    expect(winCmd).toEqual({
      command: 'C:\\npm\\npm.cmd',
      args: ['ls'],
      shell: true,
    });
  });

  it('falls back to node_modules/npm/bin/npm-cli.js beside execPath when npm_execpath is unset', () => {
    const execPath = path.join('C:', 'tools', 'node26', 'node.exe');
    const inv = resolveNpmInvocation(['run', 'lint'], {}, execPath);
    expect(inv).toEqual({
      command: execPath,
      args: [
        path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
        'run',
        'lint',
      ],
      shell: false,
    });
  });
});
