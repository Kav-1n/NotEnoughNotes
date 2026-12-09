/**
 * The export host's lazy state (B7 items 10 and 11, ambiguity 71): the open request (a fresh id per request, closed
 * only by its own sheet), and the host UI, which loads on the first request or PDF backups run and registers through
 * the boot's `registerHost` once per binding.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closeExport,
  exportRequest,
  openExportRequest,
  resetExportHostForTests,
  runBackups,
  subscribeExportRequest,
} from './host';
import {
  resetExportRuntimeForTests,
  setExportDeps,
  type ExportRequest,
  type ExportRuntimeDeps,
} from './runtime';

/** The host UI chunk; reading its export counts a load, and `fail` makes the load reject. */
const ui = vi.hoisted(() => ({
  loads: 0,
  fail: false,
  ExportHostUi: (): null => null,
}));
const backups = vi.hoisted(() => ({
  runPdfBackups: vi.fn((_deps: unknown) => Promise.resolve()),
}));

vi.mock('./ui/ExportHostUi', () => ({
  get ExportHostUi() {
    ui.loads += 1;
    if (ui.fail) throw new Error('the chunk did not load');
    return ui.ExportHostUi;
  },
}));
vi.mock('./backupExporter', () => ({ runPdfBackups: backups.runPdfBackups }));

function fakeDeps(registerHost?: ExportRuntimeDeps['registerHost']): ExportRuntimeDeps {
  return {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    services: () => {
      throw new ReferenceError('services before compose step 7');
    },
    loadEditorInstalls: () => Promise.resolve(() => undefined),
    registerHost,
  };
}

const editorRequest: ExportRequest = {
  notebookIds: ['nb-1'],
  pageIds: ['p-2', 'p-3'],
  currentPageId: 'p-2',
  source: 'editor',
};

