/**
 * The INK-9 diagnostics HUD and its editor overlay (B12 items 2 and 8; ADR-0006 §10) on a real engine: the Test Pad
 * session composes the editor's router, palm shield, recogniser and scribble filter over `createTestServices`, and its
 * install hook adds the fixture pen (`src/test/fixturePen.ts`, standing in for B3's pens, which B13 installs) and hands
 * over the engine. DOM pointer events drive it; no module mocks.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import { createDiagnostics, type PenTelemetry } from '@/engine/diagnostics/diagnostics';
import { CHIP_KINDS } from '@/engine/gestures/events';
import { installFixturePen } from '@/test/fixturePen';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { t } from '@/ui/strings';
import { createTestPadSession, type TestPadSession } from '../../keyboard/testPad';
import { type AppServices, ServicesProvider } from '../../services';
import { getActiveToast, resetToasts } from '../../status/toasts';
import {
  CHIP_LABEL_KEYS,
  CLAIM_LABEL_KEYS,
  createHudMetrics,
  DiagnosticsHud,
  gestureLabel,
} from './DiagnosticsHud';
import { installHudHooks } from './e2e';
import { resetTipDispatchers } from './fingerDrawTip';
import { HudOverlay } from './HudOverlay';
import { clearHudForced, isHudForced, setHudForcedByHook } from './hudParam';

describe('[INK-9] createHudMetrics', () => {
  it('keeps one snapshot until B1b publishes, and remembers the last stylus sample', () => {
    let now = 0;
    const diagnostics = createDiagnostics({
      now: () => now,
      requestFrame: () => 1,
      cancelFrame: () => undefined,
      tileBytes: () => 3 * 1024 * 1024,
    });
    const metrics = createHudMetrics(diagnostics);
    const first = metrics.getSnapshot();
    expect(metrics.getSnapshot()).toBe(first);
    expect(first).toMatchObject({ pen: null, snap: { moves: 0, tileMB: 3 } });

    const changed = vi.fn();
    const off = metrics.subscribe(changed);
    diagnostics.setEnabled(true);
    expect(changed).toHaveBeenCalledTimes(1);

    const pen: PenTelemetry = {
      pointerType: 'pen',
      pressure: 0.5,
      tiltX: 0,
      tiltY: 0,
      altitude: 1,
      azimuth: 2,
      twist: 0,
      widthPx: 1,
      heightPx: 1,
    };
    diagnostics.recordPen(pen);
    const withPen = metrics.getSnapshot();
    expect(withPen).not.toBe(first);
    expect(withPen.pen).toBe(pen);

    // A finger or a mouse is B1b's latest sample, but not the pen pose the HUD shows.
    for (const pointerType of ['touch', 'mouse']) {
      diagnostics.recordPen({ ...pen, pointerType, widthPx: 20, heightPx: 20 });
      const next = metrics.getSnapshot();
      expect(next.snap.pen?.pointerType).toBe(pointerType);
      expect(next.pen).toBe(pen);
    }

    off();
    now = 1_000;
    diagnostics.recordMove(2, 3, 1);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(metrics.getSnapshot().snap).toMatchObject({
      moves: 1,
      coalescedPerMove: 3,
      predictedPerMove: 1,
    });
    diagnostics.destroy();
  });
});

describe('[INK-9][GEST-1] gestureLabel', () => {
  it('names a chip gesture by its Test Pad label and any other gesture by its engine kind', () => {
    expect(Object.keys(CHIP_LABEL_KEYS)).toEqual([...CHIP_KINDS]);
    for (const kind of CHIP_KINDS)
      expect(gestureLabel({ kind, at: 0 })).toBe(t(CHIP_LABEL_KEYS[kind]));
    expect(gestureLabel({ kind: 'pinch', at: 0 })).toBe('pinch');
    expect(Object.keys(CLAIM_LABEL_KEYS).sort()).toEqual([
      'draw',
      'gesture',
      'ignored',
      'palm',
      'pen',
      'scroll',
    ]);
  });
});

describe('[INK-9] installHudHooks (J13)', () => {
  afterEach(() => {
    clearHudForced();
  });

  it('leaves a newer hook in place, and installs nothing without the e2e hooks object', () => {
    vi.stubGlobal('__nen', {});
    const first = installHudHooks();
    const second = installHudHooks();
    const latest = window.__nen?.hud;
    expect(latest).toBeDefined();
    first();
    expect(window.__nen?.hud).toBe(latest);
    second();
    expect(window.__nen?.hud).toBeUndefined();

    vi.stubGlobal('__nen', undefined);
    const none = installHudHooks();
    expect(window.__nen).toBeUndefined();
    setHudForcedByHook(true);
    none();
    expect(isHudForced()).toBe(false);
  });
});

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

describe('[INK-9] on a real engine', () => {
  let handle: TestServicesHandle;
  let container: HTMLDivElement;
  let pad: TestPadSession | null = null;
  let errors: ReturnType<typeof vi.spyOn>;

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
    cleanup();
    if (pad !== null) await settle(pad.destroy());
    pad = null;
    container.remove();
    clearHudForced();
    resetToasts();
    resetTipDispatchers();
    await handle.dispose();
  });

  /** Lets engine frames and store notifications run until `done` holds. */
  async function until(done: () => boolean): Promise<void> {
    for (let i = 0; i < 200 && !done(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      handle.frames.step();
    }
    expect(done()).toBe(true);
  }

  /** Awaits a pad call while engine frames and scheduler steps run (the first draw needs both). */
  async function settle<T>(work: Promise<T>): Promise<T> {
    let settled = false;
    const tracked = work.finally(() => {
      settled = true;
    });
    tracked.catch(() => undefined);
    await until(() => settled);
    return tracked;
  }

  /** Mounts a Test Pad with the fixture pen and returns its engine. */
  async function mountPad(): Promise<Engine> {
    const captured: { engine: Engine | null } = { engine: null };
    pad = createTestPadSession({
      services: handle.services,
      announce: () => undefined,
      install: (registries) => {
        const offPen = installFixturePen(registries);
        const offProbe = registries.extensions.register('b12.hudTest', (ctx) => {
          captured.engine = ctx.engine;
          return { destroy: () => undefined };
        });
        return () => {
          offProbe();
          offPen();
        };
      },
    });
    await settle(pad.mount(container));
    if (captured.engine === null) throw new Error('the pad engine did not start');
    return captured.engine;
  }

  function hud(): HTMLElement {
    return screen.getByRole('region', { name: t('hud.title') });
  }

  function metric(name: string): HTMLElement {
    const el = hud().querySelector<HTMLElement>(`[data-metric="${name}"]`);
    if (el === null) throw new Error(`no ${name} metric`);
    return el;
  }

  function renderOverlay(engine: Engine): void {
    render(
      <ServicesProvider services={handle.services as unknown as AppServices}>
        <HudOverlay engine={engine} notebookId="nb-hud" widthClass="regular" hand="right" />
      </ServicesProvider>,
    );
  }

  interface Contact {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly type?: 'touch' | 'pen';
    readonly size?: number;
    /** Apple Pencil angles (radians), as Safari reports them. */
    readonly altitude?: number;
    readonly azimuth?: number;
  }

  /** Moves the services clock (the shield's, the recogniser's and here the tracker's time base) to `ms`. */
  function at(ms: number): void {
    const now = handle.clock.monotonic();
    if (ms > now) handle.clock.advance(ms - now);
  }

  /** A DOM pointer event on the pad's viewport, stamped with the services clock. */
  function fire(type: 'pointerdown' | 'pointermove' | 'pointerup', c: Contact): void {
    const viewport = container.querySelector('.viewport');
    if (viewport === null) throw new Error('the pad has no viewport');
    const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
    const lifted = type === 'pointerup';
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
      ...(c.altitude === undefined ? {} : { altitudeAngle: c.altitude }),
      ...(c.azimuth === undefined ? {} : { azimuthAngle: c.azimuth }),
    };
    for (const [key, value] of Object.entries(props))
      Object.defineProperty(event, key, { value, configurable: true });
    viewport.dispatchEvent(event);
  }

  it('shows B1b counters in the top corner away from the writing hand, recording only while shown', async () => {
    const engine = await mountPad();
    const diagnostics = engineRuntime(engine)?.diagnostics;
    expect(diagnostics?.enabled).toBe(false);

    const view = render(<DiagnosticsHud engine={engine} hand="right" />);
    expect(hud().dataset.testid).toBe('diagnostics-hud');
    expect(hud().dataset.side).toBe('start');
    expect(within(hud()).getByRole('heading', { level: 2 }).textContent).toBe(t('hud.title'));
    expect(diagnostics?.enabled).toBe(true);
    expect(Array.from(hud().querySelectorAll('dt'), (dt) => dt.textContent)).toEqual([
      t('hud.frameRate'),
      t('hud.moves'),
      t('hud.coalesced'),
      t('hud.predicted'),
      t('hud.moveTime'),
      t('hud.wetTime'),
      t('hud.tiles'),
      t('hud.pen'),
    ]);
    expect(Array.from(hud().querySelectorAll('dd'), (dd) => dd.dataset.metric)).toEqual([
      'rafHz',
      'moves',
      'coalesced',
      'predicted',
      'moveMs',
      'wetMs',
      'tileMB',
      'pen',
    ]);
    expect(metric('moves').textContent).toBe('0');
    expect(metric('pen').textContent).toBe(t('hud.noPen'));
    // No touch details until a contact or a gesture.
    expect(within(hud()).queryByRole('heading', { level: 3 })).toBeNull();

    view.rerender(<DiagnosticsHud engine={engine} hand="left" />);
    expect(hud().dataset.side).toBe('end');
    view.unmount();
    expect(diagnostics?.enabled).toBe(false);

    // A HUD leaves recording on when something else had turned it on.
    diagnostics?.setEnabled(true);
    render(<DiagnosticsHud engine={engine} hand="right" />).unmount();
    expect(diagnostics?.enabled).toBe(true);
    diagnostics?.setEnabled(false);
    expect(errors).not.toHaveBeenCalled();
  });

  it("shows the last stylus sample's pose and contact size", async () => {
    const engine = await mountPad();
    render(<DiagnosticsHud engine={engine} hand="right" />);
    const pen: Contact = {
      id: 41,
      x: 400,
      y: 300,
      type: 'pen',
      size: 1,
      altitude: Math.PI / 4,
      azimuth: Math.PI / 2,
    };
    act(() => {
      at(1_000);
      fire('pointerdown', pen);
      for (let step = 1; step <= 3; step += 1) {
        at(1_000 + step * 16);
        fire('pointermove', { ...pen, y: 300 + step * 10 });
      }
      // Past B1b's 250 ms publish interval: the next frame publishes.
      at(1_400);
    });
    const pose = t('hud.penPose', { pressure: '0.50', altitude: '45', azimuth: '90', twist: '0' });
    await waitFor(() => {
      handle.frames.step();
      expect(metric('pen').textContent).toBe(
        `${pose}${t('hud.contactSize', { w: '1.0', h: '1.0' })}`,
      );
    });
    expect(Number(metric('moves').textContent)).toBeGreaterThan(0);
    act(() => {
      at(1_450);
      fire('pointerup', { ...pen, y: 330 });
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it('lists each canvas contact with its claim, size and time, rings it, and names the last gesture', async () => {
    // The tracker's clock is `performance.now()`, the base of `PointerEvent.timeStamp`: here the services clock.
    vi.spyOn(performance, 'now').mockImplementation(() => handle.clock.monotonic());
    const engine = await mountPad();
    render(<DiagnosticsHud engine={engine} hand="right" />);

    // A 2-finger tap (ADR-0006 §3): down 20 ms apart, each lifted 100 ms after its down.
    act(() => {
      at(1_000);
      fire('pointerdown', { id: 11, x: 300, y: 300 });
      at(1_020);
      fire('pointerdown', { id: 12, x: 380, y: 300 });
      at(1_100);
      fire('pointerup', { id: 11, x: 300, y: 300 });
      at(1_120);
      fire('pointerup', { id: 12, x: 380, y: 300 });
    });
    await waitFor(() => {
      handle.frames.step();
      expect(metric('lastGesture').textContent).toBe(
        t('hud.lastGesture', { gesture: t('settings.chipUndo2') }),
      );
    });
    expect(within(hud()).getByRole('heading', { level: 3 }).textContent).toBe(
      t('hud.touchDetails'),
    );
    const rows = within(hud()).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(
      [11, 12].map((id) =>
        t('hud.touchRow', {
          type: 'touch',
          id,
          claim: t('hud.claimGesture'),
          size: t('hud.contactSize', { w: '10.0', h: '10.0' }),
          duration: 100,
        }),
      ),
    );
    expect(rows.map((row) => [row.dataset.claim, row.dataset.ended])).toEqual([
      ['gesture', 'true'],
      ['gesture', 'true'],
    ]);
    // A ring under each contact, never smaller than 14 pt, in a layer hidden from assistive technology.
    const rings = Array.from(document.querySelectorAll<HTMLElement>('span[data-claim]'));
    expect(rings.map((ring) => [ring.style.left, ring.style.top, ring.style.width])).toEqual([
      ['300px', '300px', '14px'],
      ['380px', '300px', '14px'],
    ]);
    expect(rings[0]?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('HudOverlay shows the HUD while the device setting or a session force asks for it', async () => {
    const engine = await mountPad();
    renderOverlay(engine);
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();

    await act(() => handle.services.device.set('diagnostics.hud', true));
    expect(hud().dataset.side).toBe('start');
    await act(() => handle.services.device.set('diagnostics.hud', false));
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();

    // `?hud=1` and the e2e hook force it for the session without writing the setting.
    act(() => {
      setHudForcedByHook(true);
    });
    expect(screen.getByTestId('diagnostics-hud')).toBeTruthy();
    act(() => {
      clearHudForced();
    });
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();
    expect(handle.services.device.get('diagnostics.hud')).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });

  it('HudOverlay offers the finger-draw tip after a real 1-finger drag with an ink tool active', async () => {
    const engine = await mountPad();
    renderOverlay(engine);
    act(() => {
      at(3_000);
      fire('pointerdown', { id: 21, x: 400, y: 300 });
      for (let step = 1; step <= 8; step += 1) {
        at(3_000 + step * 16);
        fire('pointermove', { id: 21, x: 400, y: 300 + step * 15 });
      }
      at(3_000 + 9 * 16);
      fire('pointerup', { id: 21, x: 400, y: 420 });
    });
    await waitFor(() => {
      handle.frames.step();
      expect(getActiveToast()?.message).toBe(t('onboarding.tipFingerDraw'));
    });
    expect(getActiveToast()?.action?.label).toBe(t('settings.oneFingerDraw'));
    expect(handle.services.device.get('palm.fingerDrawTipShown')).toBe(true);
    expect(errors).not.toHaveBeenCalled();
  });

  it('window.__nen.hud forces the HUD without writing the setting, and goes away with its cleanup', async () => {
    vi.stubGlobal('__nen', {});
    const engine = await mountPad();
    const uninstall = installHudHooks();
    const hooks = window.__nen?.hud;
    renderOverlay(engine);
    expect(hooks?.visible()).toBe(false);

    act(() => {
      hooks?.setVisible(true);
    });
    expect(isHudForced()).toBe(true);
    expect(hooks?.visible()).toBe(true);
    act(() => {
      hooks?.setVisible(false);
    });
    expect(hooks?.visible()).toBe(false);

    act(() => {
      hooks?.setVisible(true);
    });
    act(() => {
      uninstall();
    });
    expect(isHudForced()).toBe(false);
    expect(window.__nen?.hud).toBeUndefined();
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();
    expect(handle.services.device.get('diagnostics.hud')).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });
});
