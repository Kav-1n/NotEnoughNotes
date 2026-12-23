// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ItemFrame } from '@/model';
import { createHandles, frameForTarget } from './handles';

function setup(opts: { readOnly?: boolean } = {}) {
  const host = document.createElement('div');
  const root = document.createElement('div');
  host.append(root);
  document.body.append(host);
  let frame: ItemFrame = { x: 100, y: 100, w: 200, h: 40, rot: 0 };
  const updates: unknown[] = [];
  const page = {
    item: () => ({ frame }),
    isDeleted: () => false,
    updateItem: (_id: string, patch: { frame: ItemFrame }) => {
      frame = patch.frame;
      updates.push(patch);
    },
  };
  const announce = vi.fn();
  const escape = vi.fn();
  const handles = createHandles({
    host,
    root,
    pageId: 'p',
    itemId: 'i',
    page: page as never,
    ctx: {
      camera: { zoom: () => 1 } as never,
      pages: {
        edit: (_p: string, _l: string, fn: (p: typeof page) => void) => {
          fn(page);
          return { value: undefined };
        },
        pageAt: (pt: { x: number; y: number }) => ({ pageId: 'p', at: pt }),
      } as never,
      announce,
    },
    readOnly: () => opts.readOnly ?? false,
    escape,
  });
  const button = (kind: string): HTMLButtonElement => {
    const b = host.querySelector<HTMLButtonElement>(`[data-handle="${kind}"]`);
    if (!b) throw new Error('missing handle');
    return b;
  };
  const key = (kind: string, k: string): void => {
    button(kind).dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
    );
  };
  return { host, handles, button, key, announce, escape, updates, frame: () => frame };
}

describe('handles keyboard', () => {
  it('arrows nudge the move grip and resize the pills', () => {
    const s = setup();
    s.key('move', 'ArrowRight');
    expect(s.frame().x).toBe(108);
    s.key('move', 'ArrowUp');
    expect(s.frame().y).toBe(92);
    s.key('end', 'ArrowRight');
    expect(s.frame().w).toBe(208);
    s.key('start', 'ArrowLeft');
    expect(s.frame().w).toBe(216);
    expect(s.updates.length).toBe(4);
  });

  it('Enter arms, Escape disarms first and then escapes', () => {
    const s = setup();
    s.key('move', 'Enter');
    expect(s.handles.armed()).toBe('move');
    expect(s.announce).toHaveBeenCalled();
    s.key('move', 'Escape');
    expect(s.handles.armed()).toBeNull();
    expect(s.escape).not.toHaveBeenCalled();
    s.key('move', 'Escape');
    expect(s.escape).toHaveBeenCalledOnce();
    s.key('end', ' ');
    expect(s.handles.disarm()).toBe(true);
    expect(s.handles.disarm()).toBe(false);
  });

  it('writes nothing when read-only, except Escape still works', () => {
    const s = setup({ readOnly: true });
    s.key('move', 'ArrowRight');
    s.key('move', 'Enter');
    expect(s.updates).toHaveLength(0);
    expect(s.handles.armed()).toBeNull();
    s.key('move', 'Escape');
    expect(s.escape).toHaveBeenCalled();
  });
});

