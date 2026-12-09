import { act, cleanup, render, screen } from '@testing-library/react';
import { type ComponentType, type JSX, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as LazySheetsModule from './lazySheets';

/**
 * T9a: a sheet chunk that fails to load (offline, or a chunk of an older build) must not poison the sheet. Vite's
 * preload helper rejects, or resolves `undefined` when B14's `vite:preloadError` listener prevents the error. Either is
 * a failed attempt: the next warm-up or open loads again; a cold open closes its panel with `library.operationFailed`
 * and never opens by itself later; the Library warms again when the network comes back.
 */

type Mode = 'component' | 'undefined' | 'reject';

const sheets = vi.hoisted(() => {
  const state = {
    mode: 'component' as Mode,
    /** Export names in the order the loader read them: one read per load attempt. */
    reads: [] as string[],
    components: new Map<string, unknown>(),
    read(name: string): unknown {
      state.reads.push(name);
      if (state.mode === 'reject')
        throw new TypeError('Failed to fetch dynamically imported module');
      return state.mode === 'undefined' ? undefined : state.components.get(name);
    },
  };
  return state;
});
const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));

vi.mock('../status/toasts', () => ({ showToast }));
vi.mock('./NewNotebookSheet', () => ({
  get NewNotebookSheet() {
    return sheets.read('NewNotebookSheet');
  },
}));
vi.mock('./OperationSheet', () => ({
  get NameSheet() {
    return sheets.read('NameSheet');
  },
  get MoveSheet() {
    return sheets.read('MoveSheet');
  },
  get TagsSheet() {
    return sheets.read('TagsSheet');
  },
}));
vi.mock('./smartViews/SmartViewSheet', () => ({
  get SmartViewSheet() {
    return sheets.read('SmartViewSheet');
  },
}));

const SHEETS = ['NewNotebookSheet', 'NameSheet', 'MoveSheet', 'TagsSheet', 'SmartViewSheet'];

/** The loads run in parallel, so compare the export names read regardless of order. */
function sorted(names: readonly string[]): string[] {
  return [...names].sort();
}

function fakeSheet(title: string) {
  return function FakeSheet(): JSX.Element {
    return <div role="dialog" aria-label={title} />;
  };
}

type LazySheets = typeof LazySheetsModule;
type CloseSheet = ComponentType<{ readonly close?: () => void; readonly onClose?: () => void }>;

/** A fresh copy of the module per test, so a sheet loaded in one test is not reused by the next. */
async function freshSheets(): Promise<LazySheets> {
  vi.resetModules();
  return import('./lazySheets');
}

/** The panel as the Library renders it: the sheet while open, and `close` clears the panel. */
function Panel({ Sheet, via }: { readonly Sheet: CloseSheet; readonly via: 'close' | 'onClose' }) {
  const [open, setOpen] = useState(true);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open
      </button>
      {open ? via === 'close' ? <Sheet close={close} /> : <Sheet onClose={close} /> : null}
    </>
  );
}

/** Lets the loads settle and React commit what follows. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let consoleError: MockInstance<typeof console.error>;
const pageErrors: unknown[] = [];
const onPageError = (event: ErrorEvent): void => {
  pageErrors.push(event.error);
};

beforeEach(() => {
  sheets.mode = 'component';
  sheets.reads.length = 0;
  sheets.components.clear();
  sheets.components.set('NewNotebookSheet', fakeSheet('New notebook'));
  sheets.components.set('NameSheet', fakeSheet('Rename'));
  sheets.components.set('MoveSheet', fakeSheet('Move'));
  sheets.components.set('TagsSheet', fakeSheet('Edit tags'));
  sheets.components.set('SmartViewSheet', fakeSheet('New smart view'));
  showToast.mockReset();
  pageErrors.length = 0;
  window.addEventListener('error', onPageError);
  consoleError = vi.spyOn(console, 'error');
});

afterEach(() => {
  cleanup();
  window.removeEventListener('error', onPageError);
  consoleError.mockRestore();
});

/** No page error and no React error log (an unhandled rejection fails the run on its own). */
function expectNoPageError(): void {
  expect(pageErrors).toEqual([]);
  expect(consoleError).not.toHaveBeenCalled();
}

