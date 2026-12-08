/**
 * The PDF host store (B7 items 1 to 3): one password dialog at a time in request order (cancel and abort resolve
 * `null`), the import progress pill throttled to one update a second (the last page always shows), the import error
 * pill, and the app store's first notice, which loads the host UI and registers it through the boot's `registerHost`
 * (ambiguity 71). Also the late bindings of `runtime.ts`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPdfHostStore,
  pdfHostStore,
  PROGRESS_THROTTLE_MS,
  resetPdfHostForTests,
} from './hostStore';
import { configurePdfjs } from './pdfjs';
import { bindPdf, pdfBindings, resetPdfRuntimeForTests } from './runtime';

/** The host UI chunk; reading its export counts a load, and `fail` makes the load reject. */
const ui = vi.hoisted(() => ({
  loads: 0,
  fail: false,
  PdfHostUi: (): null => null,
}));

vi.mock('./ui/PdfHostUi', () => ({
  get PdfHostUi() {
    ui.loads += 1;
    if (ui.fail) throw new Error('the chunk did not load');
    return ui.PdfHostUi;
  },
}));

/** Lets the dynamic import and its `then` settle. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  pdfHostStore.dismissError();
  resetPdfHostForTests();
  resetPdfRuntimeForTests();
  ui.loads = 0;
  ui.fail = false;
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

describe('the PDF bindings', () => {
  it('binds the late values and releases only its own binding', () => {
    expect(pdfBindings()).toEqual({});
    const first = { assetBase: '/a/' };
    const releaseFirst = bindPdf(first);
    expect(pdfBindings()).toBe(first);

    const second = { assetBase: '/b/', requestBlob: () => Promise.resolve(new Blob()) };
    const releaseSecond = bindPdf(second);
    releaseFirst();
    expect(pdfBindings()).toBe(second);
    releaseSecond();
    releaseSecond();
    expect(pdfBindings()).toEqual({});

    bindPdf(first);
    resetPdfRuntimeForTests();
    expect(pdfBindings()).toEqual({});
  });

  it('lets configurePdfjs set the worker factory and asset base on top of the other bindings', () => {
    const requestBlob = (): Promise<Blob> => Promise.resolve(new Blob());
    bindPdf({ requestBlob, assetBase: '/old/' });
    configurePdfjs({ assetBase: '/pdfjs/' });
    expect(pdfBindings()).toEqual({ requestBlob, assetBase: '/pdfjs/' });
  });
});

describe('the app host store', () => {
  it('loads and registers the host UI on its first notice, once per binding', async () => {
    const registerHost = vi.fn();
    bindPdf({ registerHost });
    pdfHostStore.showError('a.pdf');
    pdfHostStore.showError('b.pdf');
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(1);
    });
    expect(registerHost).toHaveBeenCalledWith(ui.PdfHostUi);

    pdfHostStore.dismissError();
    pdfHostStore.startProgress(2).end();
    await settle();
    expect(registerHost).toHaveBeenCalledTimes(1);

    // A new binding (compose ran again after a dispose dropped the fill) registers the loaded UI again.
    const again = vi.fn();
    bindPdf({ registerHost: again });
    pdfHostStore.showError('c.pdf');
    await vi.waitFor(() => {
      expect(again).toHaveBeenCalledWith(ui.PdfHostUi);
    });
    expect(registerHost).toHaveBeenCalledTimes(1);
    expect(ui.loads).toBe(1);
  });

  it('loads nothing without a registrar and registers nothing after the uninstall', async () => {
    pdfHostStore.showError('a.pdf');
    await settle();
    expect(ui.loads).toBe(0);

    const registerHost = vi.fn();
    const release = bindPdf({ registerHost });
    pdfHostStore.showError('b.pdf');
    release();
    await settle();
    expect(ui.loads).toBe(1);
    expect(registerHost).not.toHaveBeenCalled();
  });

  it('warns when the host UI does not load and tries again on the next notice', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const registerHost = vi.fn();
    bindPdf({ registerHost });
    ui.fail = true;
    pdfHostStore.showError('a.pdf');
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith('[b7.pdf] the PDF host UI did not load', expect.any(Error));
    });
    expect(registerHost).not.toHaveBeenCalled();

    ui.fail = false;
    pdfHostStore.showError('b.pdf');
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledWith(ui.PdfHostUi);
    });
    expect(ui.loads).toBe(2);
  });

  it('forgets the loaded UI and its registration on reset', async () => {
    const registerHost = vi.fn();
    bindPdf({ registerHost });
    pdfHostStore.showError('a.pdf');
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(1);
    });
    resetPdfHostForTests();
    pdfHostStore.showError('b.pdf');
    await vi.waitFor(() => {
      expect(registerHost).toHaveBeenCalledTimes(2);
    });
    expect(ui.loads).toBe(2);
  });
});
