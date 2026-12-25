// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createActionRegistry, type ActionContext, type ActionRegistry } from '@/engine/actions';
import type {
  ClientRect,
  Engine,
  EngineExtension,
  EngineExtensionContext,
  RevealOptions,
} from '@/engine/types';
import type { Point } from '@/lib/pure/geometry';
import type { ModelContext } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import { t } from '@/ui/strings';
import { FIND_JUMP_MS } from './constants';
import { createFindExtension, nearestPan, readoutText } from './extension';
import { findControllerOf } from './find';
import { setPendingReveal, takePendingReveal } from './reveal';
import type { FindResult } from './types';

const text = (...inserts: string[]) => ({ toDelta: () => inserts.map((insert) => ({ insert })) });
const block = (...children: unknown[]) => ({ toArray: () => children });

/** Where each page starts in client px at scroll 0 (pages stack vertically). */
const PAGE_TOP: Record<string, number> = { p1: 0, p2: 1000, p3: 5000 };
const ITEMS: Record<string, { id: string; y: number; text: string }> = {
  p1: { id: 'a', y: 100, text: 'alpha beta' },
  p2: { id: 'b', y: 200, text: 'beta gamma' },
  p3: { id: 'c', y: 100, text: 'beta' },
};
const RESULT: FindResult = {
  pages: ['p1', 'p2', 'p3'].map((pageId, i) => ({
    pageId,
    pageNo: i + 1,
    terms: ['beta'],
    sources: ['typed'],
  })),
  partial: false,
};
const KEYBOARD: ActionContext = { screen: 'editor', source: 'keyboard' };

const flushAsync = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

interface Harness {
  readonly ctx: EngineExtensionContext;
  readonly actions: ActionRegistry;
  readonly engine: Engine;
  readonly viewport: HTMLElement;
  readonly overlay: HTMLElement;
  readonly panBy: Mock<(dx: number, dy: number) => void>;
  readonly reveal: Mock<(rect: ClientRect, options?: RevealOptions) => void>;
  readonly scrollToPage: Mock<(pageId: string) => void>;
  readonly announced: string[];
  readonly scroll: { x: number; y: number };
  readonly laidOut: Set<string>;
  readonly runFrames: (now?: number) => void;
  readonly cancelFrame: Mock<(handle: number) => void>;
}

function setup(options: { reducedMotion?: boolean } = {}): Harness {
  const viewport = document.createElement('div');
  const overlay = document.createElement('div');
  viewport.appendChild(overlay);
  document.body.appendChild(viewport);
  overlay.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600, x: 0, y: 0, right: 800, bottom: 600 }) as DOMRect;
  const win = document.defaultView;
  if (win === null) throw new Error('jsdom window');
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  vi.spyOn(win, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  const cancelFrame = vi.fn((handle: number) => {
    frames.delete(handle);
  });
  vi.spyOn(win, 'cancelAnimationFrame').mockImplementation(cancelFrame);

  const scroll = { x: 0, y: 0 };
  const laidOut = new Set(['p1', 'p2']);
  const cameraListeners = new Set<() => void>();
  const emitCamera = (): void => {
    for (const listener of cameraListeners) listener();
  };
  const panBy = vi.fn((dx: number, dy: number) => {
    scroll.x += dx;
    scroll.y += dy;
    emitCamera();
  });
  const reveal = vi.fn<(rect: ClientRect, options?: RevealOptions) => void>();
  const scrollToPage = vi.fn((pageId: string) => {
    laidOut.add(pageId);
    scroll.y = PAGE_TOP[pageId] ?? 0;
  });
  const announced: string[] = [];
  const actions = createActionRegistry({ strict: true });
  const engine = {} as Engine;
  const livePage = (pageId: string) => {
    const item = ITEMS[pageId];
    if (item === undefined) return null;
    return {
      items: () => [
        { id: item.id, kind: 'text', frame: { x: 40, y: item.y, w: 300, h: 40, rot: 0 } },
      ],
      isDeleted: () => false,
      textFragment: () => block(block(text(item.text))),
    };
  };
  const ctx = {
    engine,
    notebookId: 'nb1',
    actions,
    camera: {
      reducedMotion: options.reducedMotion ?? true,
      panBy,
      reveal,
      toClient: (pageId: string, pt: Point) =>
        laidOut.has(pageId)
          ? { x: pt.x - scroll.x, y: pt.y + (PAGE_TOP[pageId] ?? 0) - scroll.y }
          : null,
      subscribe(listener: () => void) {
        cameraListeners.add(listener);
        return () => {
          cameraListeners.delete(listener);
        };
      },
    },
    pages: {
      currentId: () => 'p1',
      indexOf: (pageId: string) => ['p1', 'p2', 'p3'].indexOf(pageId),
      page: livePage,
      record: (pageId: string) => ({ id: pageId }),
      scrollToPage,
      subscribe: () => () => undefined,
    },
    hit: { stroke: () => null },
    overlay: { element: overlay },
    announce: (message: string) => announced.push(message),
  } as unknown as EngineExtensionContext;
  return {
    ctx,
    actions,
    engine,
    viewport,
    overlay,
    panBy,
    reveal,
    scrollToPage,
    announced,
    scroll,
    laidOut,
    cancelFrame,
    runFrames(now = 0) {
      const due = [...frames.entries()];
      frames.clear();
      for (const [, cb] of due) cb(now);
    },
  };
}

