import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { createFakeClock, type FakeClock } from '@/test/data/fakeClock';
import { type InputConfigName, resolveInputConfig } from '../input/config';
import type { GestureConfig, PalmContactEvent, PalmHooks } from '../input/gesture';
import type { CameraState } from '../types';
import { createPalmShield, type PalmReason } from './shield';

const PAGE_A: CameraState = { pageId: 'p1', topPt: 100, xPt: 0, zoom: 1, fitWidth: true };
const PAGE_B: CameraState = { pageId: 'p1', topPt: 400, xPt: 60, zoom: 2, fitWidth: false };

interface RigOptions {
  readonly overrides?: Partial<Record<InputConfigName, number>>;
  /** A config the device can never resolve (for example `penArrivalRollbackEaseMs: 0`). */
  readonly raw?: Partial<GestureConfig>;
  readonly standalone?: boolean;
  readonly width?: number;
  readonly reducedMotion?: boolean;
  /** `false`: no hooks connected; `'single'`: hooks without `releaseAll`. */
  readonly hooks?: boolean | 'single';
  /** `PalmShieldDeps.tapOwned`; left out when unset. */
  readonly tapOwned?: () => boolean;
  /** `PalmShieldDeps.oneFingerMode`; left out when unset. */
  readonly oneFingerMode?: () => 'scroll' | 'draw' | 'nothing';
  /** `PalmHooks.isClaimed`; returns `false` when unset. */
  readonly isClaimed?: (id: number) => boolean;
}

function rig(options: RigOptions = {}) {
  const clock: FakeClock = createFakeClock(1_700_000_000_000, 1000);
  const config: GestureConfig = { ...resolveInputConfig(options.overrides), ...options.raw };
  let camera: CameraState = PAGE_A;
  const restored: CameraState[] = [];
  const palms: [PalmReason, number][] = [];
  const shield = createPalmShield({
    config: () => config,
    standalone: () => options.standalone ?? true,
    viewportWidth: () => options.width ?? 1000,
    now: () => clock.monotonic(),
    clock,
    camera: {
      state: () => camera,
      restore: (state) => {
        camera = state;
        restored.push(state);
      },
      reducedMotion: options.reducedMotion ?? false,
    },
    onPalm: (reason, id) => {
      palms.push([reason, id]);
    },
    ...(options.tapOwned === undefined ? {} : { tapOwned: options.tapOwned }),
    ...(options.oneFingerMode === undefined ? {} : { oneFingerMode: options.oneFingerMode }),
  });
  const hooks = {
    release: vi.fn<PalmHooks['release']>(),
    reject: vi.fn<PalmHooks['reject']>(),
    reclassifyAsPalm: vi.fn<PalmHooks['reclassifyAsPalm']>(),
    rollbackCamera: vi.fn<PalmHooks['rollbackCamera']>(),
    releaseAll: vi.fn<NonNullable<PalmHooks['releaseAll']>>(),
    discard: vi.fn<NonNullable<PalmHooks['discard']>>(),
    isClaimed: vi.fn<NonNullable<PalmHooks['isClaimed']>>((id) => options.isClaimed?.(id) ?? false),
  };
  let disconnect = (): void => undefined;
  if (options.hooks !== false) {
    const { releaseAll, ...single } = hooks;
    disconnect = shield.connect(options.hooks === 'single' ? single : { ...single, releaseAll });
  }

  function ev(
    pointerType: PalmContactEvent['pointerType'],
    kind: PalmContactEvent['kind'],
    pointerId: number,
    init: {
      x?: number;
      y?: number;
      t?: number;
      size?: number;
      width?: number;
      height?: number;
    } = {},
  ): PalmContactEvent {
    const size = init.size ?? 10;
    return {
      kind,
      pointerId,
      pointerType,
      client: { x: init.x ?? 500, y: init.y ?? 300 },
      t: init.t ?? clock.monotonic(),
      width: init.width ?? size,
      height: init.height ?? size,
      pressure: pointerType === 'pen' ? 0.5 : 0,
    };
  }

  return {
    shield,
    clock,
    hooks,
    palms,
    restored,
    disconnect: () => {
      disconnect();
    },
    camera: () => camera,
    moveCamera: (to: CameraState) => {
      camera = to;
    },
    touch: (kind: PalmContactEvent['kind'], id: number, init?: Parameters<typeof ev>[3]) =>
      shield.see(ev('touch', kind, id, init)),
    pen: (kind: PalmContactEvent['kind'], init?: Parameters<typeof ev>[3], id = 99) =>
      shield.see(ev('pen', kind, id, init)),
    mouse: (kind: PalmContactEvent['kind'], init?: Parameters<typeof ev>[3]) =>
      shield.see(ev('mouse', kind, 7, init)),
  };
}

/** A touch let through the grazing buffer (`grazingMs` 50 by default). */
function liveTouch(r: ReturnType<typeof rig>, id: number, init?: { x?: number; size?: number }) {
  expect(r.touch('down', id, init)).toBe('hold');
  r.clock.advance(50);
  expect(r.hooks.releaseAll).toHaveBeenLastCalledWith([id]);
}

/** Opens the pen window (pen lift 400 ms earlier: past lockout, inside `penWindowMs`). */
function openPenWindow(r: ReturnType<typeof rig>) {
  r.pen('down');
  r.pen('up');
  r.clock.advance(400);
}

describe('[GEST-1] palm shield: rule 1, contact size', () => {
  it.each([
    [88, 'hold'],
    [88.01, 'reject'],
  ] as const)('a %s pt touch-down is %s (palm above contactSizePt)', (size, verdict) => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size })).toBe(verdict);
    expect(r.palms).toEqual(verdict === 'reject' ? [['size', 1]] : []);
  });

  it('reads the larger of width and height', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { width: 8, height: 88.01 })).toBe('reject');
    expect(r.touch('down', 2, { width: 88.01, height: 8 })).toBe('reject');
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
  });

  it('follows the device threshold within its range', () => {
    const r = rig({ overrides: { contactSizePt: 64 } });
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 64 })).toBe('hold');
    expect(r.touch('down', 2, { size: 64.01 })).toBe('reject');
  });

  it('rejects a held touch that grows past the threshold and drops it from the group', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1)).toBe('hold');
    expect(r.touch('down', 2)).toBe('hold');
    expect(r.touch('move', 1, { size: 100 })).toBe('pass');
    expect(r.touch('move', 1, { size: 100.01 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    r.clock.advance(50);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([2]);
    expect(r.palms).toEqual([['size', 1]]);
  });

  it('reclassifies a live touch that grows, rolls its camera claim back and keeps rejecting it', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1);
    r.shield.noteCameraClaim([1], 1000);
    r.moveCamera(PAGE_B);
    expect(r.touch('move', 1, { size: 101 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.touch('move', 1, { size: 10 })).toBe('reject');
    expect(r.palms).toEqual([['size', 1]]);
    // The rollback eases (rule 4) towards the camera at the claim's start.
    r.clock.advance(200);
    expect(r.camera()).toEqual(PAGE_A);
    // The palm lifts: a new touch with the same id starts clean.
    r.touch('up', 1);
    expect(r.touch('down', 1)).toBe('hold');
  });

  it('passes moves of touches it never saw go down', () => {
    const r = rig();
    expect(r.touch('move', 5, { size: 120 })).toBe('pass');
    expect(r.palms).toEqual([]);
  });
});

