/**
 * The lazy half of the PDF boot (B7 items 2 and 5, R5b): the library text job waits for an idle moment, compose's
 * `services` and the scan delay, unless an import came first; the pending-import sweep (fix round 1) loads its chunk
 * only when the journal has entries; the Library import loads its pipeline only for chosen files; and the installs
 * lease is one per compose `load`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAccessor } from '@/model';
import { createTestIdleGate, type TestIdleGateHandle } from '@/test/idle';
import { t } from '@/ui/strings';
import type { PdfBootDeps, PdfBootServices } from './boot';
import type { PdfLibraryDeps } from './import';
import { notifyPdfImported, onPdfImported, resetPdfImportEventsForTests } from './importEvents';
import {
  holdInstalls,
  importPickedPdfs,
  SERVICES_RETRY_MS,
  startPdfLaunchJobs,
  startPdfTextJob,
  sweepInterruptedImports,
  TEXT_SCAN_DELAY_MS,
} from './lateBoot';

interface FakeJob {
  readonly prioritise: ReturnType<typeof vi.fn>;
  readonly start: ReturnType<typeof vi.fn>;
  readonly destroy: ReturnType<typeof vi.fn>;
}

const text = vi.hoisted(() => {
  const jobs: FakeJob[] = [];
  return {
    jobs,
    createPdfTextJob: vi.fn((_deps: unknown): FakeJob => {
      const job = { prioritise: vi.fn(), start: vi.fn(), destroy: vi.fn() };
      jobs.push(job);
      return job;
    }),
  };
});
const pipeline = vi.hoisted(() => ({
  importPdfFiles: vi.fn((..._args: unknown[]) => Promise.resolve(['nb-new'])),
}));
const host = vi.hoisted(() => ({ pdfHostStore: { kind: 'the app host store' } }));
const sweep = vi.hoisted(() => ({
  sweepPendingImports: vi.fn((_deps: unknown) => Promise.resolve(['a.pdf'])),
}));

vi.mock('./text', () => ({ createPdfTextJob: text.createPdfTextJob }));
vi.mock('./import', () => ({ importPdfFiles: pipeline.importPdfFiles }));
vi.mock('./hostStore', () => ({ pdfHostStore: host.pdfHostStore }));
vi.mock('./importSweep', () => ({ sweepPendingImports: sweep.sweepPendingImports }));

const journal = vi.hoisted(() => ({ entries: [] as unknown[] }));

const services = {
  store: { name: 'store' },
  docStore: { name: 'docStore' },
  blobStore: { name: 'blobStore' },
  model: { name: 'model' },
  scheduler: { name: 'scheduler' },
  library: { accessor: { name: 'accessor' } as unknown as LibraryAccessor },
  device: {
    get: (key: string) => (key === 'pdf.pendingImports' ? journal.entries : undefined),
    set: () => Promise.resolve(),
  },
} as unknown as PdfBootServices;

function bootDeps(
  idle: TestIdleGateHandle,
  readServices: () => PdfBootServices = () => services,
): PdfBootDeps {
  return {
    createPdfWorker: () => {
      throw new Error('the text job starts no worker here');
    },
    idle,
    services: readServices,
    textScanDelayMs: 1000,
    deleteForever: vi.fn(() => Promise.resolve()),
    showToast: vi.fn(),
  };
}

function onlyJob(): FakeJob {
  expect(text.jobs).toHaveLength(1);
  const job = text.jobs[0];
  if (job === undefined) throw new Error('no job');
  return job;
}

/** Whether nobody listens for import notices any more: a notice then waits for the next subscriber. */
function nobodyListens(): boolean {
  notifyPdfImported('nb-probe', 'h-probe');
  const probe = vi.fn();
  const off = onPdfImported(probe);
  off();
  return probe.mock.calls.some(([notebookId]) => notebookId === 'nb-probe');
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  text.jobs.length = 0;
  journal.entries = [];
  resetPdfImportEventsForTests();
});

