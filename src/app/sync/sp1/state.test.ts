import { describe, expect, it } from 'vitest';
import {
  clearRunState,
  loadRunState,
  newRunState,
  parseRunState,
  saveRunState,
  SP1_ACTIVE_KEY,
  SP1_RUN_KEY,
  type Sp1RunState,
  type Sp1StateStorage,
} from './state';

class MemoryStorage implements Sp1StateStorage {
  readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const throwing: Sp1StateStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('quota');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

function fullRun(): Sp1RunState {
  return {
    ...newRunState(1000),
    step: 'segC',
    navStartedAt: 2000,
    oldExpiresAt: 3000,
    results: {
      'redirect.signIn': {
        outcome: 'passed',
        evidence: { status: 'ok' },
        note: null,
        durationMs: 5,
        at: 1500,
      },
    },
    folderId: 'folder-1',
    probeFileId: 'probe-1',
    fileIds: ['f-1', 'f-2'],
    pkce: { state: 'st-1', verifier: 'v-1', createdAt: 1800 },
    diagnostics: ['pass1.ok'],
    cspViolations: [{ directive: 'connect-src' }],
    notice: 'Signing in again.',
    finishing: true,
  };
}

describe('SP1a run state', () => {
  it('round-trips through storage', () => {
    const storage = new MemoryStorage();
    expect(loadRunState(storage)).toBeNull();
    saveRunState(storage, fullRun());
    expect(loadRunState(storage)).toEqual(fullRun());
    storage.setItem(SP1_ACTIVE_KEY, '1');
    clearRunState(storage);
    expect(storage.map.size).toBe(0);
  });

  it('starts a new run ready, with nothing recorded', () => {
    expect(newRunState(42)).toMatchObject({
      v: 1,
      startedAt: 42,
      step: 'ready',
      results: {},
      fileIds: [],
      pkce: null,
      finishing: false,
    });
  });

  it.each([
    ['nothing stored', null],
    ['broken JSON', '{'],
    ['another version', JSON.stringify({ ...newRunState(1), v: 2 })],
    ['an unknown step', JSON.stringify({ ...newRunState(1), step: 'teleport' })],
    ['no start time', JSON.stringify({ ...newRunState(1), startedAt: 'soon' })],
    ['an array', '[]'],
  ])('rejects %s', (_label, raw) => {
    expect(parseRunState(raw)).toBeNull();
  });

  it('keeps the valid parts of a damaged record', () => {
    const parsed = parseRunState(
      JSON.stringify({
        ...newRunState(1),
        navStartedAt: 'later',
        results: {
          'redirect.signIn': { outcome: 'passed', evidence: {}, note: 7, durationMs: 'x', at: 5 },
          'auth.userinfo': { outcome: 'great', evidence: {}, at: 5 },
          'drive.folder': { outcome: 'passed', evidence: [], at: 5 },
          'not.a.check': { outcome: 'passed', evidence: {}, at: 5 },
        },
        folderId: '',
        fileIds: ['a', 3, '', 'b'],
        pkce: { state: 's', verifier: '', createdAt: 1 },
        diagnostics: 'nope',
        cspViolations: [{ directive: 'img-src' }, 'text'],
        finishing: 'yes',
      }),
    );
    expect(parsed).toMatchObject({
      navStartedAt: null,
      results: { 'redirect.signIn': { outcome: 'passed', note: null, durationMs: null, at: 5 } },
      folderId: null,
      fileIds: ['a', 'b'],
      pkce: null,
      diagnostics: [],
      cspViolations: [{ directive: 'img-src' }],
      finishing: false,
    });
    expect(Object.keys(parsed?.results ?? {})).toEqual(['redirect.signIn']);
  });

  it('keeps only the newest diagnostics and file ids', () => {
    const parsed = parseRunState(
      JSON.stringify({
        ...newRunState(1),
        diagnostics: Array.from({ length: 120 }, (_, i) => `d${String(i)}`),
        fileIds: Array.from({ length: 60 }, (_, i) => `f${String(i)}`),
      }),
    );
    expect(parsed?.diagnostics).toHaveLength(100);
    expect(parsed?.diagnostics[0]).toBe('d20');
    expect(parsed?.fileIds).toHaveLength(50);
  });

  it('keeps running when storage is blocked or full', () => {
    expect(loadRunState(throwing)).toBeNull();
    expect(() => {
      saveRunState(throwing, newRunState(1));
    }).not.toThrow();
    expect(() => {
      clearRunState(throwing);
    }).not.toThrow();
  });

  it('stores under the documented keys', () => {
    const storage = new MemoryStorage();
    saveRunState(storage, newRunState(1));
    expect([...storage.map.keys()]).toEqual([SP1_RUN_KEY]);
  });
});