describe('[P1-B] lazy sheets recover from a failed load (T9a)', () => {
  it.each(['undefined', 'reject'] as const)(
    'a warm-up whose load fails (%s) leaves the sheet cold, and the next warm-up loads it',
    async (mode) => {
      const lazy = await freshSheets();
      sheets.mode = mode;
      await lazy.warmLibrarySheets();
      expect(sorted(sheets.reads)).toEqual(sorted(SHEETS));

      sheets.mode = 'component';
      await lazy.warmLibrarySheets();
      expect(sorted(sheets.reads)).toEqual(sorted([...SHEETS, ...SHEETS]));
      // Loaded: the sheet is on screen in the same render as the open, and nothing loads again.
      render(<Panel Sheet={lazy.NewNotebookSheet as unknown as CloseSheet} via="close" />);
      expect(screen.getByRole('dialog', { name: 'New notebook' })).toBeTruthy();
      await lazy.warmLibrarySheets();
      expect(sheets.reads).toHaveLength(SHEETS.length * 2);
      expect(showToast).not.toHaveBeenCalled();
      expectNoPageError();
    },
  );

  it('a cold open renders nothing while the chunk loads, then the sheet', async () => {
    const lazy = await freshSheets();
    render(<Panel Sheet={lazy.NameSheet as unknown as CloseSheet} via="close" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await settle();
    expect(screen.getByRole('dialog', { name: 'Rename' })).toBeTruthy();
    expect(showToast).not.toHaveBeenCalled();
    expectNoPageError();
  });

  it.each([
    ['undefined', 'close', 'NewNotebookSheet'],
    ['reject', 'close', 'MoveSheet'],
    ['reject', 'onClose', 'SmartViewSheet'],
    ['undefined', 'onClose', 'SmartViewSheet'],
  ] as const)(
    'a cold open whose load fails (%s) closes its panel through %s and shows library.operationFailed',
    async (mode, via, name) => {
      const lazy = await freshSheets();
      const Sheet = lazy[name] as unknown as CloseSheet;
      sheets.mode = mode;
      render(<Panel Sheet={Sheet} via={via} />);
      await settle();
      expect(showToast).toHaveBeenCalledExactlyOnceWith({
        key: 'library.operationFailed',
        tone: 'danger',
      });
      expect(screen.queryByRole('dialog')).toBeNull();

      // A later warm-up loads the sheet but does not open the closed panel by itself.
      sheets.mode = 'component';
      await act(async () => {
        await lazy.warmLibrarySheets();
      });
      expect(screen.queryByRole('dialog')).toBeNull();

      // The next tap mounts the sheet again and shows it at once.
      act(() => {
        screen.getByRole('button', { name: 'Open' }).click();
      });
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(showToast).toHaveBeenCalledTimes(1);
      expectNoPageError();
    },
  );

  it('a cold open closed before its load fails shows nothing', async () => {
    const lazy = await freshSheets();
    sheets.mode = 'reject';
    const close = vi.fn();
    const Sheet = lazy.TagsSheet as unknown as CloseSheet;
    const view = render(<Sheet close={close} />);
    view.unmount();
    await settle();
    expect(close).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expectNoPageError();
  });
});

describe('[P1-B] warmLibrarySheetsWhenIdle (T9a)', () => {
  it('without requestIdleCallback warms 1.5 s after the first render; cancel clears the timer and the listener', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const lazy = await freshSheets();
    sheets.mode = 'reject';
    let tick: (() => void) | undefined;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      callback: () => void,
      ms?: number,
    ) => {
      expect(ms).toBe(1500);
      tick = callback;
      return 42;
    }) as unknown as typeof setTimeout);
    const cancel = lazy.warmLibrarySheetsWhenIdle();
    setTimeoutSpy.mockRestore();
    expect(sheets.reads).toEqual([]);
    tick?.();
    await vi.waitFor(() => {
      expect(sorted(sheets.reads)).toEqual(sorted(SHEETS));
    });
    await settle();

    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    cancel();
    expect(clearTimeoutSpy).toHaveBeenCalledWith(42);
    // Nothing listens any more: a sheet that failed would otherwise load again here.
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(sheets.reads).toHaveLength(SHEETS.length);
    expectNoPageError();
  });

  it('warms at idle (4 s timeout), and again each time the network comes back until the sheets are loaded', async () => {
    let idle: (() => void) | undefined;
    const requestIdleCallback = vi.fn((callback: () => void) => {
      idle = callback;
      return 7;
    });
    const cancelIdleCallback = vi.fn();
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', cancelIdleCallback);
    const lazy = await freshSheets();
    sheets.mode = 'reject';
    const cancel = lazy.warmLibrarySheetsWhenIdle();
    expect(requestIdleCallback).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      timeout: 4000,
    });
    idle?.();
    await vi.waitFor(() => {
      expect(sheets.reads).toHaveLength(SHEETS.length);
    });
    await settle();

    sheets.mode = 'component';
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => {
      expect(sorted(sheets.reads)).toEqual(sorted([...SHEETS, ...SHEETS]));
    });
    await settle();
    // Loaded by the network's return: the sheet is on screen in the same render as the open.
    render(<Panel Sheet={lazy.SmartViewSheet as unknown as CloseSheet} via="onClose" />);
    expect(screen.getByRole('dialog', { name: 'New smart view' })).toBeTruthy();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(sheets.reads).toHaveLength(SHEETS.length * 2);

    cancel();
    expect(cancelIdleCallback).toHaveBeenCalledExactlyOnceWith(7);
    expect(showToast).not.toHaveBeenCalled();
    expectNoPageError();
  });

  it('cancel before idle loads nothing, even when the network comes back', async () => {
    vi.stubGlobal(
      'requestIdleCallback',
      vi.fn(() => 7),
    );
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const lazy = await freshSheets();
    lazy.warmLibrarySheetsWhenIdle()();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(sheets.reads).toEqual([]);
  });
});
