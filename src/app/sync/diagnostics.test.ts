import { describe, expect, it } from 'vitest';
import {
  createSyncDiagnostics,
  SYNC_DIAGNOSTICS_LIMIT,
  type SyncDiagnosticEntry,
} from './diagnostics';

describe('createSyncDiagnostics', () => {
  it('records the source, code, time and detail, omitting an absent detail', () => {
    let now = 100;
    const seen: SyncDiagnosticEntry[] = [];
    const diagnostics = createSyncDiagnostics({
      now: () => now,
      onEntry: (entry) => {
        seen.push(entry);
      },
    });
    diagnostics.record('engine', 'drive.retry', { status: 503, attempt: 2 });
    now = 200;
    diagnostics.record('auth', 'auth.verified');
    expect(diagnostics.entries()).toEqual([
      { at: 100, source: 'engine', code: 'drive.retry', detail: { status: 503, attempt: 2 } },
      { at: 200, source: 'auth', code: 'auth.verified' },
    ]);
    expect('detail' in (diagnostics.entries()[1] ?? {})).toBe(false);
    expect(seen).toEqual(diagnostics.entries());
  });

  it('keeps only the newest entries and returns copies', () => {
    const diagnostics = createSyncDiagnostics({ now: () => 0, limit: 3 });
    for (const code of ['a', 'b', 'c', 'd', 'e']) diagnostics.record('app', code);
    const entries = diagnostics.entries();
    expect(entries.map((entry) => entry.code)).toEqual(['c', 'd', 'e']);
    (entries as SyncDiagnosticEntry[]).length = 0;
    expect(diagnostics.entries()).toHaveLength(3);
  });

  it('defaults to a bounded log', () => {
    const diagnostics = createSyncDiagnostics({ now: () => 0 });
    for (let i = 0; i < SYNC_DIAGNOSTICS_LIMIT + 10; i++)
      diagnostics.record('renewal', `r${String(i)}`);
    expect(diagnostics.entries()).toHaveLength(SYNC_DIAGNOSTICS_LIMIT);
    expect(diagnostics.entries()[0]?.code).toBe('r10');
  });
});
