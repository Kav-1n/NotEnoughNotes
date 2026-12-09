/**
 * Unit tests of the PDF backups (B7 item 11, [SYNC-3] under R8: exporter unit tests only): the run state the pill
 * reads, one As shown export of every notebook to Drive's `Exports/` while signed in or else to a dated local file,
 * the idle blocker, the held editor installs, a failed notebook, cancel at each await, and one run at a time.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BACKUP_BLOCKER_ID, runPdfBackups, type PdfBackupDeps } from './backupExporter';
import {
  backupState,
  cancelBackups,
  dismissBackups,
  finishBackupRun,
  isBackupRunning,
  reportBackup,
  resetBackupStoreForTests,
  startBackupRun,
  subscribeBackup,
  type BackupState,
} from './backupStore';
import type { RequestBlob } from './plan';
import type { ExportIdleBlocker, ExportServices, WriteExport } from './runtime';
import type { NotebookPdf, NotebookPdfDeps, NotebookPdfRequest } from './session';

afterEach(() => {
  resetBackupStoreForTests();
  vi.restoreAllMocks();
});

interface Notebook {
  readonly id: string;
  readonly title: string;
}

type ExportPdf = (deps: NotebookPdfDeps, request: NotebookPdfRequest) => Promise<NotebookPdf>;

interface HarnessOptions {
  readonly notebooks: readonly Notebook[];
  /** The log to write to (tests that write to it from their fakes create it first). */
  readonly log?: string[];
  /** Answers each export; the default resolves with the notebook's file. */
  readonly exportPdf?: (notebook: Notebook, request: NotebookPdfRequest) => Promise<NotebookPdf>;
  /** The writer `deps.writeExport` hands out for each notebook; absent leaves `writeExport` out. */
  readonly writer?: (() => WriteExport | null) | undefined;
  readonly loadEditorInstalls?: () => Promise<() => void>;
}

interface Harness {
  readonly deps: PdfBackupDeps;
  readonly services: ExportServices;
  /** What happened, in order. */
  readonly log: string[];
  /** Every state the pill saw. */
  readonly states: (BackupState | null)[];
  readonly blockers: ExportIdleBlocker[];
  readonly requests: NotebookPdfRequest[];
  readonly exportDeps: NotebookPdfDeps[];
}

const createWorker = (): Worker => {
  throw new Error('the fake export starts no worker');
};
const requestBlob: RequestBlob = () => Promise.reject(new Error('no blobs in these tests'));

function pdfOf(notebook: Notebook): NotebookPdf {
  return {
    notebookId: notebook.id,
    title: notebook.title,
    file: {
      name: `${notebook.title} – 2026-12-08.pdf`,
      blob: new Blob(['%PDF-1.7'], { type: 'application/pdf' }),
    },
    skipped: 0,
    encrypted: false,
  };
}

function abortError(): DOMException {
  return new DOMException('The export was cancelled.', 'AbortError');
}

function harness(options: HarnessOptions): Harness {
  const log = options.log ?? [];
  const states: (BackupState | null)[] = [];
  const blockers: ExportIdleBlocker[] = [];
  const requests: NotebookPdfRequest[] = [];
  const exportDeps: NotebookPdfDeps[] = [];
  subscribeBackup(() => {
    states.push(backupState());
  });
  const services = {
    library: { accessor: { notebooks: { list: () => options.notebooks } } },
    idle: {
      registerBlocker(blocker: ExportIdleBlocker) {
        blockers.push(blocker);
        log.push(`register ${blocker.id}`);
        const off = blocker.subscribe(() => log.push(`busy ${String(blocker.isBusy())}`));
        return () => {
          off();
          log.push('unregister');
        };
      },
    },
    bridge: {
      share: () => Promise.reject(new Error('backups never share')),
      saveFile: (blob: Blob, name: string) => {
        log.push(`file ${name} ${blob.type}`);
        return Promise.resolve();
      },
    },
  } as unknown as ExportServices;
  const exportPdf: ExportPdf = (deps, request) => {
    exportDeps.push(deps);
    requests.push(request);
    log.push(`export ${request.notebookId} busy=${String(blockers[0]?.isBusy())}`);
    const notebook = options.notebooks.find((nb) => nb.id === request.notebookId);
    if (notebook === undefined) return Promise.reject(new Error('unknown notebook'));
    return options.exportPdf !== undefined
      ? options.exportPdf(notebook, request)
      : Promise.resolve(pdfOf(notebook));
  };
  const deps: PdfBackupDeps = {
    services: () => services,
    createWorker,
    loadEditorInstalls:
      options.loadEditorInstalls ??
      (() => {
        log.push('hold');
        return Promise.resolve(() => log.push('release'));
      }),
    requestBlob,
    writeExport: options.writer,
    exportPdf,
  };
  return { deps, services, log, states, blockers, requests, exportDeps };
}

