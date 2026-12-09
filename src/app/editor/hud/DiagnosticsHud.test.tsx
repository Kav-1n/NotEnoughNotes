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
import {
  createDiagnostics,
  type DiagnosticsSnapshot,
  type PenTelemetry,
} from '@/engine/diagnostics/diagnostics';
import { CHIP_KINDS } from '@/engine/gestures/events';
import { resolveInputConfig } from '@/engine/input/config';
import { parseTrace } from '@/engine/traces/trace';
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
  hudFigures,
  type HudFigures,
} from './DiagnosticsHud';
import { installHudHooks } from './e2e';
import { resetTipDispatchers } from './fingerDrawTip';
import { HudOverlay } from './HudOverlay';
import { hudEngine } from './hudEngine';
import { clearHudForced, isHudForced, setHudForcedByHook } from './hudParam';
import { dropHudLaunch, noteHudLaunch } from './launchFlag';
import { openPageDocs, PAGE_DOC_WINDOW } from './limits';
import { exportTrace } from './traceExport';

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

/** A snapshot at every Q1 budget and limit exactly (PRD §7.1; Q1 `P-MOVE`, `P-PAN`, `P-MEM`). */
function snapshotAt(over: Partial<DiagnosticsSnapshot> = {}): DiagnosticsSnapshot {
  return {
    enabled: true,
    rafHz: 120,
    frameMsP50: 8.3,
    frameMsP95: 20,
    frameMsMax: 33.4,
    over20MsCount: 3,
    frameCount: 120,
    cadence: '120Hz',
    moves: 10,
    coalescedPerMove: 2,
    predictedPerMove: 1,
    moveMsP95: 4,
    moveMsMax: 6.2,
    wetMsP95: 1.5,
    pen: null,
    tileMB: 250,
    prediction: { maxSamples: 2, maxMs: 16 },
    ...over,
  };
}

/** Every figure `hudFigures` returns, in the HUD's row order. */
const FIGURE_NAMES = [
  'cadence',
  'frameMs',
  'over20',
  'predict',
  'moveMs',
  'wetMs',
  'tileMB',
  'pageDocs',
] as const satisfies readonly (keyof HudFigures)[];

function flagged(figures: HudFigures): string[] {
  return FIGURE_NAMES.filter((name) => figures[name].alert);
}

