/**
 * The PDF boot (B7 items 1, 2 and 5, ambiguity 71): it binds the late values at once, loads the lazy half
 * (`lateBoot.ts`) after the first idle moment for the text job, opens the Library's file picker before any `await`,
 * and holds the editor installs for B4's thumbnails through the lazy half.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestIdleGate, type TestIdleGateHandle } from '@/test/idle';
import {
  createInstallsLease,
  importPdfNotebooks,
  installPdfBoot,
  type PdfBootDeps,
  type PdfBootServices,
  type PdfLibraryDeps,
} from './boot';
import { pdfBindings, resetPdfRuntimeForTests } from './runtime';

const late = vi.hoisted(() => {
  const leaseRelease = (): void => undefined;
  return {
    leaseRelease,
    startPdfLaunchJobs: vi.fn((_deps: unknown, _signal: AbortSignal) => Promise.resolve()),
    importPickedPdfs: vi.fn(
      async (_deps: unknown, picked: Promise<readonly File[]>, _request: unknown) =>
        (await picked).map((file) => `nb-${file.name}`),
    ),
    holdInstalls: vi.fn((_load: unknown) => Promise.resolve(leaseRelease)),
  };
});

vi.mock('./lateBoot', () => ({
  startPdfLaunchJobs: late.startPdfLaunchJobs,
  importPickedPdfs: late.importPickedPdfs,
  holdInstalls: late.holdInstalls,
}));

function bootDeps(idle: TestIdleGateHandle): PdfBootDeps {
  return {
    createPdfWorker: () => {
      throw new Error('no worker in this test');
    },
    assetBase: '/pdfjs/',
    registerHost: vi.fn(),
    idle,
    services: (): PdfBootServices => {
      throw new ReferenceError('services before compose step 7');
    },
    deleteForever: vi.fn(() => Promise.resolve()),
    showToast: vi.fn(),
  };
}

function libraryDeps(pickFiles: PdfLibraryDeps['bridge']['pickFiles']): PdfLibraryDeps {
  return { bridge: { pickFiles } } as unknown as PdfLibraryDeps;
}

/** Lets the idle gate, the dynamic import and the boot's `then` chain settle. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  resetPdfRuntimeForTests();
  vi.resetAllMocks();
});

describe('installPdfBoot', () => {
  it('binds the late values at once and unbinds them once on uninstall, before any idle moment', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const deps = bootDeps(createTestIdleGate(false));
    const uninstall = installPdfBoot(deps);
    expect(pdfBindings()).toBe(deps);

    uninstall();
    uninstall();
    expect(pdfBindings()).toEqual({});
    await settle();
    expect(late.startPdfLaunchJobs).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('starts the launch jobs (the text job and the journal sweep) after the first idle moment, and the uninstall aborts them', async () => {
    const idle = createTestIdleGate(false);
    const deps = bootDeps(idle);
    const uninstall = installPdfBoot(deps);
    await settle();
    expect(late.startPdfLaunchJobs).not.toHaveBeenCalled();

    idle.setIdle(true);
    await vi.waitFor(() => {
      expect(late.startPdfLaunchJobs).toHaveBeenCalledTimes(1);
    });
    const [jobDeps, signal] = late.startPdfLaunchJobs.mock.calls[0] ?? [];
    expect(jobDeps).toBe(deps);
    expect(signal?.aborted).toBe(false);
    uninstall();
    expect(signal?.aborted).toBe(true);
  });

  it('warns when the text job does not start, but not for an abort after the uninstall', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failure = new Error('the text chunk did not load');
    late.startPdfLaunchJobs.mockRejectedValueOnce(failure);
    const first = installPdfBoot(bootDeps(createTestIdleGate(true)));
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith('[b7.pdf] the PDF text job did not start', failure);
    });
    first();

    late.startPdfLaunchJobs.mockImplementationOnce(
      (_deps, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    const second = installPdfBoot(bootDeps(createTestIdleGate(true)));
    await vi.waitFor(() => {
      expect(late.startPdfLaunchJobs).toHaveBeenCalledTimes(2);
    });
    second();
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('importPdfNotebooks', () => {
  const request = {
    folderId: 'folder-1',
    open: vi.fn(),
    deleteForever: vi.fn(() => Promise.resolve()),
  };

  it('opens the picker before any await and imports the chosen files through the lazy half', async () => {
    const files = [new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' })];
    const pickFiles = vi.fn((_options: unknown) => Promise.resolve(files));
    const deps = libraryDeps(pickFiles);
    const importing = importPdfNotebooks(deps, request);
    expect(pickFiles).toHaveBeenCalledWith({ accept: ['application/pdf', '.pdf'], multiple: true });

    await expect(importing).resolves.toEqual(['nb-a.pdf']);
    const [passedDeps, picked, passedRequest] = late.importPickedPdfs.mock.calls[0] ?? [];
    expect(passedDeps).toBe(deps);
    expect(passedRequest).toBe(request);
    await expect(picked).resolves.toBe(files);
  });

  it('hands an empty pick on when the picker fails', async () => {
    const pickFiles = vi.fn(() => Promise.reject(new Error('the picker was blocked')));
    await expect(importPdfNotebooks(libraryDeps(pickFiles), request)).resolves.toEqual([]);
    await expect(late.importPickedPdfs.mock.calls[0]?.[1]).resolves.toEqual([]);
  });
});

describe('createInstallsLease', () => {
  it('holds the installs through the lazy half on every hold and never loads them itself', async () => {
    const load = vi.fn(() => Promise.resolve(() => undefined));
    const hold = createInstallsLease(load);
    expect(late.holdInstalls).not.toHaveBeenCalled();

    late.holdInstalls.mockRejectedValueOnce(new Error('the installs did not load'));
    await expect(hold()).rejects.toThrow('the installs did not load');
    await expect(hold()).resolves.toBe(late.leaseRelease);
    expect(late.holdInstalls.mock.calls).toEqual([[load], [load]]);
    expect(load).not.toHaveBeenCalled();
  });
});