/** A Drive writer that logs each file. */
function driveWriter(log: string[]): WriteExport {
  return (notebookId, title, pdf) => {
    log.push(`drive ${notebookId} ${title} ${pdf.type}`);
    return Promise.resolve();
  };
}

function counts(states: readonly (BackupState | null)[]): string[] {
  return states.map((state) =>
    state === null
      ? 'null'
      : `${state.phase} ${String(state.done)}/${String(state.exported)}/${String(state.total)}`,
  );
}

const ALPHA: Notebook = { id: 'nb-a', title: 'Alpha' };
const BETA: Notebook = { id: 'nb-b', title: 'Beta' };
const GAMMA: Notebook = { id: 'nb-c', title: 'Gamma' };

describe('backupStore', () => {
  it('runs one backup at a time, clamps its counts and keeps the outcome until it is dismissed', () => {
    const seen: string[] = [];
    const off = subscribeBackup(() => seen.push(...counts([backupState()])));
    expect(backupState()).toBeNull();
    expect(isBackupRunning()).toBe(false);

    const signal = startBackupRun(3);
    expect(signal?.aborted).toBe(false);
    expect(backupState()).toEqual({ id: 1, phase: 'running', done: 0, exported: 0, total: 3 });
    expect(isBackupRunning()).toBe(true);
    expect(startBackupRun(5)).toBeNull();

    reportBackup(2, 1);
    reportBackup(9, 9);
    dismissBackups();
    expect(isBackupRunning()).toBe(true);

    cancelBackups();
    expect(signal?.aborted).toBe(true);
    finishBackupRun('cancelled');
    expect(isBackupRunning()).toBe(false);

    // A finished run takes no more reports, and a second finish or cancel changes nothing.
    reportBackup(1, 1);
    finishBackupRun('done');
    cancelBackups();
    expect(backupState()).toEqual({ id: 1, phase: 'cancelled', done: 3, exported: 3, total: 3 });

    dismissBackups();
    dismissBackups();
    expect(backupState()).toBeNull();
    expect(seen).toEqual([
      'running 0/0/3',
      'running 2/1/3',
      'running 3/3/3',
      'cancelled 3/3/3',
      'null',
    ]);

    off();
    expect(startBackupRun(-2)?.aborted).toBe(false);
    expect(backupState()).toEqual({ id: 2, phase: 'running', done: 0, exported: 0, total: 0 });
    expect(seen).toHaveLength(5);
  });

  it('resets for the next test by aborting the running run', () => {
    const signal = startBackupRun(1);
    resetBackupStoreForTests();
    expect(signal?.aborted).toBe(true);
    expect(backupState()).toBeNull();
    expect(startBackupRun(1)).not.toBeNull();
    expect(backupState()?.id).toBe(1);
  });
});

