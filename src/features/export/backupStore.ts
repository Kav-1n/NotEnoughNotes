/**
 * The PDF backups run's state (B7 item 11, `SYNC-3`), shared by the lazy runner (`backupExporter.ts`) and the export
 * host's pill. Dependency-free and tiny: the library entry may import it.
 */

export type BackupPhase = 'running' | 'done' | 'partial' | 'cancelled';

export interface BackupState {
  /** Changes with every run, so the pill remounts. */
  readonly id: number;
  readonly phase: BackupPhase;
  /** Notebooks handled so far (exported or failed). */
  readonly done: number;
  /** Notebooks written (to Drive's `Exports/` or a local file). */
  readonly exported: number;
  readonly total: number;
}

let state: BackupState | null = null;
let controller: AbortController | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: BackupState | null): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

export function backupState(): BackupState | null {
  return state;
}

export function subscribeBackup(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isBackupRunning(): boolean {
  return state?.phase === 'running';
}

/** Starts a run of `total` notebooks; null while another run is going. The signal aborts on `cancelBackups`. */
export function startBackupRun(total: number): AbortSignal | null {
  if (isBackupRunning()) return null;
  controller = new AbortController();
  set({ id: nextId++, phase: 'running', done: 0, exported: 0, total: Math.max(0, total) });
  return controller.signal;
}

export function reportBackup(done: number, exported: number): void {
  if (state?.phase !== 'running') return;
  set({ ...state, done: Math.min(state.total, done), exported: Math.min(state.total, exported) });
}

/** Ends the running run; the pill then shows the outcome until it is dismissed. */
export function finishBackupRun(phase: Exclude<BackupPhase, 'running'>): void {
  if (state?.phase !== 'running') return;
  controller = null;
  set({ ...state, phase });
}

/** The pill's Cancel: the runner stops after terminating the current export's worker. */
export function cancelBackups(): void {
  controller?.abort();
}

/** Hides a finished run's pill; a running run stays. */
export function dismissBackups(): void {
  if (state === null || state.phase === 'running') return;
  set(null);
}

/** Test helper. */
export function resetBackupStoreForTests(): void {
  controller?.abort();
  controller = null;
  state = null;
  nextId = 1;
  listeners.clear();
}