describe('handles pointer', () => {
  function ptr(type: string, init: Record<string, unknown>): Event {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(ev, { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, ...init });
    return ev;
  }
  function capturing(b: HTMLButtonElement): void {
    Object.assign(b, {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      hasPointerCapture: () => true,
    });
  }

  it('a drag commits one move; a tap arms and the next tap places the box', () => {
    const s = setup();
    const b = s.button('move');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 2, clientY: 0 }));
    expect(s.updates).toHaveLength(0);
    b.dispatchEvent(ptr('pointermove', { clientX: 30, clientY: 10 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 30, clientY: 10 }));
    expect(s.updates).toHaveLength(1);
    expect(s.frame().x).toBe(130);
    expect(s.frame().y).toBe(110);

    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 0, clientY: 0 }));
    expect(s.handles.armed()).toBe('move');
    const tap = ptr('pointerdown', { clientX: 400, clientY: 300 }) as PointerEvent;
    expect(s.handles.consumeTap(tap)).toBe(true);
    expect(s.handles.armed()).toBeNull();
    expect(s.frame().y).toBe(300);
    expect(s.handles.consumeTap(tap)).toBe(false);
  });

  it('resizes from the right pill, keeps autoWidth off, and cancel restores', () => {
    const s = setup();
    const b = s.button('end');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 50, clientY: 0 }));
    b.dispatchEvent(ptr('pointerup', { clientX: 50, clientY: 0 }));
    expect(s.frame().w).toBe(250);
    expect(s.updates[0]).toMatchObject({ autoWidth: false });
    b.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    b.dispatchEvent(ptr('pointermove', { clientX: 50, clientY: 0 }));
    b.dispatchEvent(ptr('pointercancel', {}));
    expect(s.updates).toHaveLength(1);
  });

  // T14gh review minor 1: a tap while a width pill is armed moves that edge to the tap (`frameForTarget`).
  for (const [kind, tap, after] of [
    // The right edge (x 300) moves to the tap's x (400); the left edge stays at 100. The tap's y does not count.
    ['end', { clientX: 400, clientY: 300 }, { x: 100, y: 100, w: 300, h: 40, rot: 0 }],
    // The left edge (x 100) moves to the tap's x (40); the right edge stays at 300.
    ['start', { clientX: 40, clientY: 0 }, { x: 40, y: 100, w: 260, h: 40, rot: 0 }],
  ] as const) {
    it(`a tap with the ${kind} width pill armed moves that edge to the tap; the opposite edge stays (T14gh)`, () => {
      const s = setup();
      s.key(kind, 'Enter');
      expect(s.handles.armed()).toBe(kind);
      expect(s.handles.consumeTap(ptr('pointerup', tap) as PointerEvent)).toBe(true);
      expect(s.handles.armed()).toBeNull();
      expect(s.frame()).toEqual(after);
      expect(s.updates).toEqual([{ frame: after, autoWidth: false }]);
    });
  }

  it('a width pill tap on a rotated box counts only the distance along the box axis (T14gh)', () => {
    // A quarter turn: the box axis points down the page, the start edge's middle at (200, 20) and the end's at (200, 220).
    const f: ItemFrame = { x: 100, y: 100, w: 200, h: 40, rot: Math.PI / 2 };
    const expectFrame = (got: ItemFrame, want: ItemFrame): void => {
      for (const k of ['x', 'y', 'w', 'h', 'rot'] as const) {
        expect(got[k]).toBeCloseTo(want[k], 9);
      }
    };
    // 80 pt past the end edge along the axis (and 30 pt off it): the end edge moves to (200, 300), the start stays.
    expectFrame(frameForTarget(f, 'end', { x: 230, y: 300 }), { ...f, x: 60, y: 140, w: 280 });
    // 20 pt past the start edge along the axis: the start edge moves to (200, 0), the end stays.
    expectFrame(frameForTarget(f, 'start', { x: 170, y: 0 }), { ...f, x: 90, y: 90, w: 220 });
  });

  it('ignores secondary touches and non-primary buttons; destroy removes the UI', () => {
    const s = setup();
    const b = s.button('move');
    capturing(b);
    b.dispatchEvent(ptr('pointerdown', { pointerType: 'touch', isPrimary: false }));
    b.dispatchEvent(ptr('pointerdown', { button: 2 }));
    b.dispatchEvent(ptr('pointerup', {}));
    expect(s.handles.armed()).toBeNull();
    s.handles.destroy();
    expect(s.host.querySelector('[data-handle]')).toBeNull();
  });

  it('delegates move and rot===0 width pill snapping to beginExternalSnap and skips rotated pills and Arrow nudges (C4)', () => {
    const host = document.createElement('div');
    const root = document.createElement('div');
    host.append(root);
    document.body.append(host);
    let frame: ItemFrame = { x: 100, y: 100, w: 200, h: 40, rot: 0 };
    const snap = vi.fn((f: ItemFrame, kind: string) =>
      kind === 'move' ? { ...f, x: 200, y: 380 } : { ...f, w: 376 },
    );
    const end = vi.fn();
    const beginExternalSnap = vi.fn(() => ({ snap, end }));
    const page = {
      item: () => ({ frame }),
      items: () => [],
      isDeleted: () => false,
      updateItem: (_id: string, patch: { frame: ItemFrame }) => {
        frame = patch.frame;
      },
    };
    const handles = createHandles({
      host,
      root,
      pageId: 'p',
      itemId: 'i',
      page: page as never,
      ctx: {
        camera: { zoom: () => 1 } as never,
        pages: {
          edit: (_p: string, _l: string, fn: (p: typeof page) => void) => {
            fn(page);
            return { value: undefined };
          },
          pageAt: (pt: { x: number; y: number }) => ({ pageId: 'p', at: pt }),
        } as never,
        announce: vi.fn(),
        device: { smartGuides: true } as never,
        selection: { beginExternalSnap } as never,
      },
      readOnly: () => false,
      escape: vi.fn(),
    });
    const btn = (kind: string): HTMLButtonElement => {
      const el = host.querySelector<HTMLButtonElement>(`[data-handle="${kind}"]`);
      if (!el) throw new Error(`missing handle ${kind}`);
      return el;
    };

    // Move grip past slop starts snap session and commits snapped frame
    const moveBtn = btn('move');
    capturing(moveBtn);
    moveBtn.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    expect(beginExternalSnap).not.toHaveBeenCalled();
    moveBtn.dispatchEvent(
      ptr('pointermove', { clientX: 98, clientY: 282, shiftKey: false, altKey: false }),
    );
    expect(beginExternalSnap).toHaveBeenCalledWith('p', { x: 100, y: 100, w: 200, h: 40 }, ['i']);
    expect(snap).toHaveBeenCalledWith(
      { x: 198, y: 382, w: 200, h: 40, rot: 0 },
      'move',
      expect.objectContaining({ shiftKey: false, altKey: false }),
    );
    moveBtn.dispatchEvent(ptr('pointerup', { clientX: 98, clientY: 282 }));
    expect(frame.x).toBe(200);
    expect(frame.y).toBe(380);
    expect(end).toHaveBeenCalledTimes(1);

    // End width pill at rot===0 starts snap session
    const endBtn = btn('end');
    capturing(endBtn);
    beginExternalSnap.mockClear();
    endBtn.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    endBtn.dispatchEvent(ptr('pointermove', { clientX: 174, clientY: 0 }));
    expect(beginExternalSnap).toHaveBeenCalledTimes(1);
    endBtn.dispatchEvent(ptr('pointerup', { clientX: 174, clientY: 0 }));
    expect(frame.w).toBe(376);

    // Arrow move never snaps
    frame = { x: 202, y: 380, w: 200, h: 40, rot: 0 };
    beginExternalSnap.mockClear();
    moveBtn.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    );
    expect(frame.x).toBe(194);
    expect(beginExternalSnap).not.toHaveBeenCalled();

    // Rotated width pill (rot !== 0) never starts a snap session
    frame = { x: 200, y: 380, w: 200, h: 40, rot: 0.2 };
    beginExternalSnap.mockClear();
    endBtn.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    endBtn.dispatchEvent(ptr('pointermove', { clientX: 174, clientY: 0 }));
    expect(beginExternalSnap).not.toHaveBeenCalled();
    endBtn.dispatchEvent(ptr('pointerup', { clientX: 174, clientY: 0 }));

    handles.destroy();
  });

  it('commits raw unsnapped frame and skips candidate search when smartGuides is false (finding 4)', () => {
    const host = document.createElement('div');
    const root = document.createElement('div');
    host.append(root);
    document.body.append(host);
    let frame: ItemFrame = { x: 100, y: 100, w: 200, h: 40, rot: 0 };
    const beginExternalSnap = vi.fn();
    const setExternalGuides = vi.fn();
    const strokesInRect = vi.fn(() => []);
    const pageItems = vi.fn(() => []);
    const page = {
      item: () => ({ frame }),
      items: pageItems,
      isDeleted: () => false,
      updateItem: (_id: string, patch: { frame: ItemFrame }) => {
        frame = patch.frame;
      },
    };
    const handles = createHandles({
      host,
      root,
      pageId: 'p',
      itemId: 'i',
      page: page as never,
      ctx: {
        camera: { zoom: () => 1 } as never,
        pages: {
          edit: (_p: string, _l: string, fn: (p: typeof page) => void) => {
            fn(page);
            return { value: undefined };
          },
          pageAt: (pt: { x: number; y: number }) => ({ pageId: 'p', at: pt }),
        } as never,
        announce: vi.fn(),
        hit: { strokesInRect } as never,
        device: { smartGuides: false } as never,
        selection: { beginExternalSnap, setExternalGuides } as never,
      },
      readOnly: () => false,
      escape: vi.fn(),
    });
    const moveBtn = host.querySelector<HTMLButtonElement>('[data-handle="move"]');
    if (!moveBtn) throw new Error('missing move handle');
    capturing(moveBtn);
    moveBtn.dispatchEvent(ptr('pointerdown', { clientX: 0, clientY: 0 }));
    moveBtn.dispatchEvent(
      ptr('pointermove', { clientX: 98, clientY: 282, shiftKey: false, altKey: false }),
    );
    moveBtn.dispatchEvent(ptr('pointerup', { clientX: 98, clientY: 282 }));
    expect(frame.x).toBe(198);
    expect(frame.y).toBe(382);
    expect(beginExternalSnap).not.toHaveBeenCalled();
    expect(setExternalGuides).not.toHaveBeenCalled();
    expect(strokesInRect).not.toHaveBeenCalled();
    expect(pageItems).not.toHaveBeenCalled();
    handles.destroy();
  });
});