function searchClient(result: FindResult | null = RESULT) {
  return {
    find: vi.fn((_notebookId: string, query: string) =>
      Promise.resolve(query.trim() === '' ? { pages: [], partial: false } : result),
    ),
    subscribeIndex: () => () => undefined,
  };
}

function install(h: Harness, search = searchClient()): EngineExtension {
  return createFindExtension({
    search,
    docStore: {} as Pick<DocStore, 'open' | 'release'>,
    store: {} as LocalStore,
    model: {} as ModelContext,
  })(h.ctx);
}

/** A stand-in for the open find bar (`FindBar.tsx`'s root) spanning client y `top..bottom`. */
function findBarAt(top: number, bottom: number): HTMLElement {
  const bar = document.createElement('div');
  bar.dataset.findBar = 'true';
  bar.getBoundingClientRect = () =>
    ({
      left: 340,
      top,
      width: 440,
      height: bottom - top,
      x: 340,
      y: top,
      right: 780,
      bottom,
    }) as DOMRect;
  document.body.appendChild(bar);
  return bar;
}

describe('readoutText', () => {
  it('reads the 1-based position or no matches', () => {
    expect(readoutText(1, 3)).toBe(t('search.hitCount', { current: '2', total: '3' }));
    expect(readoutText(-1, 0)).toBe(t('search.noMatches'));
    expect(readoutText(0, 0)).toBe(t('search.noMatches'));
  });
});

describe('nearestPan', () => {
  it('leaves an item inside the range and brings one outside it in, the margin clear of the edge it crossed', () => {
    expect(nearestPan(100, 40, 0, 600, 48)).toBe(0);
    expect(nearestPan(-700, 40, 0, 600, 48)).toBe(-748);
    expect(nearestPan(580, 40, 0, 600, 48)).toBe(68);
    // The margin shrinks to a quarter of a short range.
    expect(nearestPan(-10, 20, 0, 100, 48)).toBe(-35);
    // An item longer than the range keeps its start in view.
    expect(nearestPan(50, 900, 0, 600, 48)).toBe(2);
  });
});

