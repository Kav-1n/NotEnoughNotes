import type { SyncEngineDeps } from '@/sync';

/**
 * A bounded in-memory log of sync diagnostics (B11w Deliverable 4). Entries are ids, codes, counts and timestamps
 * only, exactly as the engine, the sign-in provider and the renewal scheduler report them: never a token, header,
 * title, email or payload. Nothing leaves the device; the e2e hook can read it.
 */

export type SyncDiagnosticDetail = Parameters<NonNullable<SyncEngineDeps['onDiagnostic']>>[1];

export type SyncDiagnosticSource = 'engine' | 'auth' | 'renewal' | 'app';

export interface SyncDiagnosticEntry {
  readonly at: number;
  readonly source: SyncDiagnosticSource;
  readonly code: string;
  readonly detail?: SyncDiagnosticDetail;
}

export interface SyncDiagnostics {
  readonly record: (
    source: SyncDiagnosticSource,
    code: string,
    detail?: SyncDiagnosticDetail,
  ) => void;
  readonly entries: () => readonly SyncDiagnosticEntry[];
}

export const SYNC_DIAGNOSTICS_LIMIT = 200;

export function createSyncDiagnostics(options: {
  readonly now: () => number;
  readonly limit?: number;
  readonly onEntry?: ((entry: SyncDiagnosticEntry) => void) | undefined;
}): SyncDiagnostics {
  const limit = Math.max(1, options.limit ?? SYNC_DIAGNOSTICS_LIMIT);
  const log: SyncDiagnosticEntry[] = [];
  return {
    record: (source, code, detail) => {
      const entry: SyncDiagnosticEntry =
        detail === undefined
          ? { at: options.now(), source, code }
          : { at: options.now(), source, code, detail };
      log.push(entry);
      if (log.length > limit) {
        log.splice(0, log.length - limit);
      }
      options.onEntry?.(entry);
    },
    entries: () => [...log],
  };
}