describe('sweepInterruptedImports (fix round 1)', () => {
  it('loads nothing more while the journal is empty', async () => {
    await sweepInterruptedImports(bootDeps(createTestIdleGate(true)), new AbortController().signal);
    expect(sweep.sweepPendingImports).not.toHaveBeenCalled();
  });

  it('waits for an idle moment and the services, then runs the sweep with the boot deps', async () => {
    journal.entries = [{ notebookId: 'nb-1', filename: 'a.pdf', startedAt: 1 }];
    const idle = createTestIdleGate(false);
    let composed = false;
    const deps = bootDeps(idle, () => {
      if (!composed) throw new ReferenceError('services is not defined yet');
      return services;
    });
    const controller = new AbortController();
    const running = sweepInterruptedImports(deps, controller.signal);
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS * 2);
    idle.setIdle(true);
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS * 2);
    expect(sweep.sweepPendingImports).not.toHaveBeenCalled();

    composed = true;
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS);
    await running;
    expect(sweep.sweepPendingImports).toHaveBeenCalledTimes(1);
    expect(sweep.sweepPendingImports).toHaveBeenCalledWith({
      services,
      locks: undefined,
      deleteForever: deps.deleteForever,
      showToast: deps.showToast,
      signal: controller.signal,
    });
  });

  it('stops without sweeping when aborted while it waits for the services', async () => {
    journal.entries = [{ notebookId: 'nb-1', filename: 'a.pdf', startedAt: 1 }];
    const controller = new AbortController();
    const running = sweepInterruptedImports(
      bootDeps(createTestIdleGate(true), () => {
        throw new ReferenceError('services is not defined yet');
      }),
      controller.signal,
    );
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS / 2);
    controller.abort();
    await expect(running).resolves.toBeUndefined();
    expect(sweep.sweepPendingImports).not.toHaveBeenCalled();
  });
});

describe('startPdfLaunchJobs', () => {
  it('runs the sweep beside the text job and only logs a failed sweep', async () => {
    journal.entries = [{ notebookId: 'nb-1', filename: 'a.pdf', startedAt: 1 }];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failure = new Error('the sweep chunk did not load');
    sweep.sweepPendingImports.mockRejectedValueOnce(failure);
    notifyPdfImported('nb-1', 'h1');
    await startPdfLaunchJobs(bootDeps(createTestIdleGate(true)), new AbortController().signal);
    expect(onlyJob().start).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith('[b7.pdf] the interrupted-import sweep failed', failure);
    });
    expect(sweep.sweepPendingImports).toHaveBeenCalledTimes(1);
  });
});