describe('[GEST-1] palm shield: rule 1 at real iPad contact sizes (HF1)', () => {
  // WebKit on iOS reports `PointerEvent.width/height` as 2 × `UITouch.majorRadius` (PointerEventIOS.cpp), which UIKit
  // reports in steps of about 5.21 pt: fingertips arrive about 41.7 to 62.5 pt wide, palms from about 83.4.
  it.each([
    [41.7, 'hold'],
    [52.1, 'hold'],
    [62.5, 'hold'],
    [73.0, 'hold'],
    [83.4, 'hold'],
    [93.8, 'reject'],
    [104.2, 'reject'],
  ] as const)('a %s pt touch-down is %s', (size, verdict) => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size })).toBe(verdict);
    expect(r.palms).toEqual(verdict === 'reject' ? [['size', 1]] : []);
  });

  it('keeps a live finger that grows from 41.7 to 62.5 pt mid-drag, and its camera claim', () => {
    const r = rig();
    liveTouch(r, 1, { size: 41.7 });
    const since = r.clock.monotonic();
    r.shield.noteCameraClaim([1], since);
    r.moveCamera(PAGE_B);
    for (const size of [41.7, 46.9, 52.1, 57.3, 62.5]) {
      r.clock.advance(8);
      expect(r.touch('move', 1, { size })).toBe('pass');
    }
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
    expect(r.restored).toEqual([]);
    expect(r.palms).toEqual([]);
    expect(r.camera()).toEqual(PAGE_B);
    // The claim is still the finger's: a pen landing inside penArrivalMs rolls the pan back to its start (rule 4).
    r.pen('down');
    expect(r.hooks.rollbackCamera).toHaveBeenCalledWith(since);
  });

  it('reclassifies a live finger that grows to 104.2 pt mid-drag and rolls its camera claim back', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 41.7 });
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    expect(r.touch('move', 1, { size: 62.5 })).toBe('pass');
    expect(r.touch('move', 1, { size: 104.2 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([['size', 1]]);
    r.clock.advance(200);
    expect(r.camera()).toEqual(PAGE_A);
  });
});

describe('[GEST-1] palm shield: rule 1 mid-gesture flattening & grown-palm window (HF4b)', () => {
  it.each([
    [41.7, 'hold'],
    [52.1, 'hold'],
    [62.5, 'hold'],
    [72.9, 'hold'],
    [83.4, 'hold'],
    [93.8, 'reject'],
    [104.2, 'reject'],
  ] as const)('a %s pt touch-down is %s', (size, verdict) => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size })).toBe(verdict);
    expect(r.palms).toEqual(verdict === 'reject' ? [['size', 1]] : []);
  });

  it('keeps a live finger that steps up 41.7 → 83.4 pt and 72.9 → 93.8 pt mid-gesture without rollback', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 41.7 });
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    for (const size of [52.1, 62.5, 72.9, 83.4, 93.8]) {
      r.clock.advance(16);
      expect(r.touch('move', 1, { size })).toBe('pass');
    }
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
    expect(r.camera()).toEqual(PAGE_B);
  });

  it('keeps a held finger that flattens from 62.5 to 83.4 pt inside the grazing buffer', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 62.5 })).toBe('hold');
    r.clock.advance(16);
    expect(r.touch('move', 1, { size: 72.9 })).toBe('pass');
    r.clock.advance(16);
    expect(r.touch('move', 1, { size: 83.4 })).toBe('pass');
    r.clock.advance(18);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
    expect(r.palms).toEqual([]);
  });

  it('rejects a palm that lands at 52.1 pt and grows to 104.2 pt within 100 ms and rolls camera back', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 52.1 });
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    // 95 ms after down (inside the 150 ms growth window): palm settles to 104.2 pt.
    r.clock.advance(45);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([['size', 1]]);
    r.clock.advance(200);
    expect(r.camera()).toEqual(PAGE_A);
  });

  it('stops size-reclassifying a live finger after the 150 ms growth window', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 52.1 });
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    // 160 ms after down (past the 150 ms growth window): finger stays live even if thumb flattens.
    r.clock.advance(110);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('pass');
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
    expect(r.camera()).toEqual(PAGE_B);
  });

  it('still rejects a resting palm while the Pencil writes (rules 2 and 4 unchanged)', () => {
    const r = rig();
    liveTouch(r, 1, { size: 52.1 });
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    r.clock.advance(200);
    // Pen arrives at 250 ms (< penArrivalMs 750): touch becomes palm and camera rolls back.
    r.pen('down');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.hooks.rollbackCamera).toHaveBeenCalled();
    // Another palm landing while the pen is down is rejected by lockout.
    expect(r.touch('down', 2, { size: 52.1 })).toBe('reject');
    expect(r.palms).toEqual([
      ['pen', 1],
      ['lockout', 2],
    ]);
  });

  it('rejects and rolls back reviewer probe a1 (slow palm reaching 114.6 pt at 200 ms)', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 62.5 });
    const since = r.clock.monotonic() - 50;
    r.shield.noteCameraClaim([1], since);
    r.moveCamera(PAGE_B);
    expect(r.touch('move', 1, { size: 72.9 })).toBe('pass');
    r.clock.advance(25); // 75 ms
    expect(r.touch('move', 1, { size: 83.4 })).toBe('pass');
    r.clock.advance(25); // 100 ms
    expect(r.touch('move', 1, { size: 93.8 })).toBe('pass');
    r.clock.advance(50); // 150 ms
    expect(r.touch('move', 1, { size: 93.8 })).toBe('pass');
    r.clock.advance(25); // 175 ms (> 150 ms window; 104.2 <= 109 late cap)
    expect(r.touch('move', 1, { size: 104.2 })).toBe('pass');
    r.clock.advance(25); // 200 ms (114.6 > 109 late cap; 200 < 750 penArrivalMs -> roll back)
    expect(r.touch('move', 1, { size: 114.6 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([['size', 1]]);
    r.clock.advance(200);
    expect(r.camera()).toEqual(PAGE_A);
  });

  it('keeps an 83.4 pt finger that reaches 104.2 pt at 400 ms as a finger', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 83.4 });
    r.shield.noteCameraClaim([1], r.clock.monotonic() - 50);
    r.moveCamera(PAGE_B);
    r.clock.advance(350); // 400 ms
    expect(r.touch('move', 1, { size: 104.2 })).toBe('pass');
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
    expect(r.camera()).toEqual(PAGE_B);
  });

  it('ends a scroll without a camera jump when a palm passes 109 pt after > 750 ms', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 62.5 });
    r.shield.noteCameraClaim([1], r.clock.monotonic() - 50);
    r.moveCamera(PAGE_B);
    r.clock.advance(750); // 800 ms (> penArrivalMs 750)
    expect(r.touch('move', 1, { size: 114.6 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
    expect(r.palms).toEqual([['size', 1]]);
    r.clock.advance(200);
    expect(r.camera()).toEqual(PAGE_B);
  });
});

