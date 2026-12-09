/**
 * Q1 `@perf` in-page drivers (ADR-0007 §9, Q1 spec §1). `installDrivers` puts `window.__q1` into the page once per
 * navigation; the spec then calls one driver per `page.evaluate`, so a whole stroke, gesture or scroll runs in the page
 * with real time between its events and no Playwright round trip inside the measurement.
 *
 * - `strokes`: Apple Pencil strokes on the editor viewport, one `pointermove` per `gapMs`, timing each dispatch. It can
 *   check the wet canvas right after each move (same task, so before the next frame: P-WET), count layout reads by
 *   phase (P-MOVE's 0 layout reads) and read the engine's own move and wet-draw p95 per stroke.
 * - `ringRounds`: the trace ring A/B (HUD on, ring on against ring off in alternating rounds).
 * - `gesture`: a two-finger pan or pinch, one move per animation frame, recording frame intervals and the settle time:
 *   fingers up → the visible page area fully covered by tiles drawn at the camera's settled scale (the tile manager
 *   swaps a re-rendered generation in whole, so a pinch settles when the new one is placed). The camera is read from
 *   the world layer's transform, which the engine sets every frame (`snapshot('viewport')` only refreshes 120 ms after
 *   the camera stops). The next gesture starts only after `quietMs` without a camera change or tile mutation. It also
 *   records the main-thread time of each gesture frame (frame start to the first task after it) and the tile canvases
 *   the compositor draws, which separate the app's frame cost from the environment's.
 * - `scroll`: wheel scrolling, one event per frame, sampling tile pool bytes and open page docs every frame (P-MEM),
 *   until the camera stops moving (the end of the document). Each sample says whether the camera was at rest; once
 *   the camera has rested for 400 ms the run reads the open docs and visible pages once more (`end`).
 * - `idleFrames`: animation-frame intervals and main-thread time with no input, once tiles are quiet (the
 *   environment's frame floor).
 * - `openTimed`: Library → editor through the hash, until the first ink tile is placed (P-OPEN).
 *
 * During gesture frames the camera and page geometry come from inline styles (no layout reads), so the drivers add no
 * forced layout there; `coverage()` reads page and tile rectangles with `getBoundingClientRect()` only after the lift.
 *
 * The install function is serialised into the page, so it is self-contained: no imports or module values (types are
 * erased). The e2e project has no DOM lib, hence the minimal browser shapes below.
 */
import type { Page } from '../support/test.ts';

interface ClientBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface DriverElement {
  getBoundingClientRect(): ClientBox;
  dispatchEvent(event: unknown): boolean;
}

interface DriverCanvas extends DriverElement {
  readonly width: number;
  readonly height: number;
  getContext(kind: '2d'): {
    getImageData(x: number, y: number, w: number, h: number): { readonly data: ArrayLike<number> };
  } | null;
}

/** `window.__nen.hud.diagnostics()` (`src/app/editor/hud/e2e.ts`): the fields the perf spec reads. */
export interface HudDiagnostics {
  readonly enabled: boolean;
  readonly rafHz: number;
  readonly frameMsP50: number;
  readonly frameMsP95: number;
  readonly frameMsMax: number;
  readonly over20MsCount: number;
  readonly frameCount: number;
  readonly moves: number;
  readonly coalescedPerMove: number;
  readonly predictedPerMove: number;
  readonly moveMsP95: number;
  readonly moveMsMax: number;
  readonly wetMsP95: number;
  readonly tileMB: number;
  readonly pageDocs: number;
  readonly tileBytes: number;
  readonly ringSize: number;
}

/** `window.__nen.hud` (B12 item 8 and Q1). */
export interface DriverHud {
  setVisible(on: boolean): void;
  visible(): boolean;
  diagnostics(): HudDiagnostics | null;
  setDiagnostics(on: boolean): boolean;
  resetDiagnostics(): boolean;
  trace(): { readonly events: readonly unknown[] } | null;
  setTraceRing(on: boolean): boolean;
}

interface MutationLike {
  readonly addedNodes: Iterable<{ readonly nodeName: string }>;
  readonly removedNodes: Iterable<{ readonly nodeName: string }>;
}

/** An element positioned by inline styles (the world layer, a page, a tile canvas: `src/engine/core/dom.ts`). */
interface StyledElement {
  readonly style: {
    readonly transform: string;
    readonly left: string;
    readonly top: string;
    readonly width: string;
    readonly height: string;
  };
  getBoundingClientRect(): ClientBox;
  querySelectorAll(selector: string): Iterable<StyledCanvas>;
}

interface StyledCanvas extends StyledElement {
  /** Backing store size in device pixels. */
  readonly width: number;
  readonly height: number;
}