describe('startPdfTextJob', () => {
  it('waits for an idle moment, the services and the scan delay, then starts the job', async () => {
    const idle = createTestIdleGate(false);
    let composed = false;
    const deps = bootDeps(idle, () => {
      if (!composed) throw new ReferenceError('services is not defined yet');
      return services;
    });
    const controller = new AbortController();
    const running = startPdfTextJob(deps, controller.signal);

    await vi.advanceTimersByTimeAsync(TEXT_SCAN_DELAY_MS);
    idle.setIdle(true);
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS * 3);
    expect(text.createPdfTextJob).not.toHaveBeenCalled();

    composed = true;
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS);
    await vi.advanceTimersByTimeAsync(999);
    expect(text.createPdfTextJob).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await running;

    const job = onlyJob();
    expect(job.start).toHaveBeenCalledTimes(1);
    expect(job.prioritise).not.toHaveBeenCalled();
    const [jobDeps] = text.createPdfTextJob.mock.calls[0] ?? [];
    expect(jobDeps).toMatchObject({
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      scheduler: services.scheduler,
    });
    expect((jobDeps as { library: () => LibraryAccessor }).library()).toBe(
      services.library.accessor,
    );
  });

  it('starts at once with the PDFs imported before it loaded, then prioritises later imports', async () => {
    notifyPdfImported('nb-1', 'h1');
    notifyPdfImported('nb-2', 'h2');
    await startPdfTextJob(bootDeps(createTestIdleGate(true)), new AbortController().signal);

    const job = onlyJob();
    expect(job.prioritise.mock.calls).toEqual([['h1'], ['h2']]);
    expect(job.start).toHaveBeenCalledTimes(1);
    expect(job.prioritise.mock.invocationCallOrder[1]).toBeLessThan(
      job.start.mock.invocationCallOrder[0] ?? 0,
    );

    notifyPdfImported('nb-3', 'h3');
    expect(job.prioritise).toHaveBeenLastCalledWith('h3');
  });

  it('cuts the default scan delay short when a PDF is imported meanwhile', async () => {
    const { createPdfWorker, idle, services: readServices } = bootDeps(createTestIdleGate(true));
    const deps: PdfBootDeps = {
      createPdfWorker,
      idle,
      services: readServices,
      deleteForever: vi.fn(() => Promise.resolve()),
      showToast: vi.fn(),
    };
    const running = startPdfTextJob(deps, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(TEXT_SCAN_DELAY_MS - 1);
    expect(text.createPdfTextJob).not.toHaveBeenCalled();

    notifyPdfImported('nb-1', 'h1');
    await running;
    const job = onlyJob();
    expect(job.prioritise.mock.calls).toEqual([['h1']]);
    expect(job.start).toHaveBeenCalledTimes(1);
  });

  it('starts no job and stops listening when aborted during a wait', async () => {
    const idle = createTestIdleGate(false);
    const waiting = new AbortController();
    const beforeIdle = startPdfTextJob(bootDeps(idle), waiting.signal);
    waiting.abort();
    await expect(beforeIdle).rejects.toMatchObject({ name: 'AbortError' });
    expect(nobodyListens()).toBe(true);

    idle.setIdle(true);
    const delayed = new AbortController();
    const inDelay = startPdfTextJob(bootDeps(idle), delayed.signal);
    await vi.advanceTimersByTimeAsync(500);
    delayed.abort();
    await expect(inDelay).rejects.toMatchObject({ name: 'AbortError' });

    const retrying = new AbortController();
    const forServices = startPdfTextJob(
      bootDeps(idle, () => {
        throw new ReferenceError('services is not defined yet');
      }),
      retrying.signal,
    );
    await vi.advanceTimersByTimeAsync(SERVICES_RETRY_MS / 2);
    retrying.abort();
    await expect(forServices).resolves.toBeUndefined();

    expect(text.createPdfTextJob).not.toHaveBeenCalled();
    expect(nobodyListens()).toBe(true);
  });

  it('destroys the started job and stops prioritising on abort', async () => {
    const controller = new AbortController();
    notifyPdfImported('nb-1', 'h1');
    await startPdfTextJob(bootDeps(createTestIdleGate(true)), controller.signal);
    const job = onlyJob();

    controller.abort();
    expect(job.destroy).toHaveBeenCalledTimes(1);
    expect(nobodyListens()).toBe(true);
    expect(job.prioritise).toHaveBeenCalledTimes(1);
  });

  it('returns at once for a signal that is already aborted', async () => {
    const idle = createTestIdleGate(true);
    const whenIdle = vi.spyOn(idle, 'whenIdle');
    const controller = new AbortController();
    controller.abort();
    await expect(startPdfTextJob(bootDeps(idle), controller.signal)).resolves.toBeUndefined();
    expect(whenIdle).not.toHaveBeenCalled();
    expect(nobodyListens()).toBe(true);
  });

  it('rejects on any other services error and stops listening', async () => {
    const deps = bootDeps(createTestIdleGate(true), () => {
      throw new TypeError('compose failed');
    });
    await expect(startPdfTextJob(deps, new AbortController().signal)).rejects.toThrow(
      'compose failed',
    );
    expect(text.createPdfTextJob).not.toHaveBeenCalled();
    expect(nobodyListens()).toBe(true);
  });
});

describe('importPickedPdfs', () => {
  const libraryDeps = { name: 'library deps' } as unknown as PdfLibraryDeps;
  const request = {
    folderId: 'folder-1',
    open: vi.fn(),
    deleteForever: vi.fn(() => Promise.resolve()),
  };

  it('imports nothing and loads no pipeline for an empty pick', async () => {
    await expect(importPickedPdfs(libraryDeps, Promise.resolve([]), request)).resolves.toEqual([]);
    expect(pipeline.importPdfFiles).not.toHaveBeenCalled();
  });

  it('imports the chosen files with the app host store, the import notice and the untitled title', async () => {
    const files = [new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' })];
    await expect(importPickedPdfs(libraryDeps, Promise.resolve(files), request)).resolves.toEqual([
      'nb-new',
    ]);
    expect(pipeline.importPdfFiles).toHaveBeenCalledWith(
      libraryDeps,
      files,
      { ...request, host: host.pdfHostStore, onImported: notifyPdfImported },
      t('library.untitled'),
    );
  });
});

describe('holdInstalls', () => {
  it('keeps one lingering lease per compose load', async () => {
    const release = vi.fn();
    const load = vi.fn(() => Promise.resolve(release));
    const first = await holdInstalls(load);
    const second = await holdInstalls(load);
    expect(load).toHaveBeenCalledTimes(1);

    const other = vi.fn(() => Promise.resolve(vi.fn()));
    await holdInstalls(other);
    expect(other).toHaveBeenCalledTimes(1);

    first();
    second();
    await vi.runAllTimersAsync();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