/** Lets the dynamic import and its `then` settle. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  resetExportHostForTests();
  resetExportRuntimeForTests();
  vi.clearAllMocks();
  ui.loads = 0;
  ui.fail = false;
});

describe('export requests', () => {
  it('opens a copy of the request with a fresh id', () => {
    const onRequest = vi.fn();
    subscribeExportRequest(onRequest);
    const notebookIds = ['nb-1'];
    const pageIds = ['p-2', 'p-3'];

    openExportRequest({ ...editorRequest, notebookIds, pageIds });
    notebookIds.push('nb-9');
    pageIds.push('p-9');

    expect(exportRequest()).toEqual({ id: 1, ...editorRequest });
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  it('copies a selection request and keeps its renderer (C2)', () => {
    const renderSelection = vi.fn(() => Promise.resolve(new Blob()));
    const strokeIds = ['s1'];
    const itemIds = ['i1'];
    const bounds = { x: 1, y: 2, w: 3, h: 4 };

    openExportRequest({
      ...editorRequest,
      selection: { pageId: 'p-2', strokeIds, itemIds, bounds },
      renderSelection,
    });
    // The editor's selection changes while the sheet is open; the request keeps what was selected.
    strokeIds.push('s9');
    itemIds.length = 0;
    bounds.w = 99;

    expect(exportRequest()).toEqual({
      id: 1,
      ...editorRequest,
      selection: {
        pageId: 'p-2',
        strokeIds: ['s1'],
        itemIds: ['i1'],
        bounds: { x: 1, y: 2, w: 3, h: 4 },
      },
      renderSelection,
    });
    expect(exportRequest()?.renderSelection).toBe(renderSelection);
  });

  it('stores a selection request without a renderer as null and a plain request without either key', () => {
    openExportRequest({
      ...editorRequest,
      selection: {
        pageId: 'p-2',
        strokeIds: [],
        itemIds: ['i1'],
        bounds: { x: 0, y: 0, w: 10, h: 10 },
      },
    });
    expect(exportRequest()?.renderSelection).toBeNull();

    openExportRequest(editorRequest);
    const plain = exportRequest();
    expect(plain).not.toBeNull();
    expect(Object.keys(plain ?? {})).not.toContain('selection');
    expect(Object.keys(plain ?? {})).not.toContain('renderSelection');
  });

  it('replaces an open request with a new id and keeps a null page list', () => {
    openExportRequest(editorRequest);
    openExportRequest({
      notebookIds: ['nb-1', 'nb-2'],
      pageIds: null,
      currentPageId: null,
      source: 'library',
    });
    expect(exportRequest()).toEqual({
      id: 2,
      notebookIds: ['nb-1', 'nb-2'],
      pageIds: null,
      currentPageId: null,
      source: 'library',
    });
  });

  it('ignores a request without notebooks and loads no host for it', async () => {
    const onRequest = vi.fn();
    const registerHost = vi.fn();
    setExportDeps(fakeDeps(registerHost));
    subscribeExportRequest(onRequest);
    openExportRequest({ ...editorRequest, notebookIds: [] });
    await settle();
    expect(exportRequest()).toBeNull();
    expect(onRequest).not.toHaveBeenCalled();
    expect(ui.loads).toBe(0);
    expect(registerHost).not.toHaveBeenCalled();
  });

  it('closes only the request it names, or whatever is open without an id', () => {
    const onRequest = vi.fn();
    const unsubscribe = subscribeExportRequest(onRequest);

    closeExport();
    expect(onRequest).not.toHaveBeenCalled();

    openExportRequest(editorRequest);
    openExportRequest(editorRequest);
    closeExport(1);
    expect(exportRequest()?.id).toBe(2);
    expect(onRequest).toHaveBeenCalledTimes(2);

    closeExport(2);
    expect(exportRequest()).toBeNull();
    expect(onRequest).toHaveBeenCalledTimes(3);

    openExportRequest(editorRequest);
    closeExport();
    expect(exportRequest()).toBeNull();
    expect(onRequest).toHaveBeenCalledTimes(5);

    unsubscribe();
    openExportRequest(editorRequest);
    expect(onRequest).toHaveBeenCalledTimes(5);
  });

  it('lets a listener unsubscribe while the others are notified', () => {
    const calls: string[] = [];
    const unsubscribeFirst = subscribeExportRequest(() => {
      calls.push('first');
      unsubscribeFirst();
    });
    subscribeExportRequest(() => {
      calls.push('second');
    });
    openExportRequest(editorRequest);
    openExportRequest(editorRequest);
    expect(calls).toEqual(['first', 'second', 'second']);
  });

  it('forgets the request, the ids and every listener on reset', () => {
    const onRequest = vi.fn();
    subscribeExportRequest(onRequest);
    openExportRequest(editorRequest);
    openExportRequest(editorRequest);

    resetExportHostForTests();
    expect(exportRequest()).toBeNull();

    openExportRequest(editorRequest);
    expect(exportRequest()?.id).toBe(1);
    expect(onRequest).toHaveBeenCalledTimes(2);
  });
});

describe('the export host registration', () => {
  it('loads and registers the host UI on the first request, once per binding', async () => {
    const registerHost = vi.fn();
    setExportDeps(fakeDeps(registerHost));
    openExportRequest(editorRequest);
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(1);
    });
    expect(registerHost).toHaveBeenCalledWith(ui.ExportHostUi);

    closeExport();
    openExportRequest(editorRequest);
    await settle();
    expect(registerHost).toHaveBeenCalledTimes(1);

    // A new binding (compose ran again after a dispose dropped the fill) registers the loaded UI again.
    const again = vi.fn();
    setExportDeps(fakeDeps(again));
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(again).toHaveBeenCalledWith(ui.ExportHostUi);
    });
    expect(registerHost).toHaveBeenCalledTimes(1);
    expect(ui.loads).toBe(1);
  });

  it('loads nothing without a registrar and registers nothing after the uninstall', async () => {
    openExportRequest(editorRequest);
    setExportDeps(fakeDeps());
    openExportRequest(editorRequest);
    await settle();
    expect(ui.loads).toBe(0);

    const registerHost = vi.fn();
    const release = setExportDeps(fakeDeps(registerHost));
    openExportRequest(editorRequest);
    release();
    await settle();
    expect(ui.loads).toBe(1);
    expect(registerHost).not.toHaveBeenCalled();
  });

  it('warns when the host UI does not load and tries again on the next request', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registerHost = vi.fn();
    setExportDeps(fakeDeps(registerHost));
    ui.fail = true;
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        '[b7.export] the export host UI did not load',
        expect.any(Error),
      );
    });
    expect(registerHost).not.toHaveBeenCalled();

    ui.fail = false;
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledWith(ui.ExportHostUi);
    });
    expect(ui.loads).toBe(2);
  });

  it('forgets the loaded UI and its registration on reset', async () => {
    const registerHost = vi.fn();
    setExportDeps(fakeDeps(registerHost));
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(1);
    });
    resetExportHostForTests();
    openExportRequest(editorRequest);
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(2);
    });
    expect(ui.loads).toBe(2);
  });
});

describe('runBackups', () => {
  it('does nothing before the boot binds its deps', async () => {
    await runBackups();
    await settle();
    expect(backups.runPdfBackups).not.toHaveBeenCalled();
    expect(ui.loads).toBe(0);
  });

  it('mounts the host for its pill and runs the PDF backups with the deps', async () => {
    const registerHost = vi.fn();
    const deps = fakeDeps(registerHost);
    setExportDeps(deps);
    await runBackups();
    expect(backups.runPdfBackups).toHaveBeenCalledWith(deps);
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledWith(ui.ExportHostUi);
    });
  });

  it('passes a failed run on to its caller', async () => {
    const failure = new Error('Drive went away');
    backups.runPdfBackups.mockRejectedValueOnce(failure);
    setExportDeps(fakeDeps());
    await expect(runBackups()).rejects.toBe(failure);
  });
});
