import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PORT_MAX, PORT_MIN, REPO_ROOT, derivePortFromPath, resolvePort } from './port.ts';

describe('scripts/port.ts', () => {
  it('derives deterministic ports inside 5310..5809', () => {
    const samples = [
      'C:\\Users\\kav1n\\orca\\workspaces\\NotEnoughNotes\\b0-scaffold',
      'C:\\Users\\kav1n\\orca\\workspaces\\NotEnoughNotes\\b1-ink',
      'C:\\Users\\kav1n\\orca\\workspaces\\NotEnoughNotes\\b2-model',
      'C:\\Users\\kav1n\\orca\\workspaces\\fitnessAppAttempt\\sixgill',
    ];

    for (const p of samples) {
      const port = derivePortFromPath(p);
      expect(port).toBeGreaterThanOrEqual(PORT_MIN);
      expect(port).toBeLessThanOrEqual(PORT_MAX);
      expect(derivePortFromPath(p)).toBe(port);
    }
  });

  it('normalizes Windows path casing and slash direction identically', () => {
    const a = derivePortFromPath('C:\\Users\\Kav1n\\Repo\\Worktree');
    const b = derivePortFromPath('c:/users/kav1n/repo/worktree');
    expect(a).toBe(b);
  });

  it('hashes REPO_ROOT resolved from script location regardless of process.cwd()', () => {
    const origCwd = process.cwd();
    try {
      process.chdir(path.join(REPO_ROOT, 'scripts'));
      expect(resolvePort({})).toBe(derivePortFromPath(REPO_ROOT));
    } finally {
      process.chdir(origCwd);
    }
  });

  it('honours E2E_PORT over PORT over derived checkout port and rejects invalid values', () => {
    const fallback = derivePortFromPath('C:\\repo\\b0');
    expect(resolvePort({}, 'C:\\repo\\b0')).toBe(fallback);
    expect(resolvePort({ PORT: '5512' }, 'C:\\repo\\b0')).toBe(5512);
    expect(resolvePort({ E2E_PORT: '5850', PORT: '5512' }, 'C:\\repo\\b0')).toBe(5850);

    expect(() => resolvePort({ E2E_PORT: 'abc' }, 'C:\\repo\\b0')).toThrow(/Invalid E2E_PORT/);
    expect(() => resolvePort({ PORT: '80' }, 'C:\\repo\\b0')).toThrow(/between 1024 and 65535/);
  });
});