describe('[GEST-1] palm shield: rule 2, pen lockout', () => {
  it('rejects touches while the pen is down', () => {
    const r = rig();
    r.pen('down');
    r.clock.advance(1000);
    r.pen('move');
    r.clock.advance(1000);
    expect(r.touch('down', 1)).toBe('reject');
    expect(r.palms).toEqual([['lockout', 1]]);
    expect(r.shield.penBusy(r.clock.monotonic())).toBe(true);
  });

  it.each([
    ['up', 299, 'reject'],
    ['up', 300, 'hold'],
    ['hover', 299, 'reject'],
    ['hover', 300, 'hold'],
    ['cancel', 299, 'reject'],
    ['cancel', 300, 'hold'],
  ] as const)('a touch %s + %d ms after a pen %s is %s', (kind, after, verdict) => {
    const r = rig();
    if (kind !== 'hover') r.pen('down');
    r.pen(kind);
    const t = r.clock.monotonic() + after;
    expect(r.touch('down', 1, { t })).toBe(verdict);
    expect(r.shield.penBusy(t)).toBe(verdict === 'reject');
  });

  it('forgets a pen whose pointerup never came after 2 s without events', () => {
    const r = rig();
    r.pen('down');
    const t0 = r.clock.monotonic();
    expect(r.touch('down', 1, { t: t0 + 1999 })).toBe('reject');
    expect(r.touch('down', 2, { t: t0 + 2000 })).toBe('hold');
    expect(r.shield.penBusy(t0 + 2000)).toBe(false);
  });

  it('reports the last pen point and time', () => {
    const r = rig();
    expect(r.shield.lastPen()).toBeNull();
    expect(r.shield.lastPenAt()).toBe(Number.NEGATIVE_INFINITY);
    expect(r.shield.penBusy(0)).toBe(false);
    r.pen('hover', { x: 12, y: 34, t: 1500 });
    expect(r.shield.lastPen()).toEqual({ point: { x: 12, y: 34 }, t: 1500 });
    // An older event never moves the time back.
    r.pen('move', { x: 1, y: 2, t: 1400 });
    expect(r.shield.lastPenAt()).toBe(1500);
  });

  it('ignores mouse events', () => {
    const r = rig();
    expect(r.mouse('down', { size: 120 })).toBe('pass');
    expect(r.touch('down', 1)).toBe('hold');
    expect(r.palms).toEqual([]);
  });
});

describe('[GEST-1] palm shield: rule 3, grazing buffer', () => {
  it('holds a new touch for grazingMs, then lets it through', () => {
    const r = rig();
    expect(r.touch('down', 1)).toBe('hold');
    r.clock.advance(49);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    r.clock.advance(1);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
    expect(r.touch('move', 1)).toBe('pass');
  });

  it('holds a group until its newest member survived grazingMs, then releases them together', () => {
    const r = rig();
    r.touch('down', 1);
    r.clock.advance(20);
    expect(r.touch('down', 2)).toBe('hold');
    // Touch 1's window ends at 50 ms, Touch 2's at 70 ms: the group waits for both (B12-fix ruling 1).
    r.clock.advance(30);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    r.clock.advance(19);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    r.clock.advance(1);
    expect(r.hooks.releaseAll).toHaveBeenCalledTimes(1);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1, 2]);
    // The next touch starts a new group.
    expect(r.touch('down', 3)).toBe('hold');
    r.clock.advance(50);
    expect(r.hooks.releaseAll).toHaveBeenLastCalledWith([3]);
  });

  it('times the hold from the event time, not from when the shield sees it', () => {
    const r = rig();
    r.touch('down', 1, { t: r.clock.monotonic() - 30 });
    r.clock.advance(19);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    r.clock.advance(1);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
  });

  it('releases a tap that lifted inside the buffer, then forgets it', () => {
    const r = rig();
    r.touch('down', 1);
    r.touch('up', 1);
    r.clock.advance(50);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
    expect(r.touch('move', 1, { size: 120 })).toBe('pass');
  });

  it('falls back to one release per touch without releaseAll', () => {
    const r = rig({ hooks: 'single' });
    r.touch('down', 1);
    r.touch('down', 2);
    r.clock.advance(50);
    expect(r.hooks.release.mock.calls).toEqual([[1], [2]]);
  });

  it('passes touches at once when grazingMs is 0', () => {
    const r = rig({ overrides: { grazingMs: 0 } });
    expect(r.touch('down', 1)).toBe('pass');
    expect(r.clock.pendingTimers()).toBe(0);
  });

  it('re-checks a touch id that goes down again', () => {
    const r = rig();
    r.touch('down', 1);
    expect(r.touch('down', 1)).toBe('hold');
    r.clock.advance(50);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
  });
});

describe('[GEST-1] palm shield: rule 3, every touch survives its own window (B12-fix ruling 1)', () => {
  it.each(['down', 'hover'] as const)(
    'P5a: a touch that lands after a palm emptied the group is held for its own window (pen %s at 55 ms)',
    (arrival) => {
      const r = rig({ overrides: { contactSizePt: 80 } });
      expect(r.touch('down', 1, { size: 30 })).toBe('hold');
      r.clock.advance(5);
      expect(r.touch('move', 1, { size: 125 })).toBe('reject');
      r.clock.advance(5);
      r.touch('up', 1);
      r.clock.advance(38);
      // 48 ms: Touch 2 lands; its own window runs to 98 ms.
      expect(r.touch('down', 2, { size: 30 })).toBe('hold');
      r.clock.advance(2);
      expect(r.hooks.releaseAll).not.toHaveBeenCalled();
      r.clock.advance(5);
      // 55 ms: the Pencil arrives 7 ms after Touch 2 landed.
      r.pen(arrival);
      expect(r.hooks.reject).toHaveBeenCalledWith(2);
      expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
      expect(r.palms).toEqual([
        ['size', 1],
        ['pen', 2],
      ]);
      r.clock.advance(100);
      expect(r.hooks.releaseAll).not.toHaveBeenCalled();
      expect(r.hooks.release).not.toHaveBeenCalled();
    },
  );

  it('cancels the group timer when its last member becomes a palm', () => {
    const r = rig();
    r.touch('down', 1);
    expect(r.clock.pendingTimers()).toBe(1);
    expect(r.touch('move', 1, { size: 125 })).toBe('reject');
    expect(r.clock.pendingTimers()).toBe(0);
    r.touch('up', 1);
    expect(r.touch('down', 2)).toBe('hold');
    r.pen('hover');
    expect(r.clock.pendingTimers()).toBe(0);
    r.clock.advance(100);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
  });

  it('starts a new group for a touch that lands after every member lifted', () => {
    const r = rig();
    r.touch('down', 1);
    r.clock.advance(10);
    r.touch('up', 1);
    r.clock.advance(20);
    expect(r.touch('down', 2)).toBe('hold');
    r.clock.advance(20);
    // 50 ms: the lifted tap's window is over; Touch 2's runs to 80 ms.
    expect(r.hooks.releaseAll.mock.calls).toEqual([[[1]]]);
    r.clock.advance(29);
    expect(r.hooks.releaseAll.mock.calls).toEqual([[[1]]]);
    r.clock.advance(1);
    expect(r.hooks.releaseAll.mock.calls).toEqual([[[1]], [[2]]]);
  });

  it('joins a touch to a group while one member is still down, even if another lifted', () => {
    const r = rig();
    r.touch('down', 1);
    r.touch('down', 2);
    r.clock.advance(10);
    r.touch('up', 1);
    r.clock.advance(10);
    expect(r.touch('down', 3)).toBe('hold');
    r.clock.advance(49);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    r.clock.advance(1);
    expect(r.hooks.releaseAll.mock.calls).toEqual([[[1, 2, 3]]]);
  });
});

