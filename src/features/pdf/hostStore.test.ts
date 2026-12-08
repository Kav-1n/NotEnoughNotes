/**
 * The PDF host store (B7 items 1 to 3): one password dialog at a time in request order (cancel and abort resolve
 * `null`), the import progress pill throttled to one update a second (the last page always shows), the import error
 * pill, and the runtime latch that mounts the host UI the first time something shows.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPdfHostStore, pdfHostStore, PROGRESS_THROTTLE_MS } from './hostStore';
import {
  activatePdfHost,
  isPdfHostActive,
  notifyPdfImported,
  onPdfImported,
  pdfjsConfig,
  pdfRequestBlob,
  resetPdfRuntimeForTests,
  setPdfjsConfig,
  setPdfRequestBlob,
  subscribePdfHostActive,
} from './runtime';

afterEach(() => {
  resetPdfRuntimeForTests();
});

describe('createPdfHostStore', () => {
  it('shows one password request at a time, in order', async () => {
    const onShow = vi.fn();
    const store = createPdfHostStore(() => 0, onShow);
    const seen: (string | null)[] = [];
    store.subscribe(() => {
      seen.push(store.get().password?.filename ?? null);
    });
    const first = store.askPassword({ filename: 'a.pdf', wrong: false });
    const second = store.askPassword({ filename: null, wrong: true });
    expect(store.get().password).toMatchObject({ filename: 'a.pdf', wrong: false });

    store.get().password?.answer('secret');
    await expect(first).resolves.toBe('secret');
    expect(store.get().password).toMatchObject({ filename: null, wrong: true });

    const ask = store.get().password;
    ask?.answer(null);
    ask?.answer('too late');
    await expect(second).resolves.toBeNull();
    expect(store.get()).toEqual({ password: null, progress: null, error: null });
    expect(seen).toEqual(['a.pdf', null, null, null]);
    expect(onShow).toHaveBeenCalled();
  });

  it('resolves null when the request is aborted, before or while it shows', async () => {
    const store = createPdfHostStore();
    const shown = new AbortController();
    const waiting = new AbortController();
    const first = store.askPassword({ filename: 'one.pdf', wrong: false, signal: shown.signal });
    const second = store.askPassword({ filename: 'two.pdf', wrong: false, signal: waiting.signal });
    const third = store.askPassword({ filename: 'three.pdf', wrong: false });
    waiting.abort();
    expect(store.get().password?.filename).toBe('one.pdf');

    shown.abort();
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
    expect(store.get().password?.filename).toBe('three.pdf');
    store.get().password?.answer('pw');
    await expect(third).resolves.toBe('pw');
    expect(store.get().password).toBeNull();
  });

  it('throttles progress to one update a second and always shows the last page', () => {
    let now = 0;
    const cancel = vi.fn();
    const store = createPdfHostStore(() => now);
    const handle = store.startProgress(10, cancel);
    expect(store.get().progress).toMatchObject({ done: 0, total: 10 });

    handle.update(1);
    expect(store.get().progress?.done).toBe(1);
    now = PROGRESS_THROTTLE_MS - 1;
    handle.update(2);
    expect(store.get().progress?.done).toBe(1);
    now = PROGRESS_THROTTLE_MS;
    handle.update(3);
    expect(store.get().progress?.done).toBe(3);
    now += 1;
    handle.update(12);
    expect(store.get().progress?.done).toBe(10);

    store.get().progress?.cancel?.();
    expect(cancel).toHaveBeenCalledTimes(1);
    const cancelAfterEnd = store.get().progress?.cancel;
    handle.end();
    handle.end();
    cancelAfterEnd?.();
    handle.update(10);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(store.get().progress).toBeNull();
  });

  it('lets a newer progress pill replace an older one without the older one touching it', () => {
    const store = createPdfHostStore(() => 0);
    const older = store.startProgress(5);
    const newer = store.startProgress(3);
    expect(store.get().progress).toMatchObject({ total: 3, cancel: null });
    older.update(5);
    older.end();
    expect(store.get().progress).toMatchObject({ total: 3, done: 0 });
    newer.end();
    expect(store.get().progress).toBeNull();
  });

  it('shows the import error with its retry and dismisses it once', () => {
    const store = createPdfHostStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const retry = vi.fn();
    store.showError('bad.pdf', retry);
    expect(store.get().error).toMatchObject({ filename: 'bad.pdf' });
    store.get().error?.retry?.();
    expect(retry).toHaveBeenCalledTimes(1);
    store.showError('worse.pdf');
    expect(store.get().error).toMatchObject({ filename: 'worse.pdf', retry: null });
    store.dismissError();
    store.dismissError();
    expect(store.get().error).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe('the PDF runtime', () => {
  it('activates the host once, the first time the app store shows something', () => {
    const listener = vi.fn();
    subscribePdfHostActive(listener);
    expect(isPdfHostActive()).toBe(false);
    pdfHostStore.showError('x.pdf');
    pdfHostStore.dismissError();
    activatePdfHost();
    expect(isPdfHostActive()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps late bindings until they are replaced or reset', () => {
    setPdfjsConfig({ assetBase: '/a/' });
    setPdfjsConfig({ createWorker: undefined });
    expect(pdfjsConfig()).toEqual({ assetBase: '/a/', createWorker: undefined });

    const request = vi.fn(() => Promise.resolve(new Blob()));
    const release = setPdfRequestBlob(request);
    expect(pdfRequestBlob()).toBe(request);
    const other = vi.fn(() => Promise.resolve(new Blob()));
    setPdfRequestBlob(other);
    release();
    expect(pdfRequestBlob()).toBe(other);

    const imported: string[] = [];
    const off = onPdfImported((notebookId, hash) => imported.push(`${notebookId}:${hash}`));
    notifyPdfImported('nb', 'h');
    off();
    notifyPdfImported('nb', 'ignored');
    expect(imported).toEqual(['nb:h']);

    resetPdfRuntimeForTests();
    expect(pdfjsConfig()).toEqual({});
    expect(pdfRequestBlob()).toBeUndefined();
  });
});
