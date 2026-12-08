import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activateExportHost,
  closeExport,
  exportDeps,
  exportRequest,
  isExportHostActive,
  openExport,
  resetExportRuntimeForTests,
  setExportDeps,
  subscribeExportHostActive,
  subscribeExportRequest,
  type ExportRequest,
  type ExportRuntimeDeps,
} from './runtime';

function fakeDeps(): ExportRuntimeDeps {
  return {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    services: () => {
      throw new ReferenceError('services before compose step 7');
    },
    loadEditorInstalls: () => Promise.resolve(() => undefined),
  };
}

const editorRequest: ExportRequest = {
  notebookIds: ['nb-1'],
  pageIds: ['p-2', 'p-3'],
  currentPageId: 'p-2',
  source: 'editor',
};

afterEach(() => {
  resetExportRuntimeForTests();
});

describe('export runtime deps', () => {
  it('binds the late deps and releases only its own binding', () => {
    expect(exportDeps()).toBeNull();
    const first = fakeDeps();
    const releaseFirst = setExportDeps(first);
    expect(exportDeps()).toBe(first);

    const second = fakeDeps();
    const releaseSecond = setExportDeps(second);
    releaseFirst();
    expect(exportDeps()).toBe(second);
    releaseSecond();
    expect(exportDeps()).toBeNull();
  });
});

describe('export host latch', () => {
  it('stays off until activated, then notifies once and stays on', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeExportHostActive(listener);
    expect(isExportHostActive()).toBe(false);

    activateExportHost();
    activateExportHost();
    expect(isExportHostActive()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    resetExportRuntimeForTests();
    activateExportHost();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('export requests', () => {
  it('opens a copy of the request with a fresh id and turns the host latch on', () => {
    const onRequest = vi.fn();
    const onHost = vi.fn();
    subscribeExportRequest(onRequest);
    subscribeExportHostActive(onHost);
    const notebookIds = ['nb-1'];
    const pageIds = ['p-2', 'p-3'];

    openExport({ ...editorRequest, notebookIds, pageIds });
    notebookIds.push('nb-9');
    pageIds.push('p-9');

    expect(exportRequest()).toEqual({ id: 1, ...editorRequest });
    expect(isExportHostActive()).toBe(true);
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(onHost).toHaveBeenCalledTimes(1);
  });

  it('replaces an open request with a new id and keeps a null page list', () => {
    openExport(editorRequest);
    openExport({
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

  it('ignores a request without notebooks', () => {
    const onRequest = vi.fn();
    subscribeExportRequest(onRequest);
    openExport({ ...editorRequest, notebookIds: [] });
    expect(exportRequest()).toBeNull();
    expect(isExportHostActive()).toBe(false);
    expect(onRequest).not.toHaveBeenCalled();
  });

  it('closes only the request it names, or whatever is open without an id', () => {
    const onRequest = vi.fn();
    const unsubscribe = subscribeExportRequest(onRequest);

    closeExport();
    expect(onRequest).not.toHaveBeenCalled();

    openExport(editorRequest);
    openExport(editorRequest);
    closeExport(1);
    expect(exportRequest()?.id).toBe(2);
    expect(onRequest).toHaveBeenCalledTimes(2);

    closeExport(2);
    expect(exportRequest()).toBeNull();
    expect(onRequest).toHaveBeenCalledTimes(3);

    openExport(editorRequest);
    closeExport();
    expect(exportRequest()).toBeNull();
    expect(onRequest).toHaveBeenCalledTimes(5);

    unsubscribe();
    openExport(editorRequest);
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
    openExport(editorRequest);
    openExport(editorRequest);
    expect(calls).toEqual(['first', 'second', 'second']);
  });

  it('forgets the request, the ids and every listener on reset', () => {
    const onRequest = vi.fn();
    subscribeExportRequest(onRequest);
    setExportDeps(fakeDeps());
    openExport(editorRequest);
    openExport(editorRequest);

    resetExportRuntimeForTests();
    expect(exportDeps()).toBeNull();
    expect(exportRequest()).toBeNull();
    expect(isExportHostActive()).toBe(false);

    openExport(editorRequest);
    expect(exportRequest()?.id).toBe(1);
    expect(onRequest).toHaveBeenCalledTimes(2);
  });
});