describe('[GEST-1] palm shield: pointercancel on a held touch (B12-fix ruling 2)', () => {
  it('drops a cancelled held touch at once: no release, no palm, and its emptied group stops its timer', () => {
    const r = rig();
    expect(r.touch('down', 1)).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('cancel', 1)).toBe('pass');
    expect(r.hooks.discard.mock.calls).toEqual([[1]]);
    expect(r.clock.pendingTimers()).toBe(0);
    r.clock.advance(100);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    expect(r.hooks.release).not.toHaveBeenCalled();
    expect(r.hooks.reject).not.toHaveBeenCalled();
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
    // Forgotten: the id's later events pass untouched.
    expect(r.touch('move', 1, { size: 120 })).toBe('pass');
  });

  it('discards the rest of the group when one held member is cancelled (HF4c rank 5)', () => {
    const r = rig();
    r.touch('down', 1);
    r.clock.advance(10);
    r.touch('down', 2);
    r.clock.advance(10);
    r.touch('cancel', 1);
    expect(r.hooks.discard.mock.calls).toEqual([[1], [2]]);
    r.clock.advance(60);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
  });

  it('forgets a cancelled live touch without calling a hook', () => {
    const r = rig();
    liveTouch(r, 1);
    expect(r.touch('cancel', 1)).toBe('pass');
    expect(r.hooks.discard).not.toHaveBeenCalled();
    expect(r.hooks.reject).not.toHaveBeenCalled();
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    expect(r.palms).toEqual([]);
  });

  it('falls back to reject for hooks without discard', () => {
    const r = rig({ hooks: false });
    const { release, reject, reclassifyAsPalm, rollbackCamera } = r.hooks;
    r.shield.connect({ release, reject, reclassifyAsPalm, rollbackCamera });
    r.touch('down', 1);
    r.clock.advance(20);
    r.touch('cancel', 1);
    expect(reject.mock.calls).toEqual([[1]]);
    expect(r.palms).toEqual([]);
    expect(r.clock.pendingTimers()).toBe(0);
    r.clock.advance(100);
    expect(release).not.toHaveBeenCalled();
  });
});

describe('[GEST-1] palm shield: grazing window property (B12-fix rulings 1 and 2)', () => {
  type Op =
    | {
        readonly kind: 'down' | 'move';
        readonly slot: number;
        readonly size: number;
        readonly dt: number;
      }
    | { readonly kind: 'up' | 'cancel'; readonly slot: number; readonly dt: number }
    | { readonly kind: 'penDown' | 'penUp' | 'penHover' | 'wait'; readonly dt: number };

  const slot = fc.integer({ min: 0, max: 3 });
  // Around the 80 pt contact size: small touches, touches on the threshold, and palms.
  const size = fc.constantFrom(20, 60, 80, 81, 120);
  const dt = fc.integer({ min: 0, max: 30 });
  const op: fc.Arbitrary<Op> = fc.oneof(
    { weight: 6, arbitrary: fc.record({ kind: fc.constant('down' as const), slot, size, dt }) },
    { weight: 4, arbitrary: fc.record({ kind: fc.constant('move' as const), slot, size, dt }) },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('up' as const), slot, dt }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('cancel' as const), slot, dt }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('penDown' as const), dt }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('penUp' as const), dt }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('penHover' as const), dt }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant('wait' as const), dt }) },
  );

  /** Plays `ops` on a shield (4 finger slots, one pen) and records what happened to every held touch. */
  function play(ops: readonly Op[]) {
    // The shortest lockout keeps most touches after a pen event in play.
    const r = rig({ overrides: { penLockoutMs: 100 } });
    const downAt = new Map<number, number>();
    const held = new Set<number>();
    const outcomes = new Map<number, string[]>();
    const releases: { readonly id: number; readonly t: number }[] = [];
    const arrivals: number[] = [];
    /** Touches cancelled while held: none may ever be released (ruling 2). */
    const cancelled = new Set<number>();
    const slots: (number | null)[] = [null, null, null, null];
    let nextId = 1;
    let penDown = false;
    const settle = (id: number, outcome: string): void => {
      outcomes.set(id, [...(outcomes.get(id) ?? []), outcome]);
      held.delete(id);
    };
    r.hooks.releaseAll.mockImplementation((ids) => {
      for (const id of ids) {
        releases.push({ id, t: r.clock.monotonic() });
        settle(id, 'release');
      }
    });
    r.hooks.reject.mockImplementation((id) => {
      settle(id, 'reject');
    });
    r.hooks.discard.mockImplementation((id) => {
      settle(id, 'discard');
    });
    // 1 ms steps: a timer fires at its own due time, so the recorded release time is exact.
    const step = (ms: number): void => {
      for (let i = 0; i < ms; i += 1) r.clock.advance(1);
    };
    for (const o of ops) {
      step(o.dt);
      const t = r.clock.monotonic();
      switch (o.kind) {
        case 'down': {
          if ((slots[o.slot] ?? null) !== null) break;
          const id = nextId++;
          slots[o.slot] = id;
          downAt.set(id, t);
          if (r.touch('down', id, { size: o.size }) === 'hold') held.add(id);
          break;
        }
        case 'move': {
          const id = slots[o.slot] ?? null;
          if (id === null) break;
          // The router turns a held touch rejected on move into a palm and drops its buffer.
          if (r.touch('move', id, { size: o.size }) === 'reject' && held.has(id))
            settle(id, 'palm');
          break;
        }
        case 'up':
        case 'cancel': {
          const id = slots[o.slot] ?? null;
          if (id === null) break;
          slots[o.slot] = null;
          if (o.kind === 'cancel' && held.has(id)) cancelled.add(id);
          r.touch(o.kind, id);
          break;
        }
        case 'penDown':
          if (penDown) break;
          penDown = true;
          arrivals.push(t);
          r.pen('down');
          break;
        case 'penUp':
          if (!penDown) break;
          penDown = false;
          r.pen('up');
          break;
        case 'penHover':
          // A hover is an arrival only while the pen is up.
          if (!penDown) arrivals.push(t);
          r.pen('hover');
          break;
        case 'wait':
          break;
      }
    }
    // Every window still open ends.
    step(200);
    return { downAt, held, outcomes, releases, arrivals, cancelled };
  }

  it('releases no touch before its own grazingMs, nor one whose window a pen arrival falls in, nor a cancelled one', () => {
    fc.assert(
      fc.property(fc.array(op, { minLength: 1, maxLength: 50 }), (ops) => {
        const { downAt, held, outcomes, releases, arrivals, cancelled } = play(ops);
        for (const { id, t } of releases) {
          expect(cancelled.has(id), `touch ${String(id)} released after its cancel`).toBe(false);
          const down = downAt.get(id) ?? Number.NaN;
          expect(t - down, `touch ${String(id)} released early`).toBeGreaterThanOrEqual(50);
          expect(
            arrivals.filter((a) => a >= down && a < down + 50),
            `touch ${String(id)} released after a pen arrived in its window`,
          ).toEqual([]);
        }
        // Every held touch ends exactly once: released, rejected by a pen, a palm by size, or dropped on cancel.
        expect([...held]).toEqual([]);
        for (const [id, list] of outcomes) expect(list, `touch ${String(id)}`).toHaveLength(1);
      }),
      { seed: 1208, numRuns: 300 },
    );
  });
});