describe("the 'b10.find' extension", () => {
  let h: Harness;
  let extension: EngineExtension | null = null;

  beforeEach(() => {
    h = setup();
  });

  afterEach(() => {
    extension?.destroy();
    extension = null;
    h.viewport.remove();
    takePendingReveal('nb1');
  });

  it('registers the find actions and binds a controller until destroyed', () => {
    extension = install(h);
    expect(h.actions.get('find.inNotebook')?.enabled(KEYBOARD)).toBe(true);
    expect(h.actions.get('find.next')?.enabled(KEYBOARD)).toBe(false);
    expect(h.actions.get('find.prev')?.enabled(KEYBOARD)).toBe(false);
    expect(h.actions.get('find.next')?.shortcuts).toEqual([{ key: 'g', mod: true }]);
    expect(h.actions.get('find.prev')?.shortcuts).toEqual([{ key: 'g', mod: true, shift: true }]);
    // R8: B12's `find.open` is the only ⌘F binding; it runs `find.inNotebook` in the editor.
    expect(h.actions.get('find.inNotebook')?.shortcuts).toBeUndefined();
    expect(h.actions.get('find.prev')?.icon).toBe('chevron-up');
    expect(findControllerOf(h.engine)).not.toBeNull();
    expect(h.overlay.querySelector('[data-find-highlights]')).not.toBeNull();
    extension.destroy();
    extension = null;
    expect(h.actions.get('find.inNotebook')).toBeUndefined();
    expect(h.actions.get('find.next')).toBeUndefined();
    expect(findControllerOf(h.engine)).toBeNull();
    expect(h.overlay.querySelector('[data-find-highlights]')).toBeNull();
  });

  it('opens on the first hit at or after the current page and enables next and prev', async () => {
    extension = install(h);
    const changed = vi.fn();
    h.actions.subscribe(changed);
    await h.actions.invoke(
      'find.inNotebook',
      { screen: 'editor', source: 'menu' },
      { query: 'beta' },
    );
    await flushAsync();
    const controller = findControllerOf(h.engine);
    expect(controller?.getSnapshot()).toMatchObject({
      open: true,
      query: 'beta',
      total: 3,
      index: 0,
    });
    expect(h.announced).toEqual([readoutText(0, 3)]);
    // The first hit is already on screen: no camera move.
    expect(h.reveal).not.toHaveBeenCalled();
    expect(h.panBy).not.toHaveBeenCalled();
    expect(h.actions.get('find.next')?.enabled(KEYBOARD)).toBe(true);
    expect(changed).toHaveBeenCalled();
  });

  it('reveals an off-screen first hit minimally', async () => {
    h.scroll.y = 800;
    extension = install(h);
    findControllerOf(h.engine)?.open({ query: 'beta' });
    await flushAsync();
    // Page 1's hit (client y -700..-660) is above the viewport: `nearest` brings it 48 px inside, without centring.
    expect(h.panBy).toHaveBeenCalledTimes(1);
    expect(h.panBy).toHaveBeenCalledWith(0, -748);
    expect(h.reveal).not.toHaveBeenCalled();
  });

  it('brings a hit under the find bar out below it and centres steps in the area the bar leaves', async () => {
    const bar = findBarAt(82, 134);
    try {
      extension = install(h);
      findControllerOf(h.engine)?.open({ query: 'beta' });
      await flushAsync();
      // Hit a (client y 100..140) is inside the viewport but under the bar, whose bottom edge is at 134.
      expect(h.panBy).toHaveBeenCalledWith(0, -82);
      expect(await h.actions.invoke('find.next', KEYBOARD)).toBe(true);
      await flushAsync();
      // Hit b: client y 1282..1322, centre 1302; the area below the bar (134..600) centres at 367.
      expect(h.panBy).toHaveBeenLastCalledWith(0, 935);
    } finally {
      bar.remove();
    }
  });

  it('keeps a revealed hit above the on-screen keyboard (the visual viewport)', async () => {
    const win = document.defaultView;
    if (win === null) throw new Error('jsdom window');
    Object.defineProperty(win, 'visualViewport', {
      configurable: true,
      value: { offsetLeft: 0, offsetTop: 0, width: 800, height: 300 },
    });
    try {
      h.scroll.y = -300;
      extension = install(h);
      findControllerOf(h.engine)?.open({ query: 'beta' });
      await flushAsync();
      // Hit a (client y 400..440) is under a keyboard that leaves the top 300 px: it rises to 48 px above it.
      expect(h.panBy).toHaveBeenCalledWith(0, 188);
    } finally {
      Reflect.deleteProperty(win, 'visualViewport');
    }
  });

  it('steps with find.next and find.prev (⌘G and ⇧⌘G), centring each hit and reading the readout', async () => {
    extension = install(h);
    findControllerOf(h.engine)?.open({ query: 'beta' });
    await flushAsync();
    expect(await h.actions.invoke('find.next', KEYBOARD)).toBe(true);
    await flushAsync();
    // Hit b: client y 1200..1240, centre 1220; the viewport centre is 300.
    expect(h.panBy).toHaveBeenLastCalledWith(0, 920);
    expect(h.announced.at(-1)).toBe(readoutText(1, 3));
    expect(await h.actions.invoke('find.prev', KEYBOARD)).toBe(true);
    await flushAsync();
    // Hit a is now at client y -820..-780, centre -800.
    expect(h.panBy).toHaveBeenLastCalledWith(0, -1100);
    expect(findControllerOf(h.engine)?.getSnapshot().index).toBe(0);
    expect(h.announced.at(-1)).toBe(readoutText(0, 3));
  });

  it('leaves ⌘G to the keymap: no key listener of its own, and next and prev stay disabled without hits', async () => {
    extension = install(h);
    const chord = (): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: 'g',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event;
    };
    expect(chord().defaultPrevented).toBe(false);
    expect(await h.actions.invoke('find.next', KEYBOARD)).toBe(false);
    expect(await h.actions.invoke('find.prev', KEYBOARD)).toBe(false);
    findControllerOf(h.engine)?.open({ query: 'beta' });
    await flushAsync();
    expect(chord().defaultPrevented).toBe(false);
    await flushAsync();
    expect(findControllerOf(h.engine)?.getSnapshot().index).toBe(0);
    expect(h.panBy).not.toHaveBeenCalled();
  });

  it('brings a page without a layout in first, then centres its hit', async () => {
    extension = install(h);
    const controller = findControllerOf(h.engine);
    controller?.open({ query: 'beta' });
    await flushAsync();
    controller?.prev();
    // Hit c is on page 3, which is not laid out: one instant scroll to the page, then a retry next frame.
    expect(h.scrollToPage).toHaveBeenCalledWith('p3', { smooth: false });
    expect(h.panBy).not.toHaveBeenCalled();
    h.runFrames();
    // Page 3's top is at the viewport top: hit c spans client y 100..140.
    expect(h.panBy).toHaveBeenCalledWith(0, -180);
    expect(h.scrollToPage).toHaveBeenCalledTimes(1);
  });

  it('animates the jump with an ease-out when motion is allowed and stops on a touch', async () => {
    h.viewport.remove();
    h = setup({ reducedMotion: false });
    const win = document.defaultView;
    if (win === null) throw new Error('jsdom window');
    vi.spyOn(win.performance, 'now').mockReturnValue(1000);
    extension = install(h);
    const controller = findControllerOf(h.engine);
    controller?.open({ query: 'beta' });
    await flushAsync();
    controller?.next();
    expect(h.panBy).not.toHaveBeenCalled();
    h.runFrames(1000 + FIND_JUMP_MS / 2);
    expect(h.panBy).toHaveBeenCalledTimes(1);
    expect(h.panBy.mock.calls[0]?.[1]).toBeCloseTo(920 * (1 - 0.5 ** 3));
    h.runFrames(1000 + FIND_JUMP_MS);
    const total = h.panBy.mock.calls.reduce((sum, call) => sum + call[1], 0);
    expect(total).toBeCloseTo(920);
    // A touch on the canvas cancels a running jump.
    controller?.prev();
    h.panBy.mockClear();
    h.viewport.dispatchEvent(new Event('pointerdown'));
    h.runFrames(1000 + FIND_JUMP_MS);
    expect(h.panBy).not.toHaveBeenCalled();
    expect(h.cancelFrame).toHaveBeenCalled();
  });

  it('gives up a running jump when the Pencil stops the page (PEN-STOP)', async () => {
    h.viewport.remove();
    h = setup({ reducedMotion: false });
    const win = document.defaultView;
    if (win === null) throw new Error('jsdom window');
    vi.spyOn(win.performance, 'now').mockReturnValue(1000);
    const camera = h.ctx.camera as { holdCount?: number };
    camera.holdCount = 0;
    extension = install(h);
    const controller = findControllerOf(h.engine);
    controller?.open({ query: 'beta' });
    await flushAsync();
    controller?.next();
    h.runFrames(1000 + FIND_JUMP_MS / 2);
    expect(h.panBy).toHaveBeenCalledTimes(1);
    camera.holdCount = 1;
    h.runFrames(1000 + FIND_JUMP_MS);
    h.runFrames(1000 + FIND_JUMP_MS);
    expect(h.panBy).toHaveBeenCalledTimes(1);
  });

  it("takes a Library result's pending reveal once and opens on that page's first hit", async () => {
    setPendingReveal({ notebookId: 'nb1', pageId: 'p2', query: 'beta' });
    extension = install(h);
    await flushAsync();
    expect(findControllerOf(h.engine)?.getSnapshot()).toMatchObject({
      open: true,
      query: 'beta',
      index: 1,
    });
    expect(h.panBy).toHaveBeenCalledWith(0, 920);
    expect(takePendingReveal('nb1')).toBeNull();
  });

  it('ignores a pending reveal for another notebook', async () => {
    setPendingReveal({ notebookId: 'other', pageId: 'p2', query: 'beta' });
    extension = install(h);
    await flushAsync();
    expect(findControllerOf(h.engine)?.getSnapshot().open).toBe(false);
    expect(takePendingReveal('other')).not.toBeNull();
  });

  it('shows highlight boxes for the visible hits and marks the current one', async () => {
    extension = install(h);
    findControllerOf(h.engine)?.open({ query: 'beta' });
    await flushAsync();
    h.runFrames();
    const shown = [...h.overlay.querySelectorAll<HTMLElement>('[data-find-hit]')].filter(
      (el) => !el.hidden,
    );
    // Only hit a is inside the 800 × 600 overlay; jsdom has no range rects, so the box is the item frame.
    expect(shown).toHaveLength(1);
    expect(shown[0]?.dataset.current).toBe('true');
    expect([shown[0]?.style.left, shown[0]?.style.top]).toEqual(['40px', '100px']);
  });
});