interface DriverWindow {
  readonly devicePixelRatio: number;
  readonly document: {
    querySelector(selector: string): unknown;
    querySelectorAll(selector: string): Iterable<StyledElement>;
  };
  readonly location: { hash: string };
  readonly PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
  readonly WheelEvent: new (type: string, init: Record<string, unknown>) => unknown;
  readonly MutationObserver: new (callback: (records: readonly MutationLike[]) => void) => {
    observe(target: unknown, options: Record<string, boolean>): void;
    disconnect(): void;
  };
  readonly MessageChannel: new () => {
    readonly port1: { onmessage: (() => void) | null; close(): void };
    readonly port2: { postMessage(message: unknown): void; close(): void };
  };
  requestAnimationFrame(callback: (time: number) => void): number;
  readonly __nen: {
    readonly hud?: DriverHud;
  };
  __q1?: Q1Driver;
}

export interface StrokePlan {
  /** Untimed strokes first (JIT, caches, the stroke builder's pools). */
  readonly warmups: number;
  /** Timed strokes. */
  readonly strokes: number;
  /** `pointermove`s per stroke. */
  readonly moves: number;
  /** CSS px between moves (left to right). */
  readonly stepPx: number;
  /** Real time between moves. */
  readonly gapMs: number;
  /** Reads the wet canvas right after each timed move (from the third on). */
  readonly wetCheck: boolean;
  /** Counts layout reads (getBoundingClientRect, offset*, client*, scroll*, getComputedStyle, …) by phase. */
  readonly layoutSpy: boolean;
  /** Resets the diagnostics before each timed stroke and reads them after it (needs diagnostics on). */
  readonly diagnostics: boolean;
}

export interface StrokeDiagnostics {
  readonly moveMsP95: number;
  readonly moveMsMax: number;
  readonly wetMsP95: number;
  readonly coalescedPerMove: number;
  readonly moves: number;
}

export interface StrokeRun {
  /** `dispatchEvent` time of every timed move, in order. */
  readonly dispatchMs: readonly number[];
  /** Per timed stroke: moves checked, moves with ink at the new segment, moves that changed the wet canvas. */
  readonly wet: readonly {
    readonly checked: number;
    readonly inked: number;
    readonly changed: number;
  }[];
  readonly perStroke: readonly StrokeDiagnostics[];
  /** Per timed stroke, when `layoutSpy`: layout reads inside move dispatches, down/up dispatches and between moves. */
  readonly layout: readonly {
    readonly move: number;
    readonly downUp: number;
    readonly between: number;
    readonly names: string;
  }[];
}

export interface RingPlan {
  readonly warmupRounds: number;
  /** Timed rounds per arm (ring off, ring on), alternating. */
  readonly rounds: number;
  readonly moves: number;
  readonly stepPx: number;
  readonly gapMs: number;
}

export interface RingRun {
  /** The engine's move-time p95 per round. */
  readonly onP95: readonly number[];
  readonly offP95: readonly number[];
  /** Mean dispatch time per round. */
  readonly onDispatch: readonly number[];
  readonly offDispatch: readonly number[];
  /** Events the ring held after the last ring-on round. */
  readonly ringSize: number;
}

export interface GesturePlan {
  readonly kind: 'pan' | 'pinch';
  /** Animation frames between the fingers' down and up (one move per frame). */
  readonly frames: number;
  /** +1 pans down or spreads (zoom in); -1 pans up or pinches (zoom out). */
  readonly direction: 1 | -1;
  /** Pan travel, or the finger distance change of a pinch, in CSS px. */
  readonly travelPx: number;
  /** Gesture centre, as fractions of the viewport. */
  readonly at: { readonly x: number; readonly y: number };
  /** Quiet time (no camera change, no tile mutation) after the settle before the driver returns. */
  readonly quietMs: number;
  readonly maxSettleMs: number;
}

export interface GestureRun {
  /** Intervals between the gesture's animation frames, ms. */
  readonly intervals: readonly number[];
  /**
   * Fingers up → the visible page area covered by tiles at the settled scale, with no camera change after it, ms
   * (`maxSettleMs` or more when `timedOut`).
   */
  readonly settleMs: number;
  /** Fingers up → the last tile canvas placed or removed, prefetch included (0 when none), ms: an upper bound. */
  readonly allTilesMs: number;
  readonly timedOut: boolean;
  readonly tileMutations: number;
  /** At the end: placed tiles not at the settled scale, and visible page area (CSS px²) without a tile at it. */
  readonly staleTiles: number;
  readonly uncoveredPx: number;
  /** The camera after the gesture, from the world transform (the spec checks that pans and pinches moved it). */
  readonly zoom: number;
  readonly topPt: number;
  /**
   * Main-thread time per gesture frame, ms: the frame's timestamp to the first task after it, so the animation-frame
   * callbacks (the engine's frame and the driver's two moves), style, layout, paint and the commit.
   */
  readonly busyMs: readonly number[];
  /** Tile canvases on the pages when the fingers went down, and their backing stores in device megapixels. */
  readonly tileCanvases: number;
  readonly tileMpx: number;
}