describe('[GEST-1] palm shield: rule 4, pen arrival', () => {
  it.each([
    [749, true],
    [750, false],
  ] as const)(
    'a pen-down %d ms into a camera claim reclassifies its touches (rollback: %s)',
    (after, rolled) => {
      const r = rig();
      liveTouch(r, 1);
      const since = r.clock.monotonic();
      r.shield.noteCameraClaim([1], since);
      r.moveCamera(PAGE_B);
      r.pen('down', { t: since + after });
      expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
      expect(r.palms).toEqual([['pen', 1]]);
      // Pen-down rolls back at once through the router (a stroke never runs under a moving camera).
      if (rolled) expect(r.hooks.rollbackCamera).toHaveBeenCalledWith(since);
      else expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
      expect(r.restored).toEqual([]);
    },
  );

  it('eases the rollback over 120 ms after a hover', () => {
    const r = rig();
    liveTouch(r, 1);
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    r.pen('hover');
    expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
    r.clock.advance(16);
    const first = r.restored[0];
    expect(first?.topPt).toBeGreaterThan(PAGE_A.topPt);
    expect(first?.topPt).toBeLessThan(PAGE_B.topPt);
    expect(first?.fitWidth).toBe(false);
    r.clock.advance(120);
    expect(r.camera()).toEqual(PAGE_A);
    expect(r.clock.pendingTimers()).toBe(0);
  });

  it('rolls back at once after a hover under reduced motion', () => {
    const r = rig({ reducedMotion: true });
    liveTouch(r, 1);
    const since = r.clock.monotonic();
    r.shield.noteCameraClaim([1], since);
    r.pen('hover');
    expect(r.hooks.rollbackCamera).toHaveBeenCalledWith(since);
  });

  it('rolls back at once when the ease time is 0 or the page changed', () => {
    const r = rig({ raw: { penArrivalRollbackEaseMs: 0 } });
    liveTouch(r, 1);
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.pen('hover');
    expect(r.hooks.rollbackCamera).toHaveBeenCalledTimes(1);

    const s = rig();
    liveTouch(s, 1);
    s.shield.noteCameraClaim([1], s.clock.monotonic());
    s.moveCamera({ ...PAGE_B, pageId: 'p2' });
    s.pen('hover');
    expect(s.hooks.rollbackCamera).toHaveBeenCalledTimes(1);
  });

  it('restores the camera itself when no router is connected', () => {
    const r = rig({ hooks: false, overrides: { grazingMs: 0 } });
    expect(r.touch('down', 1)).toBe('pass');
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    r.pen('down');
    expect(r.camera()).toEqual(PAGE_A);
    expect(r.palms).toEqual([['pen', 1]]);
  });

  it('finishes an easing rollback at once when the pen touches down or a finger lands', () => {
    const r = rig();
    liveTouch(r, 1);
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    r.pen('hover');
    r.clock.advance(16);
    r.pen('down');
    expect(r.camera()).toEqual(PAGE_A);
    expect(r.clock.pendingTimers()).toBe(0);

    const s = rig();
    liveTouch(s, 1);
    s.shield.noteCameraClaim([1], s.clock.monotonic());
    s.moveCamera(PAGE_B);
    s.touch('move', 1, { size: 125 });
    s.clock.advance(16);
    expect(s.camera()).not.toEqual(PAGE_A);
    s.clock.advance(400);
    expect(s.touch('down', 2)).toBe('hold');
    expect(s.camera()).toEqual(PAGE_A);
  });

  it('rejects held touches on arrival without releasing them later', () => {
    const r = rig();
    r.touch('down', 1);
    r.pen('down');
    expect(r.hooks.reject).toHaveBeenCalledWith(1);
    expect(r.hooks.reclassifyAsPalm).not.toHaveBeenCalled();
    // The group lost its last member, so its timer is gone (B12-fix ruling 1).
    expect(r.clock.pendingTimers()).toBe(0);
    r.clock.advance(50);
    expect(r.hooks.releaseAll).not.toHaveBeenCalled();
    expect(r.palms).toEqual([['pen', 1]]);
  });

  it('does nothing on a hover while the pen is down, or without touches', () => {
    const r = rig();
    r.pen('hover');
    expect(r.palms).toEqual([]);
    r.pen('down');
    r.clock.advance(10);
    r.pen('hover');
    expect(r.palms).toEqual([]);
  });

  it('keeps the claim of the touches still down and drops it once all lifted', () => {
    const r = rig();
    liveTouch(r, 1);
    liveTouch(r, 2);
    // An ended or unknown touch never joins a claim.
    r.shield.noteCameraClaim([3], r.clock.monotonic());
    r.moveCamera(PAGE_B);
    r.pen('down');
    expect(r.hooks.rollbackCamera).not.toHaveBeenCalled();
  });

  it('extends the claim to a finger that joins it and forgets lifted fingers', () => {
    const r = rig();
    liveTouch(r, 1);
    const since = r.clock.monotonic();
    r.shield.noteCameraClaim([1], since);
    liveTouch(r, 2);
    r.shield.extendCameraClaim([2, 8]);
    r.touch('up', 1);
    r.moveCamera(PAGE_B);
    r.pen('down', { t: since + 100 });
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(2);
    expect(r.hooks.rollbackCamera).toHaveBeenCalledWith(since);

    const s = rig();
    liveTouch(s, 1);
    s.shield.noteCameraClaim([1], s.clock.monotonic());
    s.touch('up', 1);
    s.shield.extendCameraClaim([1]);
    liveTouch(s, 2);
    s.pen('down');
    expect(s.hooks.rollbackCamera).not.toHaveBeenCalled();
  });
});

describe('[GEST-1] palm shield: rule 4 and a held touch that already lifted (T14g)', () => {
  it.each(['down', 'hover'] as const)(
    'a finger that lifted before a pen %s is dropped but is no palm afterwards: a later finger is judged on its own',
    (arrival) => {
      const r = rig();
      // Finger 1 taps and lifts after 20 ms, while it is still held in the grazing buffer.
      expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
      r.clock.advance(20);
      r.touch('up', 1, { size: 41.7 });
      // The pen arrives 10 ms later, inside finger 1's window: its buffered tap is dropped and reported.
      r.clock.advance(10);
      r.pen(arrival);
      expect(r.hooks.reject).toHaveBeenCalledWith(1);
      expect(r.palms).toEqual([['pen', 1]]);
      if (arrival === 'down') r.pen('up');
      // 400 ms later (past the lockout, inside the pen window) a palm lands and lifts after 10 ms.
      r.clock.advance(400);
      expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
      r.clock.advance(10);
      r.touch('up', 2, { size: 104.2 });
      // Finger 3 lands 30 ms after the palm (inside multiFingerArrivalMs) with no palm on the glass: it is held and
      // let through, never rejected by the trailing rule.
      r.clock.advance(20);
      expect(r.touch('down', 3, { size: 41.7 })).toBe('hold');
      r.clock.advance(50);
      expect(r.hooks.releaseAll).toHaveBeenLastCalledWith([3]);
      expect(r.hooks.releaseAll).not.toHaveBeenCalledWith([1]);
      expect(r.palms).toEqual([
        ['pen', 1],
        ['size', 2],
      ]);
    },
  );

  it('a held touch and a live touch still down both become palms and feed the trailing rule until they lift', () => {
    const r = rig();
    liveTouch(r, 1, { size: 41.7 });
    expect(r.touch('down', 2, { size: 41.7 })).toBe('hold');
    r.pen('down');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.hooks.reject).toHaveBeenCalledWith(2);
    expect(r.palms).toEqual([
      ['pen', 1],
      ['pen', 2],
    ]);
    // Both stay palms while they are down.
    expect(r.touch('move', 1, { size: 41.7 })).toBe('reject');
    expect(r.touch('move', 2, { size: 41.7 })).toBe('reject');
    r.pen('up');
    r.clock.advance(400);
    expect(r.touch('down', 3, { size: 104.2 })).toBe('reject');
    r.clock.advance(10);
    r.touch('up', 3, { size: 104.2 });
    // Palm 3 lifted, but touches 1 and 2 are still on the glass: a finger 20 ms after palm 3 is a palm too.
    r.clock.advance(10);
    expect(r.touch('down', 4, { size: 41.7 })).toBe('reject');
    r.touch('up', 4);
    r.touch('up', 1);
    r.touch('up', 2);
    // Every palm lifted: a finger 10 ms after the last trailing reject is judged on its own.
    r.clock.advance(10);
    expect(r.touch('down', 5, { size: 41.7 })).toBe('hold');
    expect(r.palms).toEqual([
      ['pen', 1],
      ['pen', 2],
      ['size', 3],
      ['size', 4],
    ]);
  });
});

