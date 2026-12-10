// @vitest-environment jsdom
/**
 * GEST-3 on a real engine (B12 item 7, J8, J15; coordinator ruling of 2026-12-08, msg_80253b0126f3): the Test Pad
 * session composes the editor's router, palm shield, recogniser and scribble filter over `createTestServices`, and this
 * file drives it with DOM pointer events. No module mocks. The pad has no tool of its own (zero imports between B3,
 * B3s and B12): these tests install the fixture pen (`src/test/fixturePen.ts`) through `TestPadDeps.install`, where
 * B13 installs B3's pens (msg_20fbf241ba2c). The harness E2E for GEST-3 moved to B13.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PagesApi } from '@/engine';
import { CHIP_KINDS, type ChipKind } from '@/engine/gestures/events';
import { DEFAULT_GESTURES } from '@/model/prefs';
import { FIXTURE_PEN_ID, installFixturePen } from '@/test/fixturePen';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { t } from '@/ui/strings';
import { TOUCH_REFRESH_MS, type TouchDetail } from '../editor/hud/touchDetails';
import {
  createTestPadSession,
  TEST_PAD_PAGE_ID,
  type TestPadDeps,
  type TestPadSession,
} from './testPad';

/** A `Path2D` stand-in (jsdom has none): the renderer only traces outlines into it. */
class FakePath2D {
  readonly moveTo = vi.fn();
  readonly lineTo = vi.fn();
  readonly quadraticCurveTo = vi.fn();
  readonly bezierCurveTo = vi.fn();
  readonly arc = vi.fn();
  readonly rect = vi.fn();
  readonly closePath = vi.fn();
}

const VIEW = { left: 0, top: 0, width: 800, height: 1000 };

let handle: TestServicesHandle;
let container: HTMLDivElement;
let session: TestPadSession | null = null;
let errors: ReturnType<typeof vi.spyOn>;
const announce = vi.fn<(message: string) => void>();

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    createRecordingContext() as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    ...VIEW,
    x: VIEW.left,
    y: VIEW.top,
    right: VIEW.left + VIEW.width,
    bottom: VIEW.top + VIEW.height,
    toJSON: () => VIEW,
  });
  vi.stubGlobal('Path2D', FakePath2D);
  errors = vi.spyOn(console, 'error');
  handle = await createTestServices();
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(async () => {
  if (session !== null) await settle(session.destroy());
  session = null;
  container.remove();
  await handle.dispose();
  vi.unstubAllGlobals();
  announce.mockReset();
});

/** Opens a pad with the fixture pen (B13 passes B3's pens) unless `extra` installs something else. */
function open(extra: Partial<Pick<TestPadDeps, 'install'>> = {}): TestPadSession {
  session = createTestPadSession({
    services: handle.services,
    announce,
    install: installFixturePen,
    ...extra,
  });
  return session;
}

/** IndexedDB transactions that could write (B12 J15: the pad writes nothing). */
function readwrites(): number {
  return handle.faultyIdb.transactions.filter((tx) => tx.mode === 'readwrite').length;
}

/** Lets engine frames, the touch tracker's timers and store notifications run until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    handle.frames.step();
  }
  expect(done()).toBe(true);
}

/**
 * Awaits a pad call while engine frames and scheduler steps run: `mount` and `clear` resolve after the first visible
 * draw, which needs `handle.frames.step()` (the services scheduler) besides real time (the engine's frame source).
 */
async function settle<T>(work: Promise<T>): Promise<T> {
  let settled = false;
  const tracked = work.finally(() => {
    settled = true;
  });
  tracked.catch(() => undefined);
  await until(() => settled);
  return tracked;
}

function padHost(): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-testid="b12-test-pad-host"]');
}

function viewport(): HTMLElement {
  const el = padHost()?.querySelector<HTMLElement>('.viewport');
  if (el === null || el === undefined) throw new Error('the pad has no viewport');
  return el;
}

function count(kind: ChipKind): number {
  return session?.getSnapshot().chips.find((chip) => chip.kind === kind)?.count ?? 0;
}

interface Contact {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly type?: 'touch' | 'pen';
  /** Contact diameter in CSS px (`width` and `height`). */
  readonly size?: number;
}