export interface IdlePlan {
  readonly frames: number;
  /** Waits for this long without a tile mutation first (at most `maxWaitMs`). */
  readonly quietMs: number;
  readonly maxWaitMs: number;
}

export interface IdleRun {
  readonly intervals: readonly number[];
  /** Tile canvases placed or removed during the measured frames (0 expected). */
  readonly tileMutations: number;
  /** Main-thread time per frame, as `GestureRun.busyMs`. */
  readonly busyMs: readonly number[];
}

export interface ScrollPlan {
  /** Wheel `deltaY` per frame (sign gives the direction). */
  readonly deltaPx: number;
  /** Scrolls this many frames, then pauses `pauseMs` (still sampling) so tiles draw. */
  readonly pauseEvery: number;
  readonly pauseMs: number;
  readonly maxFrames: number;
}

export interface ScrollRun {
  readonly tileBytes: readonly number[];
  readonly pageDocs: readonly number[];
  /**
   * Pages on screen at each sample, by the engine's rule (`layout.rangeForRows`: a page touching an edge counts); the
   * engine keeps their docs open ± `OPEN_PAGES`.
   */
  readonly visiblePages: readonly number[];
  /** Per sample: the camera had not moved for 150 ms, so the engine's page window had caught up. */
  readonly atRest: readonly boolean[];
  readonly frames: number;
  /** World y at the viewport's top when the scroll ended (from the world transform), pt. */
  readonly topPt: number;
  /** Read once the camera had rested for `restMs` (400 ms or more; less only if it never rested within 5 s). */
  readonly end: {
    readonly pageDocs: number;
    readonly visiblePages: number;
    readonly restMs: number;
  };
}

export interface Q1Driver {
  strokes(plan: StrokePlan): Promise<StrokeRun>;
  ringRounds(plan: RingPlan): Promise<RingRun>;
  gesture(plan: GesturePlan): Promise<GestureRun>;
  scroll(plan: ScrollPlan): Promise<ScrollRun>;
  idleFrames(plan: IdlePlan): Promise<IdleRun>;
  openTimed(notebookId: string, timeoutMs: number): Promise<number>;
}

