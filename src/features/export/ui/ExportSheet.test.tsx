// @vitest-environment jsdom
/**
 * The export sheet (B7 item 10, `09-export.md`): step 1's choices and page ranges, Prepare with a determinate progress
 * and the idle blocker, step 2's Save to Files and Share (only where `navigator.canShare` accepts the files),
 * failures, Cancel and Close while preparing, the `.nen` path and the appearance cards' keyboard model.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOverlayStack } from '@/ui/overlays';
import { formatBytes, t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import { hasEncryptedSource, notebookTitle, readNotebook, type NotebookPages } from '../plan';
import { ExportCapError, type ExportSelection } from '../protocol';
import type {
  ExportIdleBlocker,
  ExportRequestState,
  ExportRuntimeDeps,
  ExportServices,
} from '../runtime';
import {
  exportNotebookPdf,
  exportSelection,
  type NotebookPdf,
  type NotebookPdfRequest,
  type SelectionExport,
  type SelectionExportRequest,
} from '../session';
import { canShareFiles, EXPORT_BLOCKER_ID, ExportSheet } from './ExportSheet';

vi.mock('../plan', () => ({
  readNotebook: vi.fn(),
  hasEncryptedSource: vi.fn(),
  notebookTitle: vi.fn(),
}));
vi.mock('../session', () => ({
  PDF_MIME_TYPE: 'application/pdf',
  exportNotebookPdf: vi.fn(),
  exportSelection: vi.fn(),
}));
vi.mock('../client', () => ({
  isAbortError: (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
}));

const NOTEBOOKS = new Map<string, { readonly title: string; readonly pageIds: readonly string[] }>([
  ['nb-1', { title: 'Geometry', pageIds: ['p1', 'p2', 'p3', 'p4'] }],
  ['nb-2', { title: 'Physics', pageIds: ['q1', 'q2'] }],
]);
const PDF_BODY = '%PDF-1.7 export';
const GEOMETRY_SUBTITLE = t('export.subtitle', { title: 'Geometry', count: 4 });

interface ShareData {
  files?: File[];
  title?: string;
  url?: string;
}
type ShareResult = 'shared' | 'cancelled' | 'unsupported';

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  const handlers: { resolve?: (value: T) => void; reject?: (error: unknown) => void } = {};
  const promise = new Promise<T>((resolve, reject) => {
    handlers.resolve = resolve;
    handlers.reject = reject;
  });
  return {
    promise,
    resolve: (value) => {
      handlers.resolve?.(value);
    },
    reject: (error) => {
      handlers.reject?.(error);
    },
  };
}

function pdfOf(notebookId: string, over: Partial<NotebookPdf> = {}): NotebookPdf {
  const title = NOTEBOOKS.get(notebookId)?.title ?? 'Untitled';
  return {
    notebookId,
    title,
    file: {
      name: `${title} – 2026-12-08.pdf`,
      blob: new Blob([PDF_BODY], { type: 'application/pdf' }),
    },
    skipped: 0,
    encrypted: false,
    ...over,
  };
}

function harness() {
  const blockers: ExportIdleBlocker[] = [];
  const offBlocker = vi.fn<() => void>();
  const share = vi.fn<(data: ShareData) => Promise<ShareResult>>(() => Promise.resolve('shared'));
  const saveFile = vi.fn<(blob: Blob, name: string) => Promise<void>>(() => Promise.resolve());
  const exportNotebook = vi.fn<(id?: string) => Promise<void>>(() => Promise.resolve());
  const services = {
    library: {
      accessor: {
        notebooks: {
          get: (id: string) => {
            const entry = NOTEBOOKS.get(id);
            return entry === undefined
              ? undefined
              : { title: entry.title, pageCount: entry.pageIds.length };
          },
        },
      },
    },
    bridge: { share, saveFile },
    idle: {
      registerBlocker: (blocker: ExportIdleBlocker) => {
        blockers.push(blocker);
        return offBlocker;
      },
    },
    exportNotebook,
  } as unknown as ExportServices;
  const createWorker = vi.fn<() => Worker>();
  const deps: ExportRuntimeDeps = {
    createWorker,
    services: () => services,
    loadEditorInstalls: () => Promise.resolve(() => undefined),
  };
  const installsReady = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const onClose = vi.fn<() => void>();
  return {
    blockers,
    offBlocker,
    share,
    saveFile,
    exportNotebook,
    services,
    createWorker,
    deps,
    installsReady,
    onClose,
  };
}

type Harness = ReturnType<typeof harness>;

function renderSheet(h: Harness, over: Partial<ExportRequestState> = {}) {
  const request: ExportRequestState = {
    id: 1,
    notebookIds: ['nb-1'],
    pageIds: null,
    currentPageId: null,
    source: 'editor',
    ...over,
  };
  return render(
    <ExportSheet
      request={request}
      deps={h.deps}
      installsReady={h.installsReady}
      onClose={h.onClose}
    />,
  );
}

function sheet(): HTMLElement {
  return screen.getByTestId('export-sheet');
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function prepareButton(): HTMLButtonElement {
  return button(t('export.prepareCta'));
}

function checked(element: HTMLElement): string | null {
  return element.getAttribute('aria-checked');
}

function lastPdfRequest(): NotebookPdfRequest {
  const call = vi.mocked(exportNotebookPdf).mock.calls.at(-1);
  if (call === undefined) throw new Error('exportNotebookPdf was not called');
  return call[1];
}

function stubCanShare(canShare: (data: ShareData) => boolean): void {
  Object.defineProperty(navigator, 'canShare', {
    configurable: true,
    writable: true,
    value: canShare,
  });
}

async function prepareToReady(): Promise<HTMLElement> {
  fireEvent.click(prepareButton());
  return screen.findByTestId('export-ready');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readNotebook).mockImplementation((_services, id) => {
    const entry = NOTEBOOKS.get(id);
    if (entry === undefined) return Promise.reject(new Error(`no notebook ${id}`));
    return Promise.resolve({
      title: entry.title,
      pages: entry.pageIds.map((pageId) => ({ id: pageId })) as unknown as NotebookPages['pages'],
    });
  });
  vi.mocked(hasEncryptedSource).mockResolvedValue(false);
  vi.mocked(notebookTitle).mockImplementation(
    (_library, id) => NOTEBOOKS.get(id)?.title ?? 'Untitled',
  );
  vi.mocked(exportNotebookPdf).mockImplementation((_deps, request) => {
    const total = request.pageIds?.length ?? NOTEBOOKS.get(request.notebookId)?.pageIds.length ?? 0;
    request.onProgress?.(total, total);
    return Promise.resolve(pdfOf(request.notebookId));
  });
});

afterEach(() => {
  cleanup();
  resetOverlayStack();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'canShare');
});

describe('canShareFiles', () => {
  it('is false without navigator.canShare or when it throws, else its answer', () => {
    const files = [new File(['x'], 'a.pdf', { type: 'application/pdf' })];
    expect(canShareFiles(files)).toBe(false);
    stubCanShare(() => {
      throw new TypeError('not allowed');
    });
    expect(canShareFiles(files)).toBe(false);
    const canShare = vi.fn<(data: ShareData) => boolean>(() => true);
    stubCanShare(canShare);
    expect(canShareFiles(files)).toBe(true);
    expect(canShare).toHaveBeenCalledWith({ files });
  });
});

describe('ExportSheet step 1', () => {
  it('reads one notebook and offers All, Current and Custom with PDF, As shown and lines on', async () => {
    const h = harness();
    renderSheet(h, { currentPageId: 'p2' });
    expect(await screen.findByText(GEOMETRY_SUBTITLE)).toBeTruthy();
    expect(readNotebook).toHaveBeenCalledWith(h.services, 'nb-1');
    expect(checked(screen.getByRole('radio', { name: t('export.rangeAll', { count: 4 }) }))).toBe(
      'true',
    );
    expect(
      checked(screen.getByRole('radio', { name: t('export.rangeCurrent', { page: 2 }) })),
    ).toBe('false');
    expect(checked(screen.getByRole('radio', { name: t('export.rangeCustom') }))).toBe('false');
    expect(checked(screen.getByRole('radio', { name: t('export.formatPdf') }))).toBe('true');
    expect(checked(screen.getByRole('radio', { name: /^As shown/ }))).toBe('true');
    expect(checked(screen.getByRole('switch', { name: t('export.includeLines') }))).toBe('true');
    expect(screen.getByText(t('export.noWatermarkNote'))).toBeTruthy();
    expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
    expect(prepareButton().disabled).toBe(false);
    expect(sheet().dataset.phase).toBe('choose');
  });

  it('names a one-page notebook in the singular', async () => {
    const h = harness();
    vi.mocked(readNotebook).mockResolvedValue({
      title: 'Card',
      pages: [{ id: 'only' }] as unknown as NotebookPages['pages'],
    });
    renderSheet(h);
    expect(await screen.findByText(t('export.subtitleOne', { title: 'Card' }))).toBeTruthy();
  });

  it('offers no Current choice when the shown page is not in the notebook', async () => {
    const h = harness();
    renderSheet(h, { currentPageId: 'elsewhere' });
    await screen.findByText(GEOMETRY_SUBTITLE);
    expect(screen.queryByRole('radio', { name: /^Current/ })).toBeNull();
  });

  it('preselects the requested pages as a custom range and counts them', async () => {
    const h = harness();
    renderSheet(h, { pageIds: ['p3', 'p2'], currentPageId: 'p2' });
    const field = await screen.findByLabelText<HTMLInputElement>(t('export.customRangeField'));
    expect(field.value).toBe('2–3');
    expect(checked(screen.getByRole('radio', { name: t('export.rangeCustom') }))).toBe('true');
    expect(screen.getByText(t('export.rangeCount', { count: 2 }))).toBeTruthy();
  });

  it('counts a single requested page in the singular', async () => {
    const h = harness();
    renderSheet(h, { pageIds: ['p4'] });
    const field = await screen.findByLabelText<HTMLInputElement>(t('export.customRangeField'));
    expect(field.value).toBe('4');
    expect(screen.getByText(t('export.rangeCountOne'))).toBeTruthy();
  });

  it('keeps All when none of the requested pages is in the notebook', async () => {
    const h = harness();
    renderSheet(h, { pageIds: ['gone'] });
    await screen.findByText(GEOMETRY_SUBTITLE);
    expect(checked(screen.getByRole('radio', { name: t('export.rangeAll', { count: 4 }) }))).toBe(
      'true',
    );
    expect(screen.queryByLabelText(t('export.customRangeField'))).toBeNull();
  });

  it('flags an invalid custom range and enables Prepare once the range is valid', async () => {
    const h = harness();
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(screen.getByRole('radio', { name: t('export.rangeCustom') }));
    const field = screen.getByLabelText(t('export.customRangeField'));
    expect(screen.queryByText(t('export.rangeInvalid'))).toBeNull();
    expect(prepareButton().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'pages' } });
    expect(screen.getByText(t('export.rangeInvalid'))).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(prepareButton().disabled).toBe(true);
    fireEvent.change(field, { target: { value: '1, 3' } });
    expect(screen.queryByText(t('export.rangeInvalid'))).toBeNull();
    expect(screen.getByText(t('export.rangeCount', { count: 2 }))).toBeTruthy();
    expect(prepareButton().disabled).toBe(false);
  });

  it('notes an encrypted source while the format is PDF', async () => {
    const h = harness();
    vi.mocked(hasEncryptedSource).mockResolvedValue(true);
    renderSheet(h);
    expect(await screen.findByText(t('export.encryptedNote'))).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatNen') }));
    expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
    expect(screen.queryByText(t('export.noWatermarkNote'))).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: t('export.rangeLabel') })).toBeNull();
    expect(screen.queryByRole('radio', { name: /^As shown/ })).toBeNull();
    expect(screen.queryByRole('switch', { name: t('export.includeLines') })).toBeNull();
  });

  it('leaves Prepare disabled when the notebook cannot be read', async () => {
    const h = harness();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(readNotebook).mockRejectedValue(new Error('gone'));
    renderSheet(h);
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        '[b7.export] the export sheet could not read the notebook',
        expect.any(Error),
      );
    });
    expect(prepareButton().disabled).toBe(true);
  });

  it('lists several notebooks from the library without a page range', async () => {
    const h = harness();
    renderSheet(h, { notebookIds: ['nb-1', 'nb-2'], source: 'library' });
    expect(await screen.findByText(t('export.subtitleNotebooks', { count: 2 }))).toBeTruthy();
    expect(readNotebook).not.toHaveBeenCalled();
    expect(notebookTitle).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('radiogroup', { name: t('export.rangeLabel') })).toBeNull();
    expect(prepareButton().disabled).toBe(false);
  });

  it('moves the appearance choice and focus with a click or the arrow keys, wrapping', async () => {
    const h = harness();
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    const asShown = screen.getByRole('radio', { name: /^As shown/ });
    const print = screen.getByRole('radio', { name: /^Print-friendly/ });
    expect(screen.getByRole('radiogroup', { name: t('export.appearanceLabel') })).toBeTruthy();
    fireEvent.keyDown(asShown, { key: 'ArrowRight' });
    expect(checked(print)).toBe('true');
    expect(document.activeElement).toBe(print);
    fireEvent.keyDown(print, { key: 'ArrowDown' });
    expect(checked(asShown)).toBe('true');
    expect(document.activeElement).toBe(asShown);
    fireEvent.keyDown(asShown, { key: 'ArrowUp' });
    expect(checked(print)).toBe('true');
    fireEvent.keyDown(print, { key: 'ArrowLeft' });
    expect(checked(asShown)).toBe('true');
    fireEvent.keyDown(asShown, { key: 'Enter' });
    expect(checked(asShown)).toBe('true');
    fireEvent.click(print);
    expect(checked(print)).toBe('true');
    expect(print.tabIndex).toBe(0);
    expect(asShown.tabIndex).toBe(-1);
  });
});

describe('ExportSheet preparing', () => {
  it('prepares a PDF with a determinate progress and holds the idle blocker until it ends', async () => {
    const h = harness();
    const pending = deferred<NotebookPdf>();
    vi.mocked(exportNotebookPdf).mockImplementation(() => pending.promise);
    renderSheet(h, { currentPageId: 'p1' });
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportNotebookPdf).toHaveBeenCalledTimes(1);
    });
    expect(h.installsReady).toHaveBeenCalledTimes(1);
    const call = vi.mocked(exportNotebookPdf).mock.calls[0];
    expect(call?.[0]).toMatchObject({ services: h.services, createWorker: h.createWorker });
    const request = lastPdfRequest();
    expect(request).toMatchObject({
      notebookId: 'nb-1',
      pageIds: ['p1', 'p2', 'p3', 'p4'],
      options: { style: 'asShown', includeLines: true },
    });
    expect(sheet().dataset.phase).toBe('preparing');
    expect(sheet().querySelector('fieldset')?.disabled).toBe(true);
    expect(screen.getByText(t('export.progress', { done: 1, total: 4 }))).toBeTruthy();

    const [blocker] = h.blockers;
    expect(blocker?.id).toBe(EXPORT_BLOCKER_ID);
    expect(blocker?.isBusy()).toBe(true);
    const listener = vi.fn<() => void>();
    const unsubscribe = blocker?.subscribe(listener);
    const quiet = vi.fn<() => void>();
    blocker?.subscribe(quiet)();

    act(() => {
      request.onProgress?.(2, 4);
    });
    expect(screen.getByText(t('export.progress', { done: 3, total: 4 }))).toBeTruthy();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');

    await act(async () => {
      pending.resolve(pdfOf('nb-1'));
      await pending.promise;
    });
    const ready = await screen.findByTestId('export-ready');
    expect(ready.textContent).toContain('Geometry – 2026-12-08.pdf');
    expect(ready.textContent).toContain(
      t('export.readySummary', { size: formatBytes(PDF_BODY.length), count: 4 }),
    );
    expect(ready.getAttribute('role')).toBe('status');
    expect(sheet().dataset.phase).toBe('ready');
    expect(blocker?.isBusy()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(quiet).not.toHaveBeenCalled();
    expect(h.offBlocker).toHaveBeenCalledTimes(1);
    unsubscribe?.();
  });

  it('saves each file to Files and shares them in the tap where the browser can', async () => {
    const h = harness();
    stubCanShare(() => true);
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    expect(screen.queryByRole('button', { name: t('export.saveCta') })).toBeNull();
    await prepareToReady();

    fireEvent.click(button(t('export.saveCta')));
    await waitFor(() => {
      expect(h.saveFile).toHaveBeenCalledTimes(1);
    });
    const [blob, name] = h.saveFile.mock.calls[0] ?? [];
    expect(name).toBe('Geometry – 2026-12-08.pdf');
    expect(blob?.size).toBe(PDF_BODY.length);

    fireEvent.click(button(t('export.shareCta')));
    // In the tap itself: the bridge calls navigator.share before its first await.
    expect(h.share).toHaveBeenCalledTimes(1);
    const data = h.share.mock.calls[0]?.[0];
    expect(data?.title).toBe('Geometry');
    expect(data?.files?.map((file) => [file.name, file.type])).toEqual([
      ['Geometry – 2026-12-08.pdf', 'application/pdf'],
    ]);
    await act(async () => {
      await h.share.mock.results[0]?.value;
    });
    expect(button(t('export.shareCta'))).toBeTruthy();
    expect(sheet().dataset.phase).toBe('ready');
  });

  it('offers only Save to Files where the browser cannot share the files', async () => {
    const h = harness();
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    await prepareToReady();
    expect(button(t('export.saveCta'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('export.shareCta') })).toBeNull();
  });

  it.each([
    ['refuses', () => Promise.resolve<ShareResult>('unsupported'), false],
    ['fails', () => Promise.reject(new Error('share sheet crashed')), false],
    ['is cancelled', () => Promise.resolve<ShareResult>('cancelled'), true],
  ] as const)(
    'keeps Share only when the share sheet is cancelled (it %s)',
    async (label, result, keeps) => {
      const h = harness();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      stubCanShare(() => true);
      h.share.mockImplementation(result);
      renderSheet(h);
      await screen.findByText(GEOMETRY_SUBTITLE);
      await prepareToReady();
      fireEvent.click(button(t('export.shareCta')));
      if (keeps) {
        await act(async () => {
          await h.share.mock.results[0]?.value;
        });
        expect(button(t('export.shareCta'))).toBeTruthy();
      } else {
        await waitFor(() => {
          expect(screen.queryByRole('button', { name: t('export.shareCta') })).toBeNull();
        });
      }
      expect(button(t('export.saveCta'))).toBeTruthy();
      expect(warn.mock.calls.some(([message]) => message === '[b7.export] sharing failed')).toBe(
        label === 'fails',
      );
    },
  );

  it('only warns when saving fails', async () => {
    const h = harness();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.saveFile.mockRejectedValue(new Error('disk full'));
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    await prepareToReady();
    fireEvent.click(button(t('export.saveCta')));
    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith('[b7.export] saving failed', expect.any(Error));
    });
    expect(sheet().dataset.phase).toBe('ready');
  });

  it('exports several notebooks as one file each and counts every page', async () => {
    const h = harness();
    stubCanShare(() => true);
    renderSheet(h, { notebookIds: ['nb-1', 'nb-2'], source: 'library' });
    await screen.findByText(t('export.subtitleNotebooks', { count: 2 }));
    const ready = await prepareToReady();
    expect(
      vi
        .mocked(exportNotebookPdf)
        .mock.calls.map(([, request]) => [request.notebookId, request.pageIds]),
    ).toEqual([
      ['nb-1', null],
      ['nb-2', null],
    ]);
    expect(ready.textContent).toContain(t('export.readyFiles', { count: 2 }));
    expect(ready.textContent).toContain(
      t('export.readySummary', { size: formatBytes(2 * PDF_BODY.length), count: 6 }),
    );
    fireEvent.click(button(t('export.shareCta')));
    const data = h.share.mock.calls[0]?.[0];
    expect(data?.title).toBeUndefined();
    expect(data?.files?.map((file) => file.name)).toEqual([
      'Geometry – 2026-12-08.pdf',
      'Physics – 2026-12-08.pdf',
    ]);
    fireEvent.click(button(t('export.saveCta')));
    await waitFor(() => {
      expect(h.saveFile.mock.calls.map(([, name]) => name)).toEqual([
        'Geometry – 2026-12-08.pdf',
        'Physics – 2026-12-08.pdf',
      ]);
    });
  });

  it('shows an alert when the export fails, and Prepare tries again', async () => {
    const h = harness();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(exportNotebookPdf).mockRejectedValueOnce(new Error('worker crashed'));
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(prepareButton());
    expect((await screen.findByRole('alert')).textContent).toBe(t('export.failed'));
    expect(warn).toHaveBeenCalledWith('[b7.export] the export failed', expect.any(Error));
    expect(sheet().dataset.phase).toBe('failed');
    expect(h.offBlocker).toHaveBeenCalledTimes(1);
    await prepareToReady();
    expect(exportNotebookPdf).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    [1, t('export.skippedNoteOne')],
    [3, t('export.skippedNote', { count: 3 })],
  ])(
    'notes %i skipped item(s) and an encrypted source on the ready card',
    async (skipped, note) => {
      const h = harness();
      vi.mocked(exportNotebookPdf).mockResolvedValue(pdfOf('nb-1', { skipped, encrypted: true }));
      renderSheet(h);
      await screen.findByText(GEOMETRY_SUBTITLE);
      expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
      const ready = await prepareToReady();
      expect(ready.textContent).toContain(note);
      expect(screen.getByText(t('export.encryptedNote'))).toBeTruthy();
    },
  );

  it('Cancel stops the export and returns to step 1 with every choice kept', async () => {
    const h = harness();
    const pending = deferred<NotebookPdf>();
    vi.mocked(exportNotebookPdf).mockImplementation(() => pending.promise);
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(screen.getByRole('radio', { name: /^Print-friendly/ }));
    fireEvent.click(screen.getByRole('switch', { name: t('export.includeLines') }));
    fireEvent.click(screen.getByRole('radio', { name: t('export.rangeCustom') }));
    fireEvent.change(screen.getByLabelText(t('export.customRangeField')), {
      target: { value: '1-2' },
    });
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportNotebookPdf).toHaveBeenCalledTimes(1);
    });
    const request = lastPdfRequest();
    expect(request.pageIds).toEqual(['p1', 'p2']);
    expect(request.options).toEqual({ style: 'print', includeLines: false });
    expect(sheet().dataset.phase).toBe('preparing');

    fireEvent.click(button(t('common.cancel')));
    expect(request.signal?.aborted).toBe(true);
    expect(sheet().dataset.phase).toBe('choose');
    expect(checked(screen.getByRole('radio', { name: /^Print-friendly/ }))).toBe('true');
    expect(checked(screen.getByRole('switch', { name: t('export.includeLines') }))).toBe('false');
    expect(screen.getByLabelText<HTMLInputElement>(t('export.customRangeField')).value).toBe('1-2');

    await act(async () => {
      pending.reject(new DOMException('Export cancelled', 'AbortError'));
      await pending.promise.catch(() => undefined);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sheet().dataset.phase).toBe('choose');
    expect(h.offBlocker).toHaveBeenCalledTimes(1);
  });

  it('Close while preparing cancels instead of closing; Close in step 1 closes', async () => {
    const h = harness();
    const pending = deferred<NotebookPdf>();
    vi.mocked(exportNotebookPdf).mockImplementation(() => pending.promise);
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportNotebookPdf).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(button(t('common.close')));
    expect(h.onClose).not.toHaveBeenCalled();
    expect(lastPdfRequest().signal?.aborted).toBe(true);
    expect(sheet().dataset.phase).toBe('choose');
    fireEvent.click(button(t('common.close')));
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });

  it('a late answer after Cancel changes nothing', async () => {
    const h = harness();
    const pending = deferred<NotebookPdf>();
    vi.mocked(exportNotebookPdf).mockImplementation(() => pending.promise);
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportNotebookPdf).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(button(t('common.cancel')));
    await act(async () => {
      pending.resolve(pdfOf('nb-1'));
      await pending.promise;
    });
    expect(screen.queryByTestId('export-ready')).toBeNull();
    expect(sheet().dataset.phase).toBe('choose');
  });

  it('closing the sheet stops a running export', async () => {
    const h = harness();
    const pending = deferred<NotebookPdf>();
    vi.mocked(exportNotebookPdf).mockImplementation(() => pending.promise);
    const view = renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportNotebookPdf).toHaveBeenCalledTimes(1);
    });
    view.unmount();
    expect(lastPdfRequest().signal?.aborted).toBe(true);
  });

  it('exports each notebook archive in the .nen format, then closes', async () => {
    const h = harness();
    const pending = deferred<undefined>();
    h.exportNotebook.mockImplementationOnce(() => pending.promise);
    renderSheet(h, { notebookIds: ['nb-1', 'nb-2'], source: 'library' });
    await screen.findByText(t('export.subtitleNotebooks', { count: 2 }));
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatNen') }));
    fireEvent.click(prepareButton());
    expect(await screen.findByText(t('export.preparingNen'))).toBeTruthy();
    expect(h.blockers[0]?.isBusy()).toBe(true);
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
    await waitFor(() => {
      expect(h.onClose).toHaveBeenCalledTimes(1);
    });
    expect(h.exportNotebook.mock.calls).toEqual([['nb-1'], ['nb-2']]);
    expect(exportNotebookPdf).not.toHaveBeenCalled();
    expect(h.installsReady).not.toHaveBeenCalled();
    expect(h.offBlocker).toHaveBeenCalledTimes(1);
  });

  it('stops between notebook archives after Cancel and stays open', async () => {
    const h = harness();
    const pending = deferred<undefined>();
    h.exportNotebook.mockImplementationOnce(() => pending.promise);
    renderSheet(h, { notebookIds: ['nb-1', 'nb-2'], source: 'library' });
    await screen.findByText(t('export.subtitleNotebooks', { count: 2 }));
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatNen') }));
    fireEvent.click(prepareButton());
    await screen.findByText(t('export.preparingNen'));
    fireEvent.click(button(t('common.cancel')));
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
    expect(h.exportNotebook.mock.calls).toEqual([['nb-1']]);
    expect(h.onClose).not.toHaveBeenCalled();
    expect(sheet().dataset.phase).toBe('choose');
  });
});

describe('ExportSheet for a selection (C2)', () => {
  const SELECTION: ExportSelection = {
    pageId: 'p2',
    strokeIds: ['s1', 's2'],
    itemIds: ['i1'],
    bounds: { x: 90, y: 110, w: 300, h: 250 },
  };
  const PNG_BODY = 'png-bytes';

  function selectionFile(
    format: 'png' | 'svg' | 'pdf',
    over: Partial<SelectionExport> = {},
  ): SelectionExport {
    const type = { png: 'image/png', svg: 'image/svg+xml', pdf: 'application/pdf' }[format];
    return {
      title: 'Geometry',
      file: { name: `Geometry – 2026-12-09.${format}`, blob: new Blob([PNG_BODY], { type }) },
      skipped: 0,
      ...over,
    };
  }

  function lastSelectionRequest(): SelectionExportRequest {
    const call = vi.mocked(exportSelection).mock.calls.at(-1);
    if (call === undefined) throw new Error('exportSelection was not called');
    return call[1];
  }

  function renderSelectionSheet(h: Harness, over: Partial<ExportRequestState> = {}) {
    const renderSelection = vi.fn<(ids: readonly string[], scale: number) => Promise<Blob>>(() =>
      Promise.resolve(new Blob()),
    );
    const view = renderSheet(h, {
      currentPageId: 'p2',
      selection: SELECTION,
      renderSelection,
      ...over,
    });
    return { view, renderSelection };
  }

  async function ready(): Promise<void> {
    await waitFor(() => {
      expect(prepareButton().disabled).toBe(false);
    });
  }

  beforeEach(() => {
    vi.mocked(exportSelection).mockImplementation((_deps, request) => {
      request.onProgress?.(1, 1);
      return Promise.resolve(selectionFile(request.format));
    });
  });

  it('offers PNG, SVG and PDF with PNG preselected, no page range and paper lines off', async () => {
    const h = harness();
    renderSelectionSheet(h);
    expect(screen.getByText(t('export.selectionSubtitle'))).toBeTruthy();
    expect(screen.queryByText(GEOMETRY_SUBTITLE)).toBeNull();
    expect(sheet().dataset.exportScope).toBe('selection');
    await ready();

    const png = screen.getByRole('radio', { name: t('export.formatPng') });
    const svg = screen.getByRole('radio', { name: t('export.formatSvg') });
    const pdf = screen.getByRole('radio', { name: t('export.formatPdf') });
    expect([checked(png), checked(svg), checked(pdf)]).toEqual(['true', 'false', 'false']);
    expect(screen.queryByRole('radio', { name: t('export.formatNen') })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: t('export.rangeLabel') })).toBeNull();
    expect(screen.queryByRole('radio', { name: /^Current/ })).toBeNull();
    // PNG is always the print look (ruling 4): no Appearance, and no vector caption.
    expect(screen.queryByRole('radiogroup', { name: t('export.appearanceLabel') })).toBeNull();
    expect(screen.queryByText(t('export.noWatermarkNote'))).toBeNull();
    expect(checked(screen.getByRole('switch', { name: t('export.includeLines') }))).toBe('false');

    fireEvent.click(svg);
    expect(checked(svg)).toBe('true');
    expect(checked(screen.getByRole('radio', { name: /^As shown/ }))).toBe('true');
    expect(screen.getByText(t('export.noWatermarkNote'))).toBeTruthy();
    fireEvent.click(pdf);
    expect(screen.getByRole('radiogroup', { name: t('export.appearanceLabel') })).toBeTruthy();
    expect(checked(screen.getByRole('switch', { name: t('export.includeLines') }))).toBe('false');
    expect(screen.queryByRole('radiogroup', { name: t('export.rangeLabel') })).toBeNull();
  });

  it('moves the format choice and focus with the arrow keys, wrapping, and Appearance follows it', async () => {
    const h = harness();
    renderSelectionSheet(h);
    await ready();
    const png = screen.getByRole('radio', { name: t('export.formatPng') });
    const svg = screen.getByRole('radio', { name: t('export.formatSvg') });
    const pdf = screen.getByRole('radio', { name: t('export.formatPdf') });
    const appearance = () =>
      screen.queryByRole('radiogroup', { name: t('export.appearanceLabel') });
    expect([png.tabIndex, svg.tabIndex, pdf.tabIndex]).toEqual([0, -1, -1]);

    fireEvent.keyDown(png, { key: 'ArrowRight' });
    expect(checked(svg)).toBe('true');
    expect(document.activeElement).toBe(svg);
    expect(appearance()).not.toBeNull();
    fireEvent.keyDown(svg, { key: 'ArrowDown' });
    expect(checked(pdf)).toBe('true');
    expect(document.activeElement).toBe(pdf);
    expect(appearance()).not.toBeNull();
    fireEvent.keyDown(pdf, { key: 'ArrowRight' });
    expect(checked(png)).toBe('true');
    expect(document.activeElement).toBe(png);
    expect(appearance()).toBeNull();
    fireEvent.keyDown(png, { key: 'ArrowLeft' });
    expect(checked(pdf)).toBe('true');
    fireEvent.keyDown(pdf, { key: 'Home' });
    expect(checked(png)).toBe('true');
    fireEvent.keyDown(png, { key: 'End' });
    expect(checked(pdf)).toBe('true');
    expect(document.activeElement).toBe(pdf);
    expect([png.tabIndex, svg.tabIndex, pdf.tabIndex]).toEqual([-1, -1, 0]);
  });

  it('keeps the whole-notebook sheet unmarked', async () => {
    const h = harness();
    renderSheet(h);
    await screen.findByText(GEOMETRY_SUBTITLE);
    expect(sheet().hasAttribute('data-export-scope')).toBe(false);
    expect(screen.queryByRole('radio', { name: t('export.formatPng') })).toBeNull();
  });

  it('needs the editor renderer for every selection format', async () => {
    const h = harness();
    renderSelectionSheet(h, { renderSelection: null });
    await waitFor(() => {
      expect(readNotebook).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(hasEncryptedSource).toHaveBeenCalledTimes(1);
    });
    expect(prepareButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatSvg') }));
    expect(prepareButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatPdf') }));
    expect(prepareButton().disabled).toBe(true);
  });

  it('notes an encrypted source of the selected page only for a PDF with paper lines', async () => {
    const h = harness();
    vi.mocked(hasEncryptedSource).mockResolvedValue(true);
    renderSelectionSheet(h);
    await ready();
    await waitFor(() => {
      expect(hasEncryptedSource).toHaveBeenCalledWith(h.services, [{ id: 'p2' }]);
    });
    expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatPdf') }));
    expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: t('export.includeLines') }));
    expect(screen.getByText(t('export.encryptedNote'))).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatSvg') }));
    expect(screen.queryByText(t('export.encryptedNote'))).toBeNull();
  });

  it('prepares the selected items as one PNG with a determinate progress and offers the file', async () => {
    const h = harness();
    stubCanShare(() => true);
    const pending = deferred<SelectionExport>();
    vi.mocked(exportSelection).mockImplementation(() => pending.promise);
    const { renderSelection } = renderSelectionSheet(h);
    await ready();
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportSelection).toHaveBeenCalledTimes(1);
    });
    expect(h.installsReady).toHaveBeenCalledTimes(1);
    expect(exportNotebookPdf).not.toHaveBeenCalled();
    expect(vi.mocked(exportSelection).mock.calls[0]?.[0]).toMatchObject({
      services: h.services,
      createWorker: h.createWorker,
    });
    const request = lastSelectionRequest();
    expect(request).toMatchObject({
      notebookId: 'nb-1',
      selection: SELECTION,
      format: 'png',
      options: { style: 'asShown', includeLines: false },
    });
    expect(request.renderSelection).toBe(renderSelection);
    expect(sheet().dataset.phase).toBe('preparing');
    expect(sheet().querySelector('fieldset')?.disabled).toBe(true);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('0');
    expect(h.blockers[0]?.isBusy()).toBe(true);

    act(() => {
      request.onProgress?.(1, 1);
    });
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
    await act(async () => {
      pending.resolve(selectionFile('png'));
      await pending.promise;
    });
    const card = await screen.findByTestId('export-ready');
    expect(card.textContent).toContain('Geometry – 2026-12-09.png');
    expect(card.textContent).toContain(formatBytes(PNG_BODY.length));
    expect(card.textContent).not.toContain(
      t('export.readySummaryOne', { size: formatBytes(PNG_BODY.length) }),
    );
    expect(h.blockers[0]?.isBusy()).toBe(false);
    expect(h.offBlocker).toHaveBeenCalledTimes(1);

    fireEvent.click(button(t('export.saveCta')));
    await waitFor(() => {
      expect(h.saveFile).toHaveBeenCalledTimes(1);
    });
    expect(h.saveFile.mock.calls[0]?.[1]).toBe('Geometry – 2026-12-09.png');
    fireEvent.click(button(t('export.shareCta')));
    const data = h.share.mock.calls[0]?.[0];
    expect(data?.title).toBe('Geometry');
    expect(data?.files?.map((file) => [file.name, file.type])).toEqual([
      ['Geometry – 2026-12-09.png', 'image/png'],
    ]);
  });

  it('sends the SVG and PDF choices with the chosen appearance and lines', async () => {
    const h = harness();
    renderSelectionSheet(h);
    await ready();
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatSvg') }));
    fireEvent.click(screen.getByRole('radio', { name: /^Print-friendly/ }));
    fireEvent.click(screen.getByRole('switch', { name: t('export.includeLines') }));
    const card = await prepareToReady();
    expect(card.textContent).toContain('Geometry – 2026-12-09.svg');
    expect(lastSelectionRequest()).toMatchObject({
      format: 'svg',
      options: { style: 'print', includeLines: true },
    });
  });

  it('notes an item the selection export had to leave out on the ready card', async () => {
    const h = harness();
    vi.mocked(exportSelection).mockResolvedValueOnce(selectionFile('png', { skipped: 1 }));
    renderSelectionSheet(h);
    await ready();
    expect((await prepareToReady()).textContent).toContain(t('export.skippedNoteOne'));
  });

  it('shows the too-large message for a selection over a cap, and the failure message otherwise', async () => {
    const h = harness();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(exportSelection).mockRejectedValueOnce(new ExportCapError('strokes'));
    renderSelectionSheet(h);
    await ready();
    fireEvent.click(prepareButton());
    expect((await screen.findByRole('alert')).textContent).toBe(t('export.selectionTooLarge'));
    expect(sheet().dataset.phase).toBe('failed');
    expect(warn).not.toHaveBeenCalled();
    expect(h.offBlocker).toHaveBeenCalledTimes(1);

    vi.mocked(exportSelection).mockRejectedValueOnce(
      new Error('The selection export ran out of time'),
    );
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(t('export.failed'));
    });
    expect(warn).toHaveBeenCalledWith('[b7.export] the export failed', expect.any(Error));

    await prepareToReady();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(exportSelection).toHaveBeenCalledTimes(3);
  });

  it('Cancel stops the selection export and returns to step 1 with the choices kept', async () => {
    const h = harness();
    const pending = deferred<SelectionExport>();
    vi.mocked(exportSelection).mockImplementation(() => pending.promise);
    renderSelectionSheet(h);
    await ready();
    fireEvent.click(screen.getByRole('radio', { name: t('export.formatPdf') }));
    fireEvent.click(prepareButton());
    await waitFor(() => {
      expect(exportSelection).toHaveBeenCalledTimes(1);
    });
    const request = lastSelectionRequest();
    fireEvent.click(button(t('common.cancel')));
    expect(request.signal?.aborted).toBe(true);
    expect(sheet().dataset.phase).toBe('choose');
    expect(checked(screen.getByRole('radio', { name: t('export.formatPdf') }))).toBe('true');

    await act(async () => {
      pending.reject(new DOMException('Export cancelled', 'AbortError'));
      await pending.promise.catch(() => undefined);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('export-ready')).toBeNull();
    expect(h.offBlocker).toHaveBeenCalledTimes(1);
  });
});