/** Moves the services clock (the recogniser's and the shield's time base) to `ms` after the test start. */
function at(ms: number): void {
  const now = handle.clock.monotonic();
  if (ms > now) handle.clock.advance(ms - now);
}

type PointerType = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

/** A DOM pointer event on the pad's viewport, stamped with the services clock (the router reads `timeStamp`). */
function fire(type: PointerType, c: Contact): void {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  const lifted = type === 'pointerup' || type === 'pointercancel';
  const size = c.size ?? 10;
  const props: Record<string, unknown> = {
    pointerId: c.id,
    pointerType: c.type ?? 'touch',
    isPrimary: c.id === 1,
    clientX: c.x,
    clientY: c.y,
    button: type === 'pointermove' ? -1 : 0,
    buttons: lifted ? 0 : 1,
    pressure: lifted ? 0 : 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    width: size,
    height: size,
    shiftKey: false,
    altKey: false,
    timeStamp: handle.clock.monotonic(),
  };
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(event, key, { value, configurable: true });
  viewport().dispatchEvent(event);
}

/** Two or three fingers down 20 ms apart, lifted 100 ms later (a tap, ADR-0006 §3). */
function multiTap(fingers: 2 | 3, start: number): void {
  const contacts = Array.from({ length: fingers }, (_, i) => ({
    id: 11 + i,
    x: 300 + i * 80,
    y: 300,
  }));
  contacts.forEach((c, i) => {
    at(start + i * 20);
    fire('pointerdown', c);
  });
  contacts.forEach((c, i) => {
    at(start + 100 + i * 20);
    fire('pointerup', c);
  });
}

/** One contact dragged 120 px down in 16 ms steps. */
function drag(c: Contact, start: number): void {
  at(start);
  fire('pointerdown', c);
  for (let step = 1; step <= 8; step += 1) {
    at(start + step * 16);
    fire('pointermove', { ...c, y: c.y + step * 15 });
  }
  at(start + 9 * 16);
  fire('pointerup', { ...c, y: c.y + 120 });
}

type Pt = readonly [x: number, y: number];

/** A handwritten-looking word: a wavy line 100 px wide (the INK-6 E2E's shape, moved onto the pad's page). */
function word(): Pt[] {
  return Array.from({ length: 21 }, (_, i): Pt => [350 + i * 5, 350 + 8 * Math.sin(i * 0.9)]);
}

/** A zigzag of 10 near-vertical legs (y 310 ↔ 390) across the word, 4 samples a leg (the INK-6 E2E's scribble). */
function zigzag(): Pt[] {
  const points: Pt[] = [[340, 310]];
  for (let leg = 0; leg < 10; leg += 1) {
    const x0 = 340 + leg * 12;
    const [fromY, toY]: Pt = leg % 2 === 0 ? [310, 390] : [390, 310];
    for (let s = 1; s <= 4; s += 1) points.push([x0 + 3 * s, fromY + ((toY - fromY) * s) / 4]);
  }
  return points;
}

/** A pen stroke through `points`, one sample every 8 ms from `start`, resting `restMs` at the end before it lifts. */
function penPath(points: readonly Pt[], start: number, restMs = 0): void {
  points.forEach(([x, y], i) => {
    at(start + i * 8);
    fire(i === 0 ? 'pointerdown' : 'pointermove', { id: 41, x, y, type: 'pen' });
  });
  const last = points.at(-1);
  if (last === undefined) throw new Error('a pen path needs points');
  at(start + points.length * 8 + restMs);
  fire('pointerup', { id: 41, x: last[0], y: last[1], type: 'pen' });
}