describe('[GEST-1] palm shield: rule 7, Safari-tab edge guard', () => {
  it.each([
    [24, 'reject'],
    [24.01, 'hold'],
    [975.99, 'hold'],
    [976, 'reject'],
  ] as const)('a touch at x = %s in a 1000 px Safari tab is %s', (x, verdict) => {
    const r = rig({ standalone: false });
    expect(r.touch('down', 1, { x })).toBe(verdict);
    expect(r.shield.edgeGuarded(x)).toBe(verdict === 'reject');
    if (verdict === 'reject') expect(r.palms).toEqual([['edge', 1]]);
  });

  it('guards nothing when installed and only the left edge when the width is unknown', () => {
    expect(rig({ standalone: true }).touch('down', 1, { x: 0 })).toBe('hold');
    const r = rig({ standalone: false, width: 0 });
    expect(r.touch('down', 1, { x: 999 })).toBe('hold');
    expect(r.touch('down', 2, { x: 10 })).toBe('reject');
  });

  it('follows the device edge band', () => {
    const r = rig({ standalone: false, overrides: { edgeGuardPt: 32 } });
    expect(r.shield.edgeGuarded(32)).toBe(true);
    expect(r.shield.edgeGuarded(32.01)).toBe(false);
  });
});

describe('[GEST-1][TXT-1] palm shield: tap owners (B5-fix ruling 3)', () => {
  it('asks at the raw down and keeps the answer through the buffered release of a quick tap', () => {
    let armed = true;
    const r = rig({ tapOwned: () => armed });
    const seen: boolean[] = [];
    r.hooks.releaseAll.mockImplementation((ids) => {
      for (const id of ids) seen.push(r.shield.tapOwned(id));
    });
    expect(r.touch('down', 1)).toBe('hold');
    r.clock.advance(30);
    // B5 places the box and disarms on the raw up, before the buffer lets the down through.
    r.touch('up', 1);
    armed = false;
    r.clock.advance(20);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
    expect(seen).toEqual([true]);
    // The lifted touch is forgotten after its release.
    expect(r.shield.tapOwned(1)).toBe(false);
  });

  it('keeps a live touch owned until it lifts, whatever the owner answers later', () => {
    let armed = true;
    const r = rig({ tapOwned: () => armed });
    liveTouch(r, 1);
    armed = false;
    expect(r.shield.tapOwned(1)).toBe(true);
    r.touch('up', 1);
    expect(r.shield.tapOwned(1)).toBe(false);
  });

  it('leaves a touch that landed before the owner armed unowned', () => {
    let armed = false;
    const r = rig({ tapOwned: () => armed });
    r.touch('down', 1);
    armed = true;
    expect(r.shield.tapOwned(1)).toBe(false);
    r.clock.advance(50);
    expect(r.shield.tapOwned(1)).toBe(false);
    // A second finger that lands while armed is owned on its own.
    r.touch('down', 2);
    expect(r.shield.tapOwned(2)).toBe(true);
  });

  it('asks once per accepted touch and never for a rejected one or a move', () => {
    const owner = vi.fn(() => true);
    const r = rig({ standalone: false, tapOwned: owner });
    expect(r.touch('down', 1, { size: 120 })).toBe('reject');
    expect(r.touch('down', 2, { x: 0 })).toBe('reject');
    r.pen('down');
    expect(r.touch('down', 3)).toBe('reject');
    r.pen('up');
    r.clock.advance(300);
    expect(owner).not.toHaveBeenCalled();
    expect(r.shield.tapOwned(1)).toBe(false);
    expect(r.touch('down', 4)).toBe('hold');
    r.touch('move', 4, { x: 520 });
    expect(owner).toHaveBeenCalledTimes(1);
    expect(r.shield.tapOwned(4)).toBe(true);
  });

  it('samples a touch the buffer passes at once (grazingMs 0)', () => {
    const r = rig({ overrides: { grazingMs: 0 }, tapOwned: () => true });
    expect(r.touch('down', 1)).toBe('pass');
    expect(r.shield.tapOwned(1)).toBe(true);
  });

  it('logs a throwing owner and treats the touch as unowned', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const boom = new Error('boom');
    const r = rig({
      tapOwned: () => {
        throw boom;
      },
    });
    expect(r.touch('down', 1)).toBe('hold');
    expect(r.shield.tapOwned(1)).toBe(false);
    expect(error).toHaveBeenCalledWith('[engine] tap owner check failed', boom);
    error.mockRestore();
  });

  it('owns nothing without the dep, and reset forgets every answer', () => {
    const plain = rig();
    plain.touch('down', 1);
    expect(plain.shield.tapOwned(1)).toBe(false);
    const r = rig({ tapOwned: () => true });
    r.touch('down', 1);
    expect(r.shield.tapOwned(1)).toBe(true);
    r.shield.reset();
    expect(r.shield.tapOwned(1)).toBe(false);
  });
});

/** Touch `id`'s verdict is `'palm'` while it is down and still after its up (T14h). */
function expectPalmThroughUp(r: ReturnType<typeof rig>, id: number) {
  expect(r.shield.touchVerdict(id)).toBe('palm');
  r.touch('up', id);
  expect(r.shield.touchVerdict(id)).toBe('palm');
}