describe('[INK-9] hudFigures (Q1 §4)', () => {
  it('shows the histogram, prediction, memory and page-document figures, flagging none at their budgets', () => {
    const figures = hudFigures(snapshotAt(), PAGE_DOC_WINDOW);
    expect(Object.keys(figures)).toEqual([...FIGURE_NAMES]);
    expect(flagged(figures)).toEqual([]);
    expect(figures.cadence.text).toBe(t('hud.hzValue', { value: 120 }));
    expect(figures.frameMs.text).toBe(t('hud.msTriple', { p50: '8.3', p95: '20.0', max: '33.4' }));
    expect(figures.over20.text).toBe(t('hud.ofLimit', { value: 3, limit: 120 }));
    expect(figures.predict.text).toBe(t('hud.predictOn', { samples: 2, ms: 16 }));
    expect(figures.moveMs.text).toBe(t('hud.msPair', { p95: '4.0', max: '6.2' }));
    expect(figures.wetMs.text).toBe(t('settings.msValue', { value: '1.5' }));
    expect(figures.tileMB.text).toBe(
      t('hud.ofLimit', {
        value: t('hud.mbValue', { value: '250.0' }),
        limit: t('hud.mbValue', { value: 250 }),
      }),
    );
    expect(figures.pageDocs.text).toBe(t('hud.ofLimit', { value: 13, limit: 13 }));
  });

  it.each<[string, Partial<DiagnosticsSnapshot>, number, readonly string[]]>([
    [
      'the frame-time p95 (with the frames over 20 ms)',
      { frameMsP95: 20.1 },
      13,
      ['frameMs', 'over20'],
    ],
    ['the move-time p95', { moveMsP95: 4.01 }, 13, ['moveMs']],
    ['the wet-draw p95', { wetMsP95: 1.51 }, 13, ['wetMs']],
    ['the tile memory', { tileMB: 250.1 }, 13, ['tileMB']],
    ['the open page documents', {}, 14, ['pageDocs']],
    [
      'every figure at once',
      { frameMsP95: 25, moveMsP95: 5, wetMsP95: 2, tileMB: 260 },
      20,
      ['frameMs', 'over20', 'moveMs', 'wetMs', 'tileMB', 'pageDocs'],
    ],
  ])('flags %s just past its budget', (_, over, pageDocs, expected) => {
    expect(flagged(hudFigures(snapshotAt(over), pageDocs))).toEqual(expected);
  });

  it('allows a few slow frames while the p95 holds, and names the cadence and prediction states', () => {
    // Frames over 20 ms are counted, but the PRD budget is the p95: 6 of 120 slow frames are not flagged.
    const someSlow = hudFigures(snapshotAt({ over20MsCount: 6, frameMsP95: 19.9 }), 1);
    expect(someSlow.over20).toEqual({
      text: t('hud.ofLimit', { value: 6, limit: 120 }),
      alert: false,
    });
    expect(hudFigures(snapshotAt({ cadence: '60Hz' }), 1).cadence.text).toBe(
      t('hud.hzValue', { value: 60 }),
    );
    expect(hudFigures(snapshotAt({ cadence: null }), 1).cadence.text).toBe('–');
    const predict = (prediction: DiagnosticsSnapshot['prediction']): string =>
      hudFigures(snapshotAt({ prediction }), 1).predict.text;
    expect(predict({ maxSamples: 1, maxMs: 16 })).toBe(t('hud.predictOn', { samples: 1, ms: 16 }));
    expect(predict({ maxSamples: 0, maxMs: 16 })).toBe(t('hud.predictOff'));
    expect(predict({ maxSamples: 2, maxMs: 0 })).toBe(t('hud.predictOff'));
    expect(predict(null)).toBe('–');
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
    /** `PointerEvent.tiltX` / `tiltY` (degrees). */
    readonly tiltX?: number;
    readonly tiltY?: number;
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
      tiltX: c.tiltX ?? 0,
      tiltY: c.tiltY ?? 0,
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
      t('hud.cadence'),
      t('hud.frameTime'),
      t('hud.overBudget'),
      t('hud.moves'),
      t('hud.coalesced'),
      t('hud.predicted'),
      t('hud.prediction'),
      t('hud.moveTime'),
      t('hud.wetTime'),
      t('hud.tiles'),
      t('hud.pageDocs'),
      t('hud.pen'),
    ]);
    expect(Array.from(hud().querySelectorAll('dd'), (dd) => dd.dataset.metric)).toEqual([
      'rafHz',
      'cadence',
      'frameMs',
      'over20',
      'moves',
      'coalesced',
      'predicted',
      'predict',
      'moveMs',
      'wetMs',
      'tileMB',
      'pageDocs',
      'pen',
    ]);
    // Before any frame: no cadence yet, nothing over budget, and the router's default prediction caps.
    const caps = resolveInputConfig({});
    expect(metric('cadence').textContent).toBe('–');
    expect(metric('over20').textContent).toBe(t('hud.ofLimit', { value: 0, limit: 0 }));
    expect(metric('predict').textContent).toBe(
      t('hud.predictOn', { samples: caps.predictionMaxSamples, ms: caps.predictionMaxMs }),
    );
    const runtime = engineRuntime(engine);
    const open = runtime === undefined ? 0 : openPageDocs(runtime.pages);
    expect(open).toBeGreaterThan(0);
    expect(metric('pageDocs').textContent).toBe(
      t('hud.ofLimit', { value: open, limit: PAGE_DOC_WINDOW }),
    );
    expect(hud().querySelectorAll('[data-alert]')).toHaveLength(0);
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

  it("shows the last stylus sample's pose, its real tilt and contact size", async () => {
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
      // Not what altitude and azimuth would give: the HUD shows the browser's own tilt values.
      tiltX: 31.6,
      tiltY: -12.4,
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
    const tilt = t('hud.penTilt', { x: '32', y: '-12' });
    await waitFor(() => {
      handle.frames.step();
      expect(metric('pen').textContent).toBe(
        `${pose}${tilt}${t('hud.contactSize', { w: '1.0', h: '1.0' })}`,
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

  /** A Pencil stroke on the pad from `ms`: down, 3 moves 16 ms apart, up (5 router events). */
  function penStroke(ms: number, id = 51): void {
    const pen: Contact = { id, x: 400, y: 300, type: 'pen', size: 1 };
    act(() => {
      at(ms);
      fire('pointerdown', pen);
      for (let step = 1; step <= 3; step += 1) {
        at(ms + step * 16);
        fire('pointermove', { ...pen, y: 300 + step * 10 });
      }
      at(ms + 4 * 16);
      fire('pointerup', { ...pen, y: 330 });
    });
  }

  it('HudOverlay sets the prediction override only while the HUD shows: ?predict=, then the switch, then the default', async () => {
    const engine = await mountPad();
    const diagnostics = engineRuntime(engine)?.diagnostics;
    if (diagnostics === undefined) throw new Error('no diagnostics');
    const defaults = resolveInputConfig({});
    const samples = (): number | undefined => diagnostics.snapshot().prediction?.maxSamples;

    // Hidden: the default (2 samples), whatever the switch says.
    await act(() => handle.services.device.set('diagnostics.prediction', false));
    renderOverlay(engine);
    expect(diagnostics.predictionOverride).toBeNull();
    expect(samples()).toBe(defaults.predictionMaxSamples);
    expect(defaults.predictionMaxSamples).toBe(2);

    // Shown with the switch off: off, on the router's config and on the HUD's predict line.
    await act(() => handle.services.device.set('diagnostics.hud', true));
    expect(diagnostics.predictionOverride).toBe(0);
    expect(samples()).toBe(0);
    await waitFor(() => {
      expect(metric('predict').textContent).toBe(t('hud.predictOff'));
    });

    // The switch on: the default again.
    await act(() => handle.services.device.set('diagnostics.prediction', true));
    expect(diagnostics.predictionOverride).toBeNull();
    expect(samples()).toBe(2);
    await waitFor(() => {
      expect(metric('predict').textContent).toBe(
        t('hud.predictOn', { samples: 2, ms: defaults.predictionMaxMs }),
      );
    });

    // `?predict=` without `?hud=1` is not noted: the HUD shown by the setting keeps the default.
    cleanup();
    expect(diagnostics.predictionOverride).toBeNull();
    noteHudLaunch({ hash: '', search: '?predict=0' });
    renderOverlay(engine);
    expect(diagnostics.predictionOverride).toBeNull();
    expect(samples()).toBe(2);

    // `?hud=1&predict=1` wins over the switch (off here) for the session.
    cleanup();
    await act(() => handle.services.device.set('diagnostics.hud', false));
    await act(() => handle.services.device.set('diagnostics.prediction', false));
    noteHudLaunch({ hash: '', search: '?hud=1&predict=1' });
    renderOverlay(engine);
    expect(screen.getByTestId('diagnostics-hud')).toBeTruthy();
    expect(diagnostics.predictionOverride).toBe(1);
    expect(samples()).toBe(1);
    await waitFor(() => {
      expect(metric('predict').textContent).toBe(
        t('hud.predictOn', { samples: 1, ms: defaults.predictionMaxMs }),
      );
    });

    // Hiding the HUD drops the session force and `?predict=` with it: the default.
    act(() => {
      clearHudForced();
    });
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();
    expect(diagnostics.predictionOverride).toBeNull();
    expect(samples()).toBe(2);
    dropHudLaunch();
    expect(errors).not.toHaveBeenCalled();
  });

  it('keeps strokes in the trace ring only while the HUD shows, and Export ink trace downloads them', async () => {
    const engine = await mountPad();
    const trace = engineRuntime(engine)?.trace;
    renderOverlay(engine);
    // Registered for Settings with every editor, shown or not.
    expect(hudEngine()?.trace).toBe(trace);

    penStroke(1_000);
    expect(trace?.ringSize).toBe(0);

    await act(() => handle.services.device.set('diagnostics.hud', true));
    penStroke(2_000);
    expect(trace?.ringSize).toBe(5);
    const saveFile = vi.fn((_blob: Blob, _name: string) => Promise.resolve());
    await exportTrace({ saveFile }, handle.clock.now());
    const [blob] = saveFile.mock.calls[0] ?? [];
    if (blob === undefined) throw new Error('nothing saved');
    const saved = parseTrace(JSON.parse(await blob.text()));
    expect(saved.events.map((e) => e.kind)).toEqual(['down', 'move', 'move', 'move', 'up']);
    expect(saved.events[0]).toMatchObject({ pointerType: 'pen', pointerId: 51, t: 0 });
    expect(saved.events.at(-1)?.t).toBe(64);

    // Hiding the HUD turns diagnostics off and drops the ring (R8).
    await act(() => handle.services.device.set('diagnostics.hud', false));
    expect(trace?.ringSize).toBe(0);
    expect(trace?.recent().events).toEqual([]);
    cleanup();
    expect(hudEngine()).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it("window.__nen.hud reads the mounted editor's diagnostics and drives its trace ring", async () => {
    vi.stubGlobal('__nen', {});
    const uninstall = installHudHooks();
    const hooks = window.__nen?.hud;
    // No editor: nothing to read or drive.
    expect(hooks?.diagnostics()).toBeNull();
    expect(hooks?.setDiagnostics(true)).toBe(false);
    expect(hooks?.resetDiagnostics()).toBe(false);
    expect(hooks?.trace()).toBeNull();
    expect(hooks?.setTraceRing(false)).toBe(false);

    const engine = await mountPad();
    const runtime = engineRuntime(engine);
    if (runtime === undefined) throw new Error('no runtime');
    renderOverlay(engine);
    expect(hooks?.diagnostics()).toMatchObject({
      enabled: false,
      pageDocs: openPageDocs(runtime.pages),
      tileBytes: runtime.tileBytes(),
      ringSize: 0,
    });

    // Diagnostics on with the HUD hidden (P-MOVE's runs without the panel): counters and the ring record.
    expect(hooks?.setDiagnostics(true)).toBe(true);
    expect(screen.queryByTestId('diagnostics-hud')).toBeNull();
    penStroke(1_000);
    expect(hooks?.diagnostics()).toMatchObject({ enabled: true, moves: 3, ringSize: 5 });
    expect(hooks?.trace()?.events.map((e) => e.kind)).toEqual([
      'down',
      'move',
      'move',
      'move',
      'up',
    ]);
    expect(hooks?.resetDiagnostics()).toBe(true);
    expect(hooks?.diagnostics()?.moves).toBe(0);

    // The ring off (the A/B's off rounds) drops what it held and records nothing until it is back on.
    expect(hooks?.setTraceRing(false)).toBe(true);
    expect(hooks?.diagnostics()?.ringSize).toBe(0);
    penStroke(2_000);
    expect(hooks?.diagnostics()).toMatchObject({ moves: 3, ringSize: 0 });
    expect(hooks?.setTraceRing(true)).toBe(true);
    penStroke(3_000);
    expect(hooks?.diagnostics()?.ringSize).toBe(5);

    // Diagnostics off drop the ring with them.
    expect(hooks?.setDiagnostics(false)).toBe(true);
    expect(hooks?.diagnostics()).toMatchObject({ enabled: false, ringSize: 0 });
    uninstall();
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