describe('runPdfBackups', () => {
  it('writes every notebook As shown to Drive while signed in, holding the installs and the idle blocker', async () => {
    const log: string[] = [];
    const h = harness({ log, notebooks: [ALPHA, BETA], writer: () => driveWriter(log) });

    const result = await runPdfBackups(h.deps);

    expect(result).toEqual({ exported: 2, failed: 0, total: 2, cancelled: false });
    expect(h.log).toEqual([
      `register ${BACKUP_BLOCKER_ID}`,
      'hold',
      'export nb-a busy=true',
      'drive nb-a Alpha application/pdf',
      'export nb-b busy=true',
      'drive nb-b Beta application/pdf',
      'busy false',
      'unregister',
      'release',
    ]);
    expect(BACKUP_BLOCKER_ID).toBe('b7.backups');
    expect(
      h.requests.map(({ notebookId, pageIds, options }) => ({ notebookId, pageIds, options })),
    ).toEqual([
      { notebookId: 'nb-a', pageIds: null, options: { style: 'asShown', includeLines: true } },
      { notebookId: 'nb-b', pageIds: null, options: { style: 'asShown', includeLines: true } },
    ]);
    expect(h.requests[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(h.requests[0]?.signal).toBe(h.requests[1]?.signal);
    expect(h.exportDeps[0]).toEqual({ services: h.services, createWorker, requestBlob });
    expect(counts(h.states)).toEqual([
      'running 0/0/2',
      'running 1/1/2',
      'running 2/2/2',
      'done 2/2/2',
    ]);
  });

  it('saves dated local files without Drive, and switches to files when Drive signs out during the run', async () => {
    let signedIn = true;
    const log: string[] = [];
    const h = harness({
      log,
      notebooks: [ALPHA, BETA],
      writer: () => (signedIn ? driveWriter(log) : null),
      exportPdf: (notebook) => {
        if (notebook.id === BETA.id) signedIn = false;
        return Promise.resolve(pdfOf(notebook));
      },
    });
    expect(await runPdfBackups(h.deps)).toEqual({
      exported: 2,
      failed: 0,
      total: 2,
      cancelled: false,
    });
    expect(h.log.filter((line) => /^(drive|file) /.test(line))).toEqual([
      'drive nb-a Alpha application/pdf',
      'file Beta – 2026-12-08.pdf application/pdf',
    ]);

    resetBackupStoreForTests();
    const offline = harness({ notebooks: [GAMMA] });
    expect(await runPdfBackups(offline.deps)).toEqual({
      exported: 1,
      failed: 0,
      total: 1,
      cancelled: false,
    });
    expect(offline.log).toContain('file Gamma – 2026-12-08.pdf application/pdf');
  });

  it('keeps going after a notebook fails to export or to write, and ends partial', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log: string[] = [];
    const h = harness({
      log,
      notebooks: [ALPHA, BETA, GAMMA],
      writer: () => (notebookId, title, pdf) =>
        notebookId === GAMMA.id
          ? Promise.reject(new Error('quota'))
          : driveWriter(log)(notebookId, title, pdf),
      exportPdf: (notebook) =>
        notebook.id === BETA.id
          ? Promise.reject(new Error('boom'))
          : Promise.resolve(pdfOf(notebook)),
    });

    expect(await runPdfBackups(h.deps)).toEqual({
      exported: 1,
      failed: 2,
      total: 3,
      cancelled: false,
    });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(counts(h.states)).toEqual([
      'running 0/0/3',
      'running 1/1/3',
      'running 2/1/3',
      'running 3/1/3',
      'partial 3/1/3',
    ]);
    expect(h.log.slice(-3)).toEqual(['busy false', 'unregister', 'release']);
  });

  it('stops when cancelled during an export, and writes nothing after it', async () => {
    const log: string[] = [];
    const h = harness({
      log,
      notebooks: [ALPHA, BETA, GAMMA],
      writer: () => driveWriter(log),
      exportPdf: (notebook, request) => {
        if (notebook.id !== BETA.id) return Promise.resolve(pdfOf(notebook));
        return new Promise((_resolve, reject) => {
          request.signal?.addEventListener('abort', () => {
            reject(abortError());
          });
          cancelBackups();
        });
      },
    });

    expect(await runPdfBackups(h.deps)).toEqual({
      exported: 1,
      failed: 0,
      total: 3,
      cancelled: true,
    });
    expect(h.requests.map((request) => request.notebookId)).toEqual(['nb-a', 'nb-b']);
    expect(h.log.filter((line) => line.startsWith('drive '))).toEqual([
      'drive nb-a Alpha application/pdf',
    ]);
    expect(counts(h.states).slice(-2)).toEqual(['running 1/1/3', 'cancelled 1/1/3']);
    expect(h.log.slice(-3)).toEqual(['busy false', 'unregister', 'release']);
  });

  it('writes nothing when cancelled after an export finishes or while the installs load', async () => {
    const lateLog: string[] = [];
    const late = harness({
      log: lateLog,
      notebooks: [ALPHA, BETA],
      writer: () => driveWriter(lateLog),
      exportPdf: (notebook) => {
        cancelBackups();
        return Promise.resolve(pdfOf(notebook));
      },
    });
    expect(await runPdfBackups(late.deps)).toEqual({
      exported: 0,
      failed: 0,
      total: 2,
      cancelled: true,
    });
    expect(late.log.some((line) => line.startsWith('drive '))).toBe(false);
    expect(backupState()?.phase).toBe('cancelled');

    resetBackupStoreForTests();
    const earlyLog: string[] = [];
    const early = harness({
      log: earlyLog,
      notebooks: [ALPHA],
      loadEditorInstalls: () => {
        cancelBackups();
        return Promise.resolve(() => earlyLog.push('release'));
      },
    });
    expect(await runPdfBackups(early.deps)).toEqual({
      exported: 0,
      failed: 0,
      total: 1,
      cancelled: true,
    });
    expect(early.requests).toEqual([]);
    expect(early.log.slice(-3)).toEqual(['busy false', 'unregister', 'release']);
  });

  it('ends the run at an AbortError from the export worker', async () => {
    const h = harness({
      notebooks: [ALPHA, BETA],
      exportPdf: () => Promise.reject(abortError()),
    });
    expect(await runPdfBackups(h.deps)).toEqual({
      exported: 0,
      failed: 0,
      total: 2,
      cancelled: false,
    });
    expect(h.requests).toHaveLength(1);
    expect(backupState()?.phase).toBe('partial');
  });

  it('finishes an empty library as done, and runs once at a time', async () => {
    const empty = harness({ notebooks: [] });
    expect(await runPdfBackups(empty.deps)).toEqual({
      exported: 0,
      failed: 0,
      total: 0,
      cancelled: false,
    });
    expect(counts(empty.states)).toEqual(['running 0/0/0', 'done 0/0/0']);

    resetBackupStoreForTests();
    const pending: { finish?: () => void } = {};
    const slow = harness({
      notebooks: [ALPHA],
      exportPdf: (notebook) =>
        new Promise((resolve) => {
          pending.finish = () => {
            resolve(pdfOf(notebook));
          };
        }),
    });
    const first = runPdfBackups(slow.deps);
    await vi.waitFor(() => {
      expect(slow.requests).toHaveLength(1);
    });
    const services = vi.spyOn(slow.deps, 'services');
    expect(await runPdfBackups(slow.deps)).toBeNull();
    expect(services).not.toHaveBeenCalled();
    pending.finish?.();
    expect(await first).toEqual({ exported: 1, failed: 0, total: 1, cancelled: false });
  });

  it('still ends the run and lets go of the blocker when the installs fail to load', async () => {
    const h = harness({
      notebooks: [ALPHA],
      loadEditorInstalls: () => Promise.reject(new Error('chunk failed')),
    });
    await expect(runPdfBackups(h.deps)).rejects.toThrow('chunk failed');
    expect(h.log).toEqual([`register ${BACKUP_BLOCKER_ID}`, 'busy false', 'unregister']);
    expect(backupState()?.phase).toBe('partial');
    expect(isBackupRunning()).toBe(false);
  });
});