describe('[GEST-3] createTestPadSession on a real engine', () => {
  it('mounts a scratch engine on private registries and lists the seven chips', async () => {
    const pad = open();
    const before = readwrites();
    await settle(pad.mount(container));
    const snap = pad.getSnapshot();
    expect(snap.mounted).toBe(true);
    expect(snap.chips.map((chip) => chip.kind)).toEqual(CHIP_KINDS);
    expect(snap.chips.map((chip) => chip.label)).toEqual([
      t('settings.chipUndo2'),
      t('settings.chipRedo3'),
      t('settings.chipScroll1'),
      t('settings.chipLongPress1'),
      t('settings.chipPalm'),
      t('settings.chipScribbleErase'),
      t('settings.chipHoldShape'),
    ]);
    expect(snap.chips.every((chip) => chip.count === 0 && chip.lastAt === null)).toBe(true);
    expect(snap).toMatchObject({ lastGesture: null, canUndo: false, canRedo: false });
    expect(padHost()?.querySelectorAll('.viewport')).toHaveLength(1);
    // Private registries: nothing reaches the app's tool or action registries.
    expect(handle.services.tools.get(FIXTURE_PEN_ID)).toBeUndefined();
    expect(handle.services.actions.get('history.undo')).toBeUndefined();
    expect(readwrites()).toBe(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('lights chips from real touch input and writes nothing anywhere', async () => {
    const pad = open();
    await settle(pad.mount(container));
    const set = vi.spyOn(handle.services.device, 'set');
    const before = readwrites();
    const seen = vi.fn();
    const off = pad.subscribe(seen);

    multiTap(2, 1_000);
    expect(count('undo2')).toBe(1);
    expect(pad.getSnapshot().lastGesture).toMatchObject({
      kind: 'undo2',
      actionId: 'history.undo',
      at: handle.clock.now(),
    });
    expect(pad.getSnapshot().chips[0]?.lastAt).toBe(handle.clock.now());
    multiTap(3, 2_000);
    expect(count('redo3')).toBe(1);
    drag({ id: 21, x: 400, y: 300 }, 3_000);
    expect(count('scroll1')).toBe(1);
    // Outside the pen window in Scroll mode, a 100 pt contact is relaxed: it scrolls without lighting palm (HF4d).
    drag({ id: 30, x: 400, y: 300, size: 100 }, 3_500);
    expect(count('scroll1')).toBe(2);
    expect(count('palm')).toBe(0);
    // A contact wider than the 112 pt relaxed cap outside the pen window is a palm (HF4d).
    at(4_000);
    fire('pointerdown', { id: 31, x: 500, y: 500, size: 115 });
    at(4_100);
    fire('pointerup', { id: 31, x: 500, y: 500, size: 115 });
    expect(count('palm')).toBe(1);
    expect(pad.getSnapshot().lastGesture).toMatchObject({
      kind: 'palm',
      detail: { reason: 'size' },
    });
    // Inside the pen window (500 ms after a pen tap), a 100 pt contact is strict and lights Palm (HF4d finding 12).
    at(4_500);
    fire('pointerdown', { id: 32, x: 400, y: 300, type: 'pen' });
    at(4_520);
    fire('pointerup', { id: 32, x: 400, y: 300, type: 'pen' });
    at(5_020);
    fire('pointerdown', { id: 33, x: 500, y: 500, size: 100 });
    at(5_100);
    fire('pointerup', { id: 33, x: 500, y: 500, size: 100 });
    expect(count('palm')).toBe(2);
    expect(pad.getSnapshot().lastGesture).toMatchObject({
      kind: 'palm',
      detail: { reason: 'size' },
    });

    expect(seen).toHaveBeenCalled();
    off();
    expect(readwrites()).toBe(before);
    expect(set).not.toHaveBeenCalled();
  });

  it('draws and undoes on its own in-memory page: Pencil detection stays in memory', async () => {
    const pad = open();
    await settle(pad.mount(container));
    const set = vi.spyOn(handle.services.device, 'set');
    const before = readwrites();
    drag({ id: 41, x: 400, y: 300, type: 'pen' }, 1_000);
    await until(() => pad.getSnapshot().canUndo);
    expect(handle.services.device.get('penSeen')).toBe(false);
    await expect(settle(pad.undo())).resolves.toBe(true);
    await until(() => pad.getSnapshot().canRedo);
    expect(pad.getSnapshot().canUndo).toBe(false);
    await expect(settle(pad.redo())).resolves.toBe(true);
    await until(() => pad.getSnapshot().canUndo);
    // Pad gestures never reach the app's history either.
    expect(handle.services.actions.get('history.undo')).toBeUndefined();
    expect(readwrites()).toBe(before);
    expect(set).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it('lights the Scribble Erase and Hold Shape chips from real pen strokes, in one in-memory edit each', async () => {
    const live: { pages: PagesApi | null } = { pages: null };
    const pad = open({
      install: (registries) => {
        const offPen = installFixturePen(registries);
        const offProbe = registries.extensions.register('b12.test.pages', (ctx) => {
          live.pages = ctx.pages;
          return { destroy: () => undefined };
        });
        return () => {
          offProbe();
          offPen();
        };
      },
    });
    await settle(pad.mount(container));
    const strokes = (): number => live.pages?.page(TEST_PAD_PAGE_ID)?.strokeIds().length ?? -1;
    const before = readwrites();

    penPath(word(), 1_000);
    await until(() => strokes() === 1);
    // A scribble over the word erases it and leaves no ink of its own.
    penPath(zigzag(), 1_500);
    await until(() => count('scribbleErase') === 1);
    expect(strokes()).toBe(0);
    expect(pad.getSnapshot()).toMatchObject({
      lastGesture: { kind: 'scribbleErase' },
      canUndo: true,
    });
    expect(count('holdShape')).toBe(0);

    // Draw and hold: the pen rests 600 ms (past the 450 ms `snap.delayMs`) before it lifts.
    penPath(word(), 3_000, 600);
    await until(() => count('holdShape') === 1);
    expect(pad.getSnapshot().lastGesture).toMatchObject({ kind: 'holdShape' });
    expect(count('scribbleErase')).toBe(1);
    expect(readwrites()).toBe(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('applies gesture prefs and device settings changed while it is mounted', async () => {
    const pad = open();
    await settle(pad.mount(container));
    const { prefs, device } = handle.services;

    prefs.accessor.setGesture('touch.tap2', 'none');
    multiTap(2, 1_000);
    expect(count('undo2')).toBe(0);
    prefs.accessor.setGesture('touch.tap2', DEFAULT_GESTURES['touch.tap2']);
    multiTap(2, 2_000);
    expect(count('undo2')).toBe(1);

    // One finger draws instead of scrolling once `oneFingerMode` is `draw`.
    await device.set('oneFingerMode', 'draw');
    drag({ id: 21, x: 400, y: 300 }, 4_000);
    await until(() => pad.getSnapshot().canUndo);
    expect(count('scroll1')).toBe(0);

    // Draw mode stays strict outside the pen window, so 100 pt passes only because `contactSizePt` is raised to 112.
    await device.set('palm.contactSizePt', 112);
    at(5_000);
    fire('pointerdown', { id: 31, x: 500, y: 500, size: 100 });
    at(5_100);
    fire('pointerup', { id: 31, x: 500, y: 500, size: 100 });
    expect(count('palm')).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });

  it('Clear pad starts a fresh page and history and resets the chips; Undo and Redo report nothing to do', async () => {
    const pad = open();
    await expect(pad.undo()).resolves.toBe(false);
    await settle(pad.mount(container));
    await expect(pad.undo()).resolves.toBe(false);
    await expect(pad.redo()).resolves.toBe(false);
    multiTap(2, 1_000);
    drag({ id: 41, x: 400, y: 300, type: 'pen' }, 2_000);
    await until(() => pad.getSnapshot().canUndo);
    const firstHost = padHost();
    const before = readwrites();

    await settle(pad.clear());
    const snap = pad.getSnapshot();
    expect(snap.mounted).toBe(true);
    expect(snap.chips.every((chip) => chip.count === 0 && chip.lastAt === null)).toBe(true);
    expect(snap).toMatchObject({ lastGesture: null, canUndo: false, canRedo: false });
    expect(firstHost?.isConnected).toBe(false);
    expect(container.querySelectorAll('[data-testid="b12-test-pad-host"]')).toHaveLength(1);
    multiTap(2, 3_000);
    expect(count('undo2')).toBe(1);
    expect(readwrites()).toBe(before);
  });

  it('lists live pad contacts only while touch details are on', async () => {
    const pad = open();
    await settle(pad.mount(container));
    pad.setShowTouchDetails(true);
    expect(pad.getSnapshot().showTouchDetails).toBe(true);
    at(1_000);
    fire('pointerdown', { id: 51, x: 400, y: 300 });
    await until(() => pad.getSnapshot().contacts.length === 1);
    expect(pad.getSnapshot().contacts[0]).toMatchObject({ id: 51, type: 'touch' });
    pad.setShowTouchDetails(false);
    expect(pad.getSnapshot()).toMatchObject({ showTouchDetails: false, contacts: [] });
    at(1_100);
    fire('pointerup', { id: 51, x: 400, y: 300 });
  });

  it("names each contact's claim and keeps a lifted contact listed for 1.5 s", async () => {
    // The tracker's clock is `performance.now()`, the base of `PointerEvent.timeStamp`: here the services clock.
    vi.spyOn(performance, 'now').mockImplementation(() => handle.clock.monotonic());
    const pad = open();
    await settle(pad.mount(container));
    const { device } = handle.services;
    const contact = (id: number): TouchDetail | undefined =>
      pad.getSnapshot().contacts.find((c) => c.id === id);

    // Started mid-contact: a pressed pointer that moves is listed once the router claims it.
    at(500);
    fire('pointerdown', { id: 50, x: 200, y: 200 });
    pad.setShowTouchDetails(true);
    at(520);
    fire('pointermove', { id: 50, x: 201, y: 200 });
    await until(() => contact(50) !== undefined);
    at(560);
    fire('pointerup', { id: 50, x: 201, y: 200 });

    /** One finger moved 10 px every 20 ms: past the shield's hold and the pan slop. */
    const slide = (id: number, start: number): void => {
      at(start);
      fire('pointerdown', { id, x: 400, y: 300, size: 12 });
      for (let step = 1; step <= 4; step += 1) {
        at(start + step * 20);
        fire('pointermove', { id, x: 400, y: 300 + step * 10, size: 12 });
      }
    };

    // While the shield holds a new touch (or two fingers are down) it is a gesture; a sliding lone finger scrolls.
    at(1_000);
    fire('pointerdown', { id: 51, x: 400, y: 300 });
    await until(() => contact(51) !== undefined);
    expect(contact(51)?.claim).toBe('gesture');
    at(1_020);
    fire('pointerdown', { id: 52, x: 480, y: 300 });
    at(1_080);
    await until(() => contact(52)?.claim === 'gesture');
    expect(contact(51)?.claim).toBe('gesture');
    at(1_100);
    fire('pointerup', { id: 51, x: 400, y: 300 });
    // The finger left behind is still part of the 2-finger sequence, not a lone scrolling finger.
    await until(() => contact(51)?.ended === true);
    expect(contact(52)).toMatchObject({ claim: 'gesture', ended: false });
    fire('pointerup', { id: 52, x: 480, y: 300 });
    await until(() => contact(51)?.ended === true && contact(52)?.ended === true);
    expect(contact(51)?.durationMs).toBe(100);
    expect(contact(52)).toMatchObject({ claim: 'gesture', durationMs: 80 });

    slide(53, 2_000);
    await until(() => contact(53)?.claim === 'scroll');
    expect(contact(53)).toMatchObject({
      type: 'touch',
      x: 400,
      y: 340,
      widthPt: 12,
      heightPt: 12,
      ended: false,
    });
    at(2_100);
    fire('pointerup', { id: 53, x: 400, y: 340, size: 12 });
    await until(() => contact(53)?.ended === true);
    expect(contact(53)).toMatchObject({ claim: 'scroll', durationMs: 100 });
    // Listed until 1.5 s after the lift, then dropped on the next refresh.
    at(3_590);
    await new Promise((resolve) => setTimeout(resolve, 2 * TOUCH_REFRESH_MS));
    expect(contact(53)?.ended).toBe(true);
    expect(contact(51)).toBeUndefined();
    at(3_600);
    await until(() => contact(53) === undefined);

    // A palm-sized contact (> 112 pt relaxed cap outside the pen window, HF4d), a drawing finger,
    // an ignored finger and the pen.
    at(4_000);
    fire('pointerdown', { id: 54, x: 500, y: 500, size: 115 });
    await until(() => contact(54)?.claim === 'palm');
    at(4_100);
    fire('pointerup', { id: 54, x: 500, y: 500, size: 115 });

    await device.set('oneFingerMode', 'draw');
    slide(55, 6_000);
    await until(() => contact(55)?.claim === 'draw');
    at(6_100);
    fire('pointerup', { id: 55, x: 400, y: 340, size: 12 });

    await device.set('oneFingerMode', 'nothing');
    slide(56, 8_000);
    await until(() => contact(56)?.claim === 'ignored');
    at(8_100);
    fire('pointerup', { id: 56, x: 400, y: 340, size: 12 });

    at(10_000);
    fire('pointerdown', { id: 57, x: 400, y: 300, type: 'pen' });
    await until(() => contact(57)?.claim === 'pen');
    expect(contact(57)?.type).toBe('pen');
    at(10_050);
    fire('pointerup', { id: 57, x: 400, y: 300, type: 'pen' });
  });

  it('Reset restores the gesture defaults and announces it', async () => {
    const pad = open();
    await settle(pad.mount(container));
    const { prefs, device } = handle.services;
    prefs.accessor.setGesture('touch.tap2', 'none');
    await device.set('palm.contactSizePt', 112);
    await settle(pad.resetDefaults());
    expect(prefs.accessor.get('gestures')['touch.tap2']).toBe(DEFAULT_GESTURES['touch.tap2']);
    expect(device.get('palm.contactSizePt')).toBe(88);
    expect(announce).toHaveBeenCalledWith(t('settings.resetDone'));
    // The pad engine follows at once.
    multiTap(2, 1_000);
    expect(count('undo2')).toBe(1);
  });

  it('runs the install hook on each mount and its cleanup when the pad goes (B13 seam)', async () => {
    const hold: { emit: (() => void) | null } = { emit: null };
    const cleanups: ReturnType<typeof vi.fn>[] = [];
    const install = vi.fn<TestPadDeps['install']>((registries) => {
      const off = registries.strokeFilters.register('b12.test.hold', (ctx) => {
        hold.emit = () => {
          ctx.emitGesture({ kind: 'holdShape', at: ctx.clock.now() });
        };
        return { onStrokeEnd: () => false };
      });
      const cleanup = vi.fn(off);
      cleanups.push(cleanup);
      return cleanup;
    });
    const pad = open({ install });
    await settle(pad.mount(container));
    expect(install).toHaveBeenCalledTimes(1);
    expect(hold.emit).not.toBeNull();
    hold.emit?.();
    expect(count('holdShape')).toBe(1);

    await settle(pad.clear());
    expect(install).toHaveBeenCalledTimes(2);
    expect(cleanups[0]).toHaveBeenCalledTimes(1);
    expect(count('holdShape')).toBe(0);
    await settle(pad.unmount());
    expect(cleanups[1]).toHaveBeenCalledTimes(1);
    expect(pad.getSnapshot().mounted).toBe(false);
    expect(padHost()).toBeNull();
  });

  it('serialises StrictMode mount, unmount, mount into one pad, and stays down after destroy', async () => {
    const pad = open();
    const first = pad.mount(container);
    const gone = pad.unmount();
    const second = pad.mount(container);
    await settle(Promise.all([first, gone, second]));
    expect(container.querySelectorAll('[data-testid="b12-test-pad-host"]')).toHaveLength(1);
    expect(pad.getSnapshot().mounted).toBe(true);
    // Mounting into the same container again is a no-op.
    const host = padHost();
    await settle(pad.mount(container));
    expect(padHost()).toBe(host);

    const seen = vi.fn();
    pad.subscribe(seen);
    await settle(pad.destroy());
    expect(pad.getSnapshot().mounted).toBe(false);
    expect(padHost()).toBeNull();
    await settle(pad.mount(container));
    expect(padHost()).toBeNull();
    expect(pad.getSnapshot().mounted).toBe(false);
    seen.mockClear();
    pad.setShowTouchDetails(true);
    expect(seen).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });
});