describe('[GEST-1][TXT-1] palm shield: touch verdicts for layers that read raw pointer events (T14h)', () => {
  it('answers null for a touch it never saw, a mouse and a pen', () => {
    const r = rig();
    expect(r.shield.touchVerdict(1)).toBeNull();
    r.mouse('down');
    r.mouse('up');
    r.pen('down');
    r.pen('up');
    expect(r.shield.touchVerdict(7)).toBeNull();
    expect(r.shield.touchVerdict(99)).toBeNull();
  });

  it('keeps a finger verdict from its down past its up and its release, until the next touch lands', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    expect(r.shield.touchVerdict(1)).toBe('finger');
    r.clock.advance(30);
    r.touch('up', 1, { size: 41.7 });
    r.clock.advance(100);
    expect(r.hooks.releaseAll).toHaveBeenCalledWith([1]);
    expect(r.shield.touchVerdict(1)).toBe('finger');
    liveTouch(r, 2, { size: 41.7 });
    expect(r.shield.touchVerdict(1)).toBeNull();
    // A touch still down is never forgotten when another lands.
    r.clock.advance(200);
    expect(r.touch('down', 3, { size: 41.7 })).toBe('hold');
    expect(r.shield.touchVerdict(2)).toBe('finger');
    expect(r.shield.touchVerdict(3)).toBe('finger');
  });

  it('answers palm for a touch rejected at its down (size, lockout, edge, the trailing rule), also after its up', () => {
    const size = rig();
    expect(size.touch('down', 1, { size: 125 })).toBe('reject');
    size.clock.advance(20);
    // The trailing rule: a finger within multiFingerArrivalMs of a palm still down.
    expect(size.touch('down', 2, { size: 41.7 })).toBe('reject');
    expect(size.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
    expectPalmThroughUp(size, 1);
    expectPalmThroughUp(size, 2);
    const lockout = rig();
    lockout.pen('down');
    expect(lockout.touch('down', 3)).toBe('reject');
    expect(lockout.palms).toEqual([['lockout', 3]]);
    expectPalmThroughUp(lockout, 3);
    const edge = rig({ standalone: false });
    expect(edge.touch('down', 4, { x: 10 })).toBe('reject');
    expect(edge.palms).toEqual([['edge', 4]]);
    expectPalmThroughUp(edge, 4);
  });

  it('answers palm for a touch made a palm after its down (growth, pen arrival, rejectRelaxed), also after its up', () => {
    // Growth: a live finger that flattens past the late cap.
    const growth = rig();
    liveTouch(growth, 1, { size: 41.7 });
    growth.clock.advance(200);
    expect(growth.touch('move', 1, { size: 134 })).toBe('reject');
    expectPalmThroughUp(growth, 1);
    // Pen arrival mid-tap: the pen hovers over a held finger, or touches down beside a live one.
    const hover = rig();
    expect(hover.touch('down', 2, { size: 41.7 })).toBe('hold');
    hover.clock.advance(20);
    expect(hover.shield.touchVerdict(2)).toBe('finger');
    hover.pen('hover');
    expect(hover.palms).toEqual([['pen', 2]]);
    expectPalmThroughUp(hover, 2);
    const down = rig();
    liveTouch(down, 3, { size: 41.7 });
    down.pen('down');
    expect(down.palms).toEqual([['pen', 3]]);
    expectPalmThroughUp(down, 3);
    // rejectRelaxed: a relaxed touch an interceptor or a tool would have claimed.
    const relaxed = rig();
    expect(relaxed.touch('down', 4, { size: 93.8 })).toBe('hold');
    relaxed.shield.rejectRelaxed(4);
    expect(relaxed.palms).toEqual([['size', 4]]);
    expectPalmThroughUp(relaxed, 4);
  });

  it('answers palm for held fingers a palm cancels within multiFingerArrivalMs, lifted or still down', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    expect(r.touch('down', 2, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    r.touch('up', 2, { size: 41.7 });
    r.clock.advance(10);
    expect(r.touch('down', 3, { size: 104.2 })).toBe('reject');
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
      ['size', 3],
    ]);
    // The lifted finger is still held when the palm lands, so its verdict is kept and raised.
    expect(r.shield.touchVerdict(2)).toBe('palm');
    expectPalmThroughUp(r, 1);
    expectPalmThroughUp(r, 3);
  });

  it('keeps the verdict of a lifted finger the buffer still holds when another touch lands', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(10);
    r.touch('up', 1, { size: 41.7 });
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 41.7 })).toBe('hold');
    expect(r.shield.touchVerdict(1)).toBe('finger');
    // The pen arrives before the buffer lets them through: both are dropped and reported.
    r.clock.advance(10);
    r.pen('hover');
    expect(r.palms).toEqual([
      ['pen', 1],
      ['pen', 2],
    ]);
    expect(r.shield.touchVerdict(1)).toBe('palm');
    expectPalmThroughUp(r, 2);
  });

  it('answers relaxed for a touch that survived only under the relaxed limits, until it is made a palm', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 93.8 })).toBe('hold');
    expect(r.shield.touchVerdict(1)).toBe('relaxed');
    r.clock.advance(30);
    r.touch('up', 1, { size: 93.8 });
    expect(r.shield.touchVerdict(1)).toBe('relaxed');
    r.clock.advance(100);
    // A strict finger growing past 100 pt within 150 ms outside the pen window becomes relaxed on the move.
    liveTouch(r, 2, { size: 72.9 });
    expect(r.shield.touchVerdict(2)).toBe('finger');
    r.clock.advance(40);
    expect(r.touch('move', 2, { size: 104.2 })).toBe('pass');
    expect(r.shield.touchVerdict(2)).toBe('relaxed');
    r.shield.rejectRelaxed(2);
    expectPalmThroughUp(r, 2);
    // Inside the pen window the strict limits apply: the same size is a palm, never relaxed.
    const strict = rig();
    openPenWindow(strict);
    expect(strict.touch('down', 3, { size: 93.8 })).toBe('reject');
    expect(strict.shield.touchVerdict(3)).toBe('palm');
  });

  it('judges a reused id afresh, and keeps verdicts through reset until the next touch lands', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 125 })).toBe('reject');
    r.touch('up', 1);
    r.clock.advance(200);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    expect(r.shield.touchVerdict(1)).toBe('finger');
    r.clock.advance(100);
    expect(r.touch('down', 2, { size: 125 })).toBe('reject');
    r.shield.reset();
    expect(r.shield.touchVerdict(1)).toBe('finger');
    expect(r.shield.touchVerdict(2)).toBe('palm');
    r.clock.advance(100);
    expect(r.touch('down', 3, { size: 41.7 })).toBe('hold');
    expect(r.shield.touchVerdict(1)).toBeNull();
    expect(r.shield.touchVerdict(2)).toBeNull();
  });

  it('forgets every verdict when destroyed', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 125 })).toBe('reject');
    r.shield.destroy();
    expect(r.shield.touchVerdict(1)).toBeNull();
    r.touch('down', 2);
    expect(r.shield.touchVerdict(2)).toBeNull();
  });
});

describe('[GEST-1] palm shield lifecycle', () => {
  it('reset forgets touches, timers and claims, and starts a lockout for a pen that was down', () => {
    const r = rig();
    liveTouch(r, 1);
    r.shield.noteCameraClaim([1], r.clock.monotonic());
    r.touch('down', 2);
    r.pen('down', { t: 0 });
    r.clock.advance(500);
    r.shield.reset();
    expect(r.clock.pendingTimers()).toBe(0);
    const now = r.clock.monotonic();
    expect(r.touch('down', 3, { t: now + 299 })).toBe('reject');
    expect(r.touch('down', 4, { t: now + 300 })).toBe('hold');
    // Without a pen down, reset leaves the lockout alone.
    const s = rig();
    s.shield.reset();
    expect(s.touch('down', 1)).toBe('hold');
  });

  it('a disconnected router stops the buffer timer; a stale disconnect does nothing', () => {
    const r = rig();
    r.touch('down', 1);
    const unsubscribeOther = r.shield.connect({
      release: vi.fn(),
      reject: vi.fn(),
      reclassifyAsPalm: vi.fn(),
      rollbackCamera: vi.fn(),
    });
    // The first connection was replaced: its disconnect is stale.
    r.disconnect();
    expect(r.clock.pendingTimers()).toBe(1);
    unsubscribeOther();
    expect(r.clock.pendingTimers()).toBe(0);
  });

  it('destroy passes everything afterwards and is idempotent', () => {
    const r = rig({ standalone: false });
    r.touch('down', 1);
    r.shield.destroy();
    r.shield.destroy();
    expect(r.clock.pendingTimers()).toBe(0);
    expect(r.touch('down', 2, { size: 120, x: 0 })).toBe('pass');
    expect(r.pen('down')).toBe('pass');
    expect(r.shield.edgeGuarded(0)).toBe(false);
    expect(r.palms).toEqual([]);
  });
});