/** Installs `window.__q1` (see the file comment). Call after every full navigation. */
export async function installDrivers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = globalThis as unknown as DriverWindow;
    const sleep = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      });
    const frame = (): Promise<number> =>
      new Promise((resolve) => {
        w.requestAnimationFrame(resolve);
      });
    const viewportEl = (): DriverElement => {
      const el = w.document.querySelector('.viewport') as DriverElement | null;
      if (el === null) throw new Error('No editor viewport');
      return el;
    };
    const hud = (): DriverHud => {
      const value = w.__nen.hud;
      if (value === undefined) throw new Error('No __nen.hud');
      return value;
    };
    const pen = (type: string, x: number, y: number, buttons: number): unknown =>
      new w.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 41,
        pointerType: 'pen',
        isPrimary: true,
        clientX: x,
        clientY: y,
        pressure: buttons > 0 ? 0.5 : 0,
        tiltX: 12,
        tiltY: -8,
        width: 0.5,
        height: 0.5,
        button: type === 'pointermove' ? -1 : 0,
        buttons,
      });
    const touch = (
      type: string,
      pointerId: number,
      x: number,
      y: number,
      buttons: number,
    ): unknown =>
      new w.PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId,
        pointerType: 'touch',
        isPrimary: pointerId === 101,
        clientX: x,
        clientY: y,
        width: 22,
        height: 22,
        pressure: buttons > 0 ? 0.5 : 0,
        button: type === 'pointermove' ? -1 : 0,
        buttons,
      });

    /** Wraps the layout-reading DOM APIs; `phase` decides which counter a read goes to. */
    const layoutSpy = () => {
      const counts = { move: 0, downUp: 0, between: 0 };
      const names = new Map<string, number>();
      let phase: 'off' | 'move' | 'downUp' | 'between' = 'off';
      const restore: (() => void)[] = [];
      const hit = (name: string): void => {
        if (phase === 'off') return;
        counts[phase] += 1;
        if (phase === 'move') names.set(name, (names.get(name) ?? 0) + 1);
      };
      const proto = (ctor: string): object | undefined =>
        (Reflect.get(globalThis, ctor) as { readonly prototype?: object } | undefined)?.prototype;
      const wrapMethod = (owner: object | undefined, name: string): void => {
        if (owner === undefined) return;
        const original: unknown = Reflect.get(owner, name);
        if (typeof original !== 'function') return;
        const fn = original as (...args: unknown[]) => unknown;
        Reflect.set(owner, name, function (this: unknown, ...args: unknown[]): unknown {
          hit(name);
          return fn.apply(this, args);
        });
        restore.push(() => {
          Reflect.set(owner, name, fn);
        });
      };
      const wrapGetter = (owner: object | undefined, name: string): void => {
        if (owner === undefined) return;
        const desc = Object.getOwnPropertyDescriptor(owner, name);
        if (desc?.get === undefined || desc.configurable !== true) return;
        const original: PropertyDescriptor = desc;
        Object.defineProperty(owner, name, {
          ...desc,
          get(this: unknown): unknown {
            hit(name);
            return (original.get as () => unknown).call(this);
          },
        });
        restore.push(() => {
          Object.defineProperty(owner, name, original);
        });
      };
      // The reads that force style or layout (the usual "what forces layout" list), on every engine.
      for (const name of ['getBoundingClientRect', 'getClientRects', 'scrollIntoView', 'focus']) {
        wrapMethod(proto('Element'), name);
      }
      for (const name of [
        'clientWidth',
        'clientHeight',
        'clientTop',
        'clientLeft',
        'scrollWidth',
        'scrollHeight',
        'scrollTop',
        'scrollLeft',
      ]) {
        wrapGetter(proto('Element'), name);
      }
      for (const name of [
        'offsetWidth',
        'offsetHeight',
        'offsetTop',
        'offsetLeft',
        'offsetParent',
        'innerText',
      ]) {
        wrapGetter(proto('HTMLElement'), name);
      }
      wrapMethod(proto('HTMLElement'), 'focus');
      for (const name of ['elementFromPoint', 'elementsFromPoint']) {
        wrapMethod(proto('Document'), name);
      }
      wrapMethod(globalThis, 'getComputedStyle');
      for (const name of ['innerWidth', 'innerHeight', 'scrollX', 'scrollY']) {
        wrapGetter(globalThis, name);
        wrapGetter(proto('Window'), name);
      }
      return {
        set(next: 'off' | 'move' | 'downUp' | 'between'): void {
          phase = next;
        },
        take(): { move: number; downUp: number; between: number; names: string } {
          const out = {
            ...counts,
            names: [...names].map(([name, n]) => `${name}×${String(n)}`).join(' '),
          };
          counts.move = 0;
          counts.downUp = 0;
          counts.between = 0;
          names.clear();
          return out;
        },
        restore(): void {
          phase = 'off';
          for (const undo of restore.reverse()) undo();
        },
      };
    };

    const px = (value: string): number => Number.parseFloat(value);

    /** The camera from the world layer's transform, `translate(xpx, ypx) scale(z)`, which the engine sets each frame. */
    const camera = (): {
      readonly key: string;
      readonly tx: number;
      readonly ty: number;
      readonly zoom: number;
    } => {
      const world = w.document.querySelector('.viewport .world') as StyledElement | null;
      const key = world?.style.transform ?? '';
      const match =
        /translate\(\s*([^,)]+?)px(?:\s*,\s*([^)]+?)px)?\s*\)\s*scale\(\s*([^)]+?)\s*\)/.exec(key);
      if (match === null) return { key, tx: 0, ty: 0, zoom: NaN };
      return { key, tx: px(match[1] ?? '0'), ty: px(match[2] ?? '0'), zoom: px(match[3] ?? '') };
    };

    /**
     * On-screen tiles whose render scale is not the settled one (`camera.zoom × dpr`), and the visible page area
     * (CSS px²) that no current tile covers. Page and tile rectangles come from `getBoundingClientRect()` (which
     * includes `.world`, `.page` and `canvas.tile` CSS transforms); a tile is current when
     * `tile.width / (rect.width × dpr)` is within 1 % of 1. Off-screen tiles (prefetch) do not count: the settle is
     * about what the user sees.
     */
    const coverage = (box: ClientBox): { staleTiles: number; uncoveredPx: number } => {
      const dpr = w.devicePixelRatio || 1;
      let staleTiles = 0;
      let uncoveredPx = 0;
      for (const page of w.document.querySelectorAll('.viewport .page')) {
        const pr = page.getBoundingClientRect();
        const x0 = Math.max(pr.left, box.left);
        const y0 = Math.max(pr.top, box.top);
        const x1 = Math.min(pr.left + pr.width, box.left + box.width);
        const y1 = Math.min(pr.top + pr.height, box.top + box.height);
        if (!(x1 > x0 && y1 > y0)) continue;
        let covered = 0;
        for (const tile of page.querySelectorAll('canvas.tile.base')) {
          const tr = tile.getBoundingClientRect();
          const ix = Math.min(tr.left + tr.width, x1) - Math.max(tr.left, x0);
          const iy = Math.min(tr.top + tr.height, y1) - Math.max(tr.top, y0);
          if (!(ix > 0 && iy > 0)) continue;
          const devWidth = tr.width * dpr;
          if (devWidth > 0 && Math.abs(tile.width / devWidth - 1) <= 0.01) covered += ix * iy;
          else staleTiles += 1;
        }
        const area = (x1 - x0) * (y1 - y0);
        if (covered < area * 0.995) uncoveredPx += area - covered;
      }
      return { staleTiles, uncoveredPx };
    };

    /** Counts tile canvases placed or removed under `target`, with the time of the last one. */
    const watchTiles = (target: unknown, onChange: (now: number) => void = () => undefined) => {
      const state = { last: -1, count: 0 };
      const hasCanvas = (nodes: Iterable<{ readonly nodeName: string }>): boolean => {
        for (const node of nodes) if (node.nodeName === 'CANVAS') return true;
        return false;
      };
      const observer = new w.MutationObserver((records) => {
        let changed = false;
        for (const record of records) {
          if (hasCanvas(record.addedNodes) || hasCanvas(record.removedNodes)) {
            state.count += 1;
            changed = true;
          }
        }
        if (!changed) return;
        state.last = performance.now();
        onChange(state.last);
      });
      observer.observe(target, { childList: true, subtree: true });
      return {
        state,
        stop(): void {
          observer.disconnect();
        },
      };
    };

    /**
     * Main-thread time per animation frame: `mark(frameTime)` in a frame posts a message, which runs as the first task
     * after that frame's rendering work, so its arrival minus the frame's timestamp covers the animation-frame callbacks,
     * style, layout, paint and the commit.
     */
    const frameBusy = () => {
      const channel = new w.MessageChannel();
      const busy: number[] = [];
      const pending: number[] = [];
      channel.port1.onmessage = () => {
        const start = pending.shift();
        if (start !== undefined) busy.push(performance.now() - start);
      };
      return {
        busy,
        mark(frameTime: number): void {
          pending.push(frameTime);
          channel.port2.postMessage(0);
        },
        stop(): void {
          channel.port1.close();
          channel.port2.close();
        },
      };
    };

    /** Tile canvases on the pages and their backing stores in device megapixels: what the compositor draws. */
    const layers = (): { canvases: number; mpx: number } => {
      let canvases = 0;
      let pixels = 0;
      for (const page of w.document.querySelectorAll('.viewport .page')) {
        for (const tile of page.querySelectorAll('canvas.tile')) {
          canvases += 1;
          pixels += tile.width * tile.height;
        }
      }
      return { canvases, mpx: pixels / 1e6 };
    };

    const driver: Q1Driver = {
      async strokes(plan) {
        const viewport = viewportEl();
        const wet = w.document.querySelector('.viewport > canvas.wet') as DriverCanvas | null;
        if (wet === null) throw new Error('No wet canvas');
        const box = viewport.getBoundingClientRect();
        const wetBox = wet.getBoundingClientRect();
        const sx = wet.width / wetBox.width;
        const sy = wet.height / wetBox.height;
        const ctx = plan.wetCheck ? wet.getContext('2d') : null;
        /** Sum of wet-canvas alpha over a device-pixel box given in client coordinates. */
        const alpha = (x0: number, y0: number, x1: number, y1: number): number => {
          if (ctx === null) return 0;
          const dx = Math.max(0, Math.floor((x0 - wetBox.left) * sx));
          const dy = Math.max(0, Math.floor((y0 - wetBox.top) * sy));
          const dw = Math.min(wet.width, Math.ceil((x1 - wetBox.left) * sx)) - dx;
          const dh = Math.min(wet.height, Math.ceil((y1 - wetBox.top) * sy)) - dy;
          if (dw <= 0 || dh <= 0) return 0;
          const data = ctx.getImageData(dx, dy, dw, dh).data;
          let sum = 0;
          for (let i = 3; i < data.length; i += 4) sum += data[i] ?? 0;
          return sum;
        };
        const spy = plan.layoutSpy ? layoutSpy() : null;
        const dispatchMs: number[] = [];
        const wetChecks: { checked: number; inked: number; changed: number }[] = [];
        const perStroke: StrokeDiagnostics[] = [];
        const layout: { move: number; downUp: number; between: number; names: string }[] = [];
        const halfX = 3 / sx; // a 7×7 device-pixel window around the new segment's midpoint
        const halfY = 3 / sy;
        try {
          for (let s = 0; s < plan.warmups + plan.strokes; s++) {
            const timed = s >= plan.warmups;
            const x0 = box.left + 120;
            const y = box.top + 140 + (s % 10) * 44;
            if (timed && plan.diagnostics) hud().resetDiagnostics();
            spy?.take();
            spy?.set('downUp');
            viewport.dispatchEvent(pen('pointerdown', x0, y, 1));
            spy?.set('between');
            const tally = { checked: 0, inked: 0, changed: 0 };
            let prevX = x0;
            for (let m = 1; m <= plan.moves; m++) {
              await sleep(plan.gapMs);
              const x = x0 + m * plan.stepPx;
              const check = timed && ctx !== null && m > 2;
              spy?.set('off');
              // The window reaches past the new point: a prediction tail drawn by the move before can already cover
              // the new segment, but the new tail reaches further, so a same-frame draw always changes the window.
              const span: [number, number, number, number] = [
                prevX - 2,
                y - 6,
                x + 3 * plan.stepPx,
                y + 6,
              ];
              const before = check ? alpha(...span) : 0;
              spy?.set('move');
              const t0 = performance.now();
              viewport.dispatchEvent(pen('pointermove', x, y, 1));
              const ms = performance.now() - t0;
              spy?.set('off');
              if (timed) dispatchMs.push(ms);
              if (check) {
                const mid = (prevX + x) / 2;
                tally.checked += 1;
                if (alpha(mid - halfX, y - halfY, mid + halfX, y + halfY) > 0) tally.inked += 1;
                if (alpha(...span) !== before) tally.changed += 1;
              }
              spy?.set('between');
              prevX = x;
            }
            spy?.set('downUp');
            viewport.dispatchEvent(pen('pointerup', prevX, y, 0));
            spy?.set('off');
            if (timed) {
              if (ctx !== null) wetChecks.push(tally);
              if (spy !== null) layout.push(spy.take());
              if (plan.diagnostics) {
                const d = hud().diagnostics();
                if (d !== null) {
                  perStroke.push({
                    moveMsP95: d.moveMsP95,
                    moveMsMax: d.moveMsMax,
                    wetMsP95: d.wetMsP95,
                    coalescedPerMove: d.coalescedPerMove,
                    moves: d.moves,
                  });
                }
              }
            }
            await sleep(80); // the commit lands between strokes
          }
        } finally {
          spy?.restore();
        }
        return { dispatchMs, wet: wetChecks, perStroke, layout };
      },

      async ringRounds(plan) {
        const viewport = viewportEl();
        const box = viewport.getBoundingClientRect();
        const out = {
          onP95: [] as number[],
          offP95: [] as number[],
          onDispatch: [] as number[],
          offDispatch: [] as number[],
          ringSize: 0,
        };
        const total = plan.warmupRounds + 2 * plan.rounds;
        for (let r = 0; r < total; r++) {
          const timed = r >= plan.warmupRounds;
          const on = r % 2 === 1;
          hud().setTraceRing(on);
          hud().resetDiagnostics();
          const x0 = box.left + 80;
          const y = box.top + 120 + (r % 12) * 36;
          viewport.dispatchEvent(pen('pointerdown', x0, y, 1));
          let sum = 0;
          let x = x0;
          for (let m = 1; m <= plan.moves; m++) {
            await sleep(plan.gapMs);
            x = x0 + m * plan.stepPx;
            const t0 = performance.now();
            viewport.dispatchEvent(pen('pointermove', x, y, 1));
            sum += performance.now() - t0;
          }
          viewport.dispatchEvent(pen('pointerup', x, y, 0));
          const d = hud().diagnostics();
          if (on) out.ringSize = d?.ringSize ?? 0;
          if (timed && d !== null) {
            (on ? out.onP95 : out.offP95).push(d.moveMsP95);
            (on ? out.onDispatch : out.offDispatch).push(sum / plan.moves);
          }
          await sleep(80);
        }
        hud().setTraceRing(true);
        return out;
      },

      async gesture(plan) {
        const viewport = viewportEl();
        const box = viewport.getBoundingClientRect();
        const cx = box.left + box.width * plan.at.x;
        const cy = box.top + box.height * plan.at.y;
        const ease = (f: number): number => 0.5 - 0.5 * Math.cos((Math.PI * f) / plan.frames);
        const fingers = (f: number): [number, number, number, number] => {
          if (plan.kind === 'pan') {
            const dy = -plan.direction * plan.travelPx * ease(f);
            return [cx - 70, cy + dy, cx + 70, cy + dy];
          }
          const from = plan.direction > 0 ? 160 : 160 + plan.travelPx;
          const half = (from + plan.direction * plan.travelPx * ease(f)) / 2;
          return [cx - half, cy, cx + half, cy];
        };
        /** Settle state after the fingers lift: a camera change restarts it, full coverage at the settled scale ends it. */
        const state: {
          afterUp: boolean;
          lastKey: string;
          lastMove: number;
          coveredAt: number | null;
          staleTiles: number;
          uncoveredPx: number;
        } = {
          afterUp: false,
          lastKey: '',
          lastMove: -1,
          coveredAt: null,
          staleTiles: 0,
          uncoveredPx: 0,
        };
        const check = (now: number): void => {
          if (!state.afterUp) return;
          const key = camera().key;
          if (key !== state.lastKey) {
            state.lastKey = key;
            state.lastMove = now;
            state.coveredAt = null;
          }
          const cover = coverage(box);
          state.staleTiles = cover.staleTiles;
          state.uncoveredPx = cover.uncoveredPx;
          if (cover.staleTiles > 0 || cover.uncoveredPx > 0) state.coveredAt = null;
          else state.coveredAt ??= now;
        };
        const tiles = watchTiles(viewport, check);
        const layer = layers();
        const busy = frameBusy();
        const times: number[] = [];
        const [ax, ay, bx, by] = fingers(0);
        viewport.dispatchEvent(touch('pointerdown', 101, ax, ay, 1));
        viewport.dispatchEvent(touch('pointerdown', 102, bx, by, 1));
        for (let f = 1; f <= plan.frames; f++) {
          const time = await frame();
          times.push(time);
          const [x1, y1, x2, y2] = fingers(f);
          viewport.dispatchEvent(touch('pointermove', 101, x1, y1, 1));
          viewport.dispatchEvent(touch('pointermove', 102, x2, y2, 1));
          busy.mark(time);
        }
        const [ex1, ey1, ex2, ey2] = fingers(plan.frames);
        viewport.dispatchEvent(touch('pointerup', 102, ex2, ey2, 0));
        viewport.dispatchEvent(touch('pointerup', 101, ex1, ey1, 0));
        const upAt = performance.now();
        state.afterUp = true;
        state.lastKey = camera().key;
        check(upAt);
        const settledBy = (now: number): boolean =>
          state.coveredAt !== null &&
          now - state.coveredAt >= plan.quietMs &&
          now - Math.max(state.lastMove, tiles.state.last, upAt) >= plan.quietMs;
        let end: number;
        for (;;) {
          await frame();
          end = performance.now();
          check(end);
          if (settledBy(end) || end - upAt >= plan.maxSettleMs) break;
        }
        tiles.stop();
        busy.stop();
        const intervals: number[] = [];
        for (let i = 1; i < times.length; i++)
          intervals.push((times[i] ?? 0) - (times[i - 1] ?? 0));
        const cam = camera();
        return {
          intervals,
          settleMs: state.coveredAt === null ? end - upAt : state.coveredAt - upAt,
          allTilesMs: tiles.state.last > upAt ? tiles.state.last - upAt : 0,
          timedOut: !settledBy(end),
          tileMutations: tiles.state.count,
          staleTiles: state.staleTiles,
          uncoveredPx: Math.round(state.uncoveredPx),
          zoom: cam.zoom,
          topPt: -cam.ty / cam.zoom,
          busyMs: busy.busy,
          tileCanvases: layer.canvases,
          tileMpx: layer.mpx,
        };
      },

      async scroll(plan) {
        const viewport = viewportEl();
        const box = viewport.getBoundingClientRect();
        const tileBytes: number[] = [];
        const pageDocs: number[] = [];
        const visiblePages: number[] = [];
        const atRest: boolean[] = [];
        const rest = { key: camera().key, changedAt: performance.now() };
        // The engine's visible range (`layout.rangeForRows`) includes a page that touches either edge. A page's world
        // top is its `top` plus its `translate()` y (since HF2 the engine sets `top: 0px` and places pages with the
        // translate). Parsed from the inline style, like `camera()`, so a sample forces no layout.
        const visible = (): number => {
          const cam = camera();
          let n = 0;
          for (const page of w.document.querySelectorAll('.viewport .page')) {
            const shift = /translate\(\s*[^,)]+?px(?:\s*,\s*([^)]+?)px)?\s*\)/.exec(
              page.style.transform,
            );
            const y = px(page.style.top || '0') + px(shift?.[1] ?? '0');
            const top = box.top + cam.ty + cam.zoom * y;
            const bottom = top + cam.zoom * px(page.style.height);
            if (top <= box.top + box.height && bottom >= box.top) n += 1;
          }
          return n;
        };
        const sample = (): void => {
          const d = hud().diagnostics();
          if (d === null) return;
          const now = performance.now();
          const key = camera().key;
          if (key !== rest.key) {
            rest.key = key;
            rest.changedAt = now;
          }
          tileBytes.push(d.tileBytes);
          pageDocs.push(d.pageDocs);
          visiblePages.push(visible());
          atRest.push(now - rest.changedAt >= 150);
        };
        let frames = 0;
        let still = 0;
        let last = camera().key;
        // Ends when the camera has not moved for 6 frames (the document's end) or after `maxFrames`.
        while (frames < plan.maxFrames && still < 6) {
          await frame();
          viewport.dispatchEvent(
            new w.WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              deltaX: 0,
              deltaY: plan.deltaPx,
              deltaMode: 0,
              clientX: box.left + box.width / 2,
              clientY: box.top + box.height / 2,
            }),
          );
          frames += 1;
          sample();
          const now = camera().key;
          still = now === last ? still + 1 : 0;
          last = now;
          if (frames % plan.pauseEvery === 0) {
            const until = performance.now() + plan.pauseMs;
            while (performance.now() < until) {
              await frame();
              sample();
            }
          }
        }
        // The end of the run: wait (still sampling) until the camera has rested for 400 ms, at most 5 s.
        const restBy = performance.now() + 5000;
        while (performance.now() - rest.changedAt < 400 && performance.now() < restBy) {
          await frame();
          sample();
        }
        const final = hud().diagnostics();
        if (final === null) throw new Error('No HUD diagnostics');
        const cam = camera();
        return {
          tileBytes,
          pageDocs,
          visiblePages,
          atRest,
          frames,
          topPt: -cam.ty / cam.zoom,
          end: {
            pageDocs: final.pageDocs,
            visiblePages: visible(),
            restMs: performance.now() - rest.changedAt,
          },
        };
      },

      async idleFrames(plan) {
        const tiles = watchTiles(viewportEl());
        const started = performance.now();
        while (
          performance.now() - Math.max(tiles.state.last, started) < plan.quietMs &&
          performance.now() - started < plan.maxWaitMs
        ) {
          await sleep(20);
        }
        const before = tiles.state.count;
        const busy = frameBusy();
        const times: number[] = [];
        for (let i = 0; i <= plan.frames; i++) {
          const time = await frame();
          times.push(time);
          if (i > 0) busy.mark(time);
        }
        await sleep(50);
        tiles.stop();
        busy.stop();
        const intervals: number[] = [];
        for (let i = 1; i < times.length; i++)
          intervals.push((times[i] ?? 0) - (times[i - 1] ?? 0));
        return { intervals, tileMutations: tiles.state.count - before, busyMs: busy.busy };
      },

      async openTimed(notebookId, timeoutMs) {
        const started = performance.now();
        w.location.hash = `#/n/${encodeURIComponent(notebookId)}`;
        for (;;) {
          await frame();
          if (w.document.querySelector('.viewport canvas.tile.ink') !== null) {
            return performance.now() - started;
          }
          if (performance.now() - started > timeoutMs) throw new Error('No ink tile in time');
        }
      },
    };
    w.__q1 = driver;
  });
}