describe('[GEST-1] HF4d: pen-window palm policy', () => {
  it('accepts flat fingers at 93.8 and 104.2 pt outside the pen window, and rejects 114.6 pt', () => {
    const r = rig();
    expect(r.touch('down', 1, { size: 93.8 })).toBe('hold');
    expect(r.touch('down', 2, { size: 104.2 })).toBe('hold');
    expect(r.touch('down', 3, { size: 112 })).toBe('hold');
    // Independent probe in a fresh rig so HF4c rank 3 does not cancel held touches 1-3 at t=0.
    const s = rig();
    expect(s.touch('down', 4, { size: 114.6 })).toBe('reject');
    expect(s.palms).toEqual([['size', 4]]);
  });

  it('keeps a 72.9 -> 104.2 pt growth within 150 ms outside the pen window', () => {
    const r = rig();
    liveTouch(r, 1, { size: 72.9 });
    r.clock.advance(40);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('pass');
    expect(r.palms).toEqual([]);
    r.clock.advance(20);
    expect(r.touch('move', 1, { size: 125 })).toBe('reject');
    expect(r.palms).toEqual([['size', 1]]);
  });

  it('keeps strict 88 pt limits inside the pen window and checks penWindowMs - 1 / + 1', () => {
    const r = rig();
    r.pen('down', { t: 1000 });
    r.pen('up', { t: 1020 });
    // 400 ms after pen lift: inside 1500 ms window -> 104.2 is a palm.
    expect(r.touch('down', 1, { t: 1420, size: 104.2 })).toBe('reject');
    // Boundary: penWindowMs - 1 (1499 ms after lift) -> strict (reject).
    expect(r.touch('down', 2, { t: 2519, size: 104.2 })).toBe('reject');
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
    // Boundary: penWindowMs + 1 (1501 ms after lift) -> outside window (hold), in a fresh rig so
    // the rejected -1 touch 2 ms earlier does not trigger HF4c rank 3's 75 ms suppression window.
    const s = rig();
    s.pen('down', { t: 1000 });
    s.pen('up', { t: 1020 });
    expect(s.touch('down', 3, { t: 2521, size: 104.2 })).toBe('hold');
    expect(s.palms).toEqual([]);
  });

  it('rejects a 2521 ms touch via rank 3 when a 2519 ms strict palm is down (HF4c finding 18)', () => {
    const r = rig();
    r.pen('down', { t: 1000 });
    r.pen('up', { t: 1020 });
    // 1499 ms after lift (inside window): strict size palm.
    expect(r.touch('down', 1, { t: 2519, size: 104.2 })).toBe('reject');
    // 1501 ms after lift (outside window, 2 ms after palm 1): rejected by rank 3's 75 ms trailing rule.
    expect(r.touch('down', 2, { t: 2521, size: 104.2 })).toBe('reject');
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
  });

  it('does not leave a lifted held touch in palms after chord cancel (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    // Finger 1 taps and lifts while still held in the grazing buffer.
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('up', 1, { size: 41.7 })).toBe('pass');
    // Palm 2 lands at 30 ms and chord-cancels held finger 1, then lifts at 40 ms.
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    r.clock.advance(10);
    expect(r.touch('up', 2, { size: 104.2 })).toBe('pass');
    // Finger 3 at 60 ms (within 75 ms of palm 2): no palm is down, so it must be held, not rejected.
    r.clock.advance(20);
    expect(r.touch('down', 3, { size: 41.7 })).toBe('hold');
  });

  it('rejects a new finger within 75 ms while a chord-cancelled finger is still down (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(30);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    r.clock.advance(10);
    expect(r.touch('up', 2, { size: 104.2 })).toBe('pass');
    r.clock.advance(20);
    expect(r.touch('down', 3, { size: 41.7 })).toBe('reject');
    expect(r.touch('move', 1, { size: 41.7 })).toBe('reject');
  });

  it('never replays a lifted held finger caught by the chord cancel (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('up', 1, { size: 41.7 })).toBe('pass');
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    r.clock.advance(100);
    expect(r.hooks.releaseAll).not.toHaveBeenCalledWith([1]);
    expect(r.hooks.release).not.toHaveBeenCalledWith(1);
  });

  it('discards and reports a lifted held finger caught by the chord cancel (HF4c finding 17)', () => {
    const r = rig();
    openPenWindow(r);
    expect(r.touch('down', 1, { size: 41.7 })).toBe('hold');
    r.clock.advance(20);
    expect(r.touch('up', 1, { size: 41.7 })).toBe('pass');
    r.clock.advance(10);
    expect(r.touch('down', 2, { size: 104.2 })).toBe('reject');
    expect(r.hooks.discard).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
  });

  it('treats 104.2 pt at exactly palmGrowthWindowMs as early (rejected) and 1 ms later as late (kept)', () => {
    const r = rig();
    openPenWindow(r);
    liveTouch(r, 1, { size: 41.7 });
    r.clock.advance(100);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('reject');
    const s = rig();
    openPenWindow(s);
    liveTouch(s, 2, { size: 41.7 });
    s.clock.advance(101);
    expect(s.touch('move', 2, { size: 104.2 })).toBe('pass');
  });

  it('keeps a relaxed touch growing to 125 pt late and rejects it at 134 pt (133 pt relaxed late cap)', () => {
    const r = rig();
    liveTouch(r, 1, { size: 41.7 });
    r.clock.advance(150);
    expect(r.touch('move', 1, { size: 125 })).toBe('pass');
    expect(r.touch('move', 1, { size: 134 })).toBe('reject');
  });

  it('treats pen hover as a pen event for the pen window', () => {
    const r = rig();
    r.pen('hover', { t: 2000 });
    expect(r.touch('down', 1, { t: 3499, size: 104.2 })).toBe('reject');
    expect(r.palms).toEqual([['size', 1]]);
    const s = rig();
    s.pen('hover', { t: 2000 });
    expect(s.touch('down', 2, { t: 3501, size: 104.2 })).toBe('hold');
    expect(s.palms).toEqual([]);
  });

  it('keeps strict limits for a touch that lands inside the window and lives past it', () => {
    const r = rig({ overrides: { grazingMs: 0 } });
    r.pen('down', { t: 1000 });
    r.pen('up', { t: 1000 });
    // Lands at 2450 (inside 1500 ms window) at 72.9 pt; moves at 2550 (past window, 100 ms after down) to 104.2 pt.
    expect(r.touch('down', 1, { t: 2450, size: 72.9 })).toBe('pass');
    expect(r.touch('move', 1, { t: 2550, size: 104.2 })).toBe('reject');
    expect(r.palms).toEqual([['size', 1]]);
  });

  it('tracks relaxed state at down and on move, and keeps Draw mode strict everywhere', () => {
    const scroll = rig();
    expect(scroll.touch('down', 1, { size: 72.9 })).toBe('hold');
    expect(scroll.shield.isRelaxed(1)).toBe(false);
    expect(scroll.touch('down', 2, { size: 93.8 })).toBe('hold');
    expect(scroll.shield.isRelaxed(2)).toBe(true);
    scroll.clock.advance(50);
    // Strict finger growing past 100 pt within 150 ms outside window becomes relaxed.
    expect(scroll.touch('move', 1, { size: 104.2 })).toBe('pass');
    expect(scroll.shield.isRelaxed(1)).toBe(true);

    const draw = rig({ oneFingerMode: () => 'draw' });
    expect(draw.touch('down', 1, { size: 93.8 })).toBe('reject');
    expect(draw.touch('down', 2, { size: 104.2 })).toBe('reject');
    expect(draw.palms).toEqual([
      ['size', 1],
      ['size', 2],
    ]);
  });

  it('reclassifies a strict touch that grows past strict limits while in a tool/interceptor claim', () => {
    const r = rig({ isClaimed: (id) => id === 1 });
    liveTouch(r, 1, { size: 72.9 });
    expect(r.shield.isRelaxed(1)).toBe(false);
    r.clock.advance(30);
    expect(r.touch('move', 1, { size: 104.2 })).toBe('reject');
    expect(r.hooks.reclassifyAsPalm).toHaveBeenCalledWith(1);
    expect(r.palms).toEqual([['size', 1]]);
  });

  it('rejects a resting palm while the pen is down even outside prior windows', () => {
    const r = rig();
    r.pen('down', { t: 10000 });
    expect(r.touch('down', 1, { t: 10020, size: 93.8 })).toBe('reject');
    expect(r.palms).toEqual([['lockout', 1]]);
  });
});