/** Calls one `window.__q1` driver by name with JSON arguments (no code is sent to the page beyond this function). */
async function driverCall<K extends keyof Q1Driver>(
  page: Page,
  method: K,
  ...args: Parameters<Q1Driver[K]>
): Promise<Awaited<ReturnType<Q1Driver[K]>>> {
  const result = await page.evaluate(
    ({ name, values }) => {
      const driver = (globalThis as unknown as DriverWindow).__q1;
      if (driver === undefined) throw new Error('installDrivers first');
      const fn = driver[name] as (...a: unknown[]) => Promise<unknown>;
      return fn.apply(driver, values);
    },
    { name: method, values: args },
  );
  return result as Awaited<ReturnType<Q1Driver[K]>>;
}

export const runStrokes = (page: Page, plan: StrokePlan): Promise<StrokeRun> =>
  driverCall(page, 'strokes', plan);
export const runRingRounds = (page: Page, plan: RingPlan): Promise<RingRun> =>
  driverCall(page, 'ringRounds', plan);
export const runGesture = (page: Page, plan: GesturePlan): Promise<GestureRun> =>
  driverCall(page, 'gesture', plan);
export const runScroll = (page: Page, plan: ScrollPlan): Promise<ScrollRun> =>
  driverCall(page, 'scroll', plan);
export const runIdleFrames = (page: Page, plan: IdlePlan): Promise<IdleRun> =>
  driverCall(page, 'idleFrames', plan);
export const openTimed = (page: Page, notebookId: string, timeoutMs: number): Promise<number> =>
  driverCall(page, 'openTimed', notebookId, timeoutMs);
