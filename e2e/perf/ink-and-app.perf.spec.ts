/**
 * Q1 `@perf` browser rows (docs/task-specs/Q1.md §1 and §2, ADR-0007 §9). `npm run bench` (`scripts/bench.ts`) runs this
 * file on `perf-chromium` (NEN_PERF=1, one worker) and collects every row from `NEN_BENCH_OUT`; the 8 default projects
 * never list it (R5). Rows: P-WET; P-MOVE (dispatch time, the engine's move and wet-draw p95, layout reads, the trace
 * ring on against off); P-PAN on the 3,000-stroke page and on B1p's pencil shading; P-OPEN; P-COLD; P-PDF; P-MEM;
 * P-HWR (TrOCR; PP-OCRv5 not measured, R3); and the browser rows of P-SRCH and P-XFORM that the server does not
 * measure. The last test drives the HUD (`?hud=1&predict=0`) and Settings → Export ink trace end to end.
 *
 * Hard asserts only where the spec allows them: wet ink in the pointermove's own task, 0 layout reads inside a move,
 * tile memory ≤ 250 MB, the open page-doc window and deterministic counts. Every timing is a recorded row with its load
 * cell (fixtures seeded with 0x5101); the iPad protocol (`docs/perf/ipad-protocol.md`) judges the device budgets.
 */
import { readFileSync } from 'node:fs';
import { encodeStroke } from '../../src/ink/codec/index.ts';
import {
  BENCH_SEED,
  generate100PageNotebook,
  generate3000StrokePage,
  generateSyntheticPdf,
  type EncodedStroke,
} from '../../src/test/bench/fixtures.ts';
import { summarize } from '../../src/test/bench/rows.ts';
import { pencilShadingFixture } from '../../src/test/ink/fixtures.ts';
import { openNotebook } from '../support/editor.ts';
import { wordBytes } from '../support/handwriting.ts';
import { setColorScheme, settleTransitions } from '../support/media.ts';
import {
  armFirstPaintClock,
  firstPaintMs,
  openLibrary,
  waitForImportedEditor,
} from '../support/pdf.ts';
import { shot } from '../support/shot.ts';
import { expect, test, waitForAppReady, type Page } from '../support/test.ts';
import {
  editDistance,
  handwritingModel,
  importPdfBytes,
  LABEL,
  loadClock,
  notMeasured,
  openSeeded,
  record,
  RUNS,
  seedStrokes,
  share,
  waitForSwActive,
  WARMUPS,
} from './app.ts';
import {
  installDrivers,
  openTimed,
  runGesture,
  runIdleFrames,
  runRingRounds,
  runScroll,
  runStrokes,
  type DriverHud,
} from './drivers.ts';

interface Recognition {
  state(): { readonly kind: string };
  download(): Promise<void>;
  recognizeLine(
    line: { readonly strokes: readonly Uint8Array[] },
    priority?: 'idle' | 'foreground',
  ): Promise<string | null>;
}

interface PerfWindow {
  readonly __nen: {
    readonly hud?: DriverHud;
    readonly services?: {
      readonly services: {
        readonly device: { set(key: string, value: unknown): Promise<void> };
        readonly search?: unknown;
        readonly recognition?: Recognition;
      };
    };
  };
  readonly location: { hash: string };
}

const MB = 1024 * 1024;
const SEED = `0x${BENCH_SEED.toString(16)}`;

const mean = (values: readonly number[]): number =>
  values.length === 0 ? NaN : values.reduce((sum, v) => sum + v, 0) / values.length;
const fixed = (value: number, digits = 2): number => Number(value.toFixed(digits));

/** Turns B13's one-time tips off, so no tip toast lands in a measurement or a screenshot. */
async function tipsOff(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as PerfWindow).__nen.services;
    if (hooks === undefined) throw new Error('Missing services hooks');
    await hooks.services.device.set('tips.enabled', false);
  });
}

function setDiagnostics(page: Page, on: boolean): Promise<boolean> {
  return page.evaluate(
    (value) => (globalThis as unknown as PerfWindow).__nen.hud?.setDiagnostics(value) ?? false,
    on,
  );
}

function showHud(page: Page): Promise<void> {
  return page.evaluate(() => {
    const hud = (globalThis as unknown as PerfWindow).__nen.hud;
    if (hud === undefined) throw new Error('No __nen.hud');
    hud.setVisible(true);
  });
}

function traceEventCount(page: Page): Promise<number> {
  return page.evaluate(
    () => (globalThis as unknown as PerfWindow).__nen.hud?.trace()?.events.length ?? -1,
  );
}

/** B1p's pencil shading (74 strokes) as a page document stores it. */
function pencilPage(): EncodedStroke[] {
  return pencilShadingFixture().map((stroke, i) => ({
    id: `s${String(i)}`,
    tool: stroke.tool,
    bytes: encodeStroke(stroke),
  }));
}

/** App ready, and both B10 clients installed (the wires set them after their lazy import). */
async function waitForRecognition(page: Page): Promise<void> {
  await waitForAppReady(page);
  await page.waitForFunction(() => {
    const services = (globalThis as unknown as PerfWindow).__nen.services?.services;
    return services?.search !== undefined && services.recognition !== undefined;
  });
}

function recognitionKind(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      (globalThis as unknown as PerfWindow).__nen.services?.services.recognition?.state().kind ??
      'none',
  );
}

/** Recognises one line in the foreground and times the call in the page. */
function recognizeOnce(
  page: Page,
  strokes: number[][],
): Promise<{ readonly text: string | null; readonly ms: number }> {
  return page.evaluate(async (data) => {
    const recognition = (globalThis as unknown as PerfWindow).__nen.services?.services.recognition;
    if (recognition === undefined) throw new Error('No recognition client');
    const started = performance.now();
    const text = await recognition.recognizeLine(
      { strokes: data.map((bytes) => new Uint8Array(bytes)) },
      'foreground',
    );
    return { text, ms: performance.now() - started };
  }, strokes);
}

/** Lower case, letters and single spaces only (the synthetic glyphs' alphabet). */
function normaliseLine(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

test.describe('Q1 benchmarks', () => {
  test('P-WET and P-MOVE: wet ink in the pointermove task, move and wet-draw time, 0 layout reads @perf', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    await tipsOff(page);
    await installDrivers(page);
    expect(await setDiagnostics(page, true)).toBe(true);
    const clock = loadClock();
    const run = await runStrokes(page, {
      warmups: WARMUPS,
      strokes: RUNS,
      moves: 20,
      stepPx: 9,
      gapMs: 8,
      wetCheck: true,
      layoutSpy: false,
      diagnostics: true,
    });
    const load = clock();
    expect(run.wet).toHaveLength(RUNS);
    expect(run.perStroke).toHaveLength(RUNS);
    run.wet.forEach((tally, i) => {
      expect(tally.checked, `stroke ${String(i)}: moves checked`).toBeGreaterThan(0);
      expect(tally.inked, `stroke ${String(i)}: ink at each new segment in its move's task`).toBe(
        tally.checked,
      );
      expect(tally.changed, `stroke ${String(i)}: the wet canvas changed in each move's task`).toBe(
        tally.checked,
      );
    });
    const checked = run.wet.reduce((sum, t) => sum + t.checked, 0);
    record(
      testInfo,
      run.wet.map((t) => t.inked / t.checked),
      WARMUPS,
      load,
      {
        id: 'P-WET',
        metric: 'same-frame-wet',
        name: 'Wet ink drawn in the pointermove task (share of moves per stroke)',
        unit: 'ratio',
        target: '1.0 of moves (hard assert)',
        labels: [LABEL.d4],
        reason:
          'The wet canvas is read right after each dispatched pen move, in the same task, so before the next frame; ' +
          'the 240 fps tip-to-ink figure is iPad protocol step 1',
        extra: { movesChecked: checked, movesPerStroke: 20, gapMs: 8 },
        pass: (m) => m.samples.every((v) => v === 1),
      },
    );
    record(testInfo, run.dispatchMs, WARMUPS, load, {
      id: 'P-MOVE',
      metric: 'browser-move-dispatch',
      name: 'pointermove dispatch to return, browser (pen, wet ink, HUD hidden)',
      unit: 'ms',
      target: '<= 4 ms p95',
      labels: [LABEL.d4],
      extra: { moves: run.dispatchMs.length, strokes: RUNS },
      pass: (m) => m.p95 <= 4,
    });
    record(
      testInfo,
      run.perStroke.map((d) => d.moveMsP95),
      WARMUPS,
      load,
      {
        id: 'P-MOVE',
        metric: 'engine-move-p95',
        name: "Engine move time p95 per stroke (diagnostics' own timer)",
        unit: 'ms',
        target: '<= 4 ms p95',
        labels: [LABEL.d4],
        extra: {
          coalescedPerMove: fixed(mean(run.perStroke.map((d) => d.coalescedPerMove))),
          moveMsMax: fixed(Math.max(...run.perStroke.map((d) => d.moveMsMax)), 3),
        },
        pass: (m) => m.p95 <= 4,
      },
    );
    record(
      testInfo,
      run.perStroke.map((d) => d.wetMsP95),
      WARMUPS,
      load,
      {
        id: 'P-MOVE',
        metric: 'engine-wet-p95',
        name: "Wet-ink draw p95 per stroke (diagnostics' own timer)",
        unit: 'ms',
        target: '<= 1.5 ms p95',
        labels: [LABEL.d4],
        pass: (m) => m.p95 <= 1.5,
      },
    );

    // Layout reads with the HUD hidden and diagnostics off: the move path alone.
    expect(await setDiagnostics(page, false)).toBe(true);
    const spyClock = loadClock();
    const spy = await runStrokes(page, {
      warmups: WARMUPS,
      strokes: RUNS,
      moves: 20,
      stepPx: 9,
      gapMs: 8,
      wetCheck: false,
      layoutSpy: true,
      diagnostics: false,
    });
    const spyLoad = spyClock();
    expect(spy.layout).toHaveLength(RUNS);
    spy.layout.forEach((reads, i) => {
      expect(
        reads.move,
        `stroke ${String(i)}: layout reads inside pointermove (${reads.names})`,
      ).toBe(0);
    });
    record(
      testInfo,
      spy.layout.map((reads) => reads.move),
      WARMUPS,
      spyLoad,
      {
        id: 'P-MOVE',
        metric: 'layout-reads',
        name: 'Layout reads inside pointermove dispatches (per stroke)',
        unit: 'count',
        target: '0 (hard assert)',
        labels: [LABEL.d4],
        reason:
          'getBoundingClientRect, client*/offset*/scroll* getters, getComputedStyle, elementFromPoint and focus are ' +
          'wrapped while each move dispatches',
        extra: {
          downUpReads: spy.layout.reduce((sum, reads) => sum + reads.downUp, 0),
          betweenReads: spy.layout.reduce((sum, reads) => sum + reads.between, 0),
        },
        pass: (m) => m.max === 0,
      },
    );
  });

  test('P-MOVE: the trace ring on against off with the HUD shown, in alternating rounds @perf', async ({
    page,
  }, testInfo) => {
    await openNotebook(page, 1);
    await tipsOff(page);
    await installDrivers(page);
    await showHud(page);
    await expect(page.getByTestId('diagnostics-hud')).toBeVisible();
    const rounds = Math.max(RUNS, 3);
    const clock = loadClock();
    const ring = await runRingRounds(page, {
      warmupRounds: 2 * WARMUPS,
      rounds,
      moves: 60,
      stepPx: 8,
      gapMs: 8,
    });
    const load = clock();
    expect(ring.onP95).toHaveLength(rounds);
    expect(ring.offP95).toHaveLength(rounds);
    expect(ring.ringSize, 'the ring recorded the ring-on rounds').toBeGreaterThan(0);
    const extra = {
      rounds,
      movesPerRound: 60,
      meanDispatchOnMs: fixed(mean(ring.onDispatch), 4),
      meanDispatchOffMs: fixed(mean(ring.offDispatch), 4),
      ringSize: ring.ringSize,
    };
    const reason =
      'Rounds alternate ring off and on; the per-event cost sits far below the timer resolution, so ' +
      'src/test/bench/trace.bench.ts gives the node figure';
    record(testInfo, ring.onP95, 2 * WARMUPS, load, {
      id: 'P-MOVE',
      metric: 'ring-on-move-p95',
      name: 'Engine move time p95 per round, HUD shown, trace ring on',
      unit: 'ms',
      target: 'recorded only (ring A/B)',
      labels: [LABEL.d4],
      reason,
      extra,
    });
    record(testInfo, ring.offP95, 2 * WARMUPS, load, {
      id: 'P-MOVE',
      metric: 'ring-off-move-p95',
      name: 'Engine move time p95 per round, HUD shown, trace ring off',
      unit: 'ms',
      target: 'recorded only (ring A/B)',
      labels: [LABEL.d4],
      reason,
      extra,
    });
  });

  for (const fixture of ['3000', 'pencil'] as const) {
    test(`P-PAN: two-finger pan and pinch on the ${fixture === '3000' ? '3,000-stroke page' : 'pencil shading page'} @perf`, async ({
      page,
    }, testInfo) => {
      await page.goto('./');
      await waitForAppReady(page);
      await tipsOff(page);
      const strokes = fixture === '3000' ? generate3000StrokePage() : pencilPage();
      const seeded = await seedStrokes(
        page,
        fixture === '3000' ? 'Bench 3,000 strokes' : 'Bench pencil shading',
        [strokes],
      );
      await openSeeded(page, seeded.notebookId);
      await installDrivers(page);
      const at = fixture === '3000' ? { x: 0.5, y: 0.5 } : { x: 0.3, y: 0.35 };
      // The environment's frame floor: animation frames with nothing to draw, once the first tiles are in.
      const idleClock = loadClock();
      const idle = await runIdleFrames(page, { frames: 90, quietMs: 500, maxWaitMs: 8000 });
      const idleLoad = idleClock();
      const idleFrame = summarize(idle.intervals, 0, idleLoad);
      const idleBusy = summarize(idle.busyMs, 0, idleLoad);
      for (const kind of ['pan', 'pinch'] as const) {
        const intervals: number[] = [];
        const busy: number[] = [];
        const settle: number[] = [];
        const allTiles: number[] = [];
        const zooms: number[] = [];
        const tops: number[] = [];
        const trail: string[] = [];
        let tileMutations = 0;
        let timedOut = 0;
        let tileCanvases = 0;
        let tileMpx = 0;
        const clock = loadClock();
        for (let g = 0; g < WARMUPS + RUNS; g++) {
          const run = await runGesture(page, {
            kind,
            frames: 90,
            direction: g % 2 === 0 ? 1 : -1,
            travelPx: kind === 'pan' ? 600 : 140,
            at,
            quietMs: 500,
            maxSettleMs: 8000,
          });
          zooms.push(run.zoom);
          tops.push(run.topPt);
          trail.push(
            `${String(g)}: zoom ${run.zoom.toFixed(3)} top ${run.topPt.toFixed(0)} settle ${run.settleMs.toFixed(0)}` +
              (run.timedOut
                ? ` timed out (stale ${String(run.staleTiles)}, uncovered ${String(run.uncoveredPx)} px²)`
                : ''),
          );
          if (g < WARMUPS) continue;
          intervals.push(...run.intervals);
          busy.push(...run.busyMs);
          settle.push(run.settleMs);
          allTiles.push(run.allTilesMs);
          tileMutations += run.tileMutations;
          tileCanvases = Math.max(tileCanvases, run.tileCanvases);
          tileMpx = Math.max(tileMpx, run.tileMpx);
          if (run.timedOut) timedOut += 1;
        }
        const load = clock();
        if (kind === 'pan') {
          expect(
            Math.max(...tops) - Math.min(...tops),
            `the pans scrolled the page (${trail.join('; ')})`,
          ).toBeGreaterThan(100);
        } else {
          expect(
            Math.max(...zooms) / Math.min(...zooms),
            `the pinches zoomed (${trail.join('; ')})`,
          ).toBeGreaterThan(1.3);
        }
        const fps = 1000 / mean(intervals);
        const busyFrame = summarize(busy, 0, load);
        record(testInfo, intervals, WARMUPS, load, {
          id: 'P-PAN',
          metric: `${kind}-${fixture}-frame`,
          name: `Frame interval during a two-finger ${kind}, ${fixture === '3000' ? '3,000 strokes' : 'pencil shading'}`,
          unit: 'ms',
          target: '>= 55 fps and <= 20 ms p95 frame',
          labels: [LABEL.d4],
          reason:
            'busyP50/busyP95: main-thread ms per gesture frame (frame start to the first task after it: animation-frame ' +
            'callbacks with the engine frame, style, layout, paint, commit); idleFps, idleP95, idleBusyP50/P95: 90 ' +
            'frames with no input just before (the headless, GPU-less floor); tileCanvases and tileMpx: what the ' +
            'compositor draws each frame',
          extra: {
            fps: fixed(fps, 1),
            over20Share: fixed(
              share(intervals, (v) => v > 20),
              3,
            ),
            busyP50: fixed(busyFrame.p50, 1),
            busyP95: fixed(busyFrame.p95, 1),
            idleFps: fixed(1000 / mean(idle.intervals), 1),
            idleP95: fixed(idleFrame.p95, 1),
            idleBusyP50: fixed(idleBusy.p50, 1),
            idleBusyP95: fixed(idleBusy.p95, 1),
            tileCanvases,
            tileMpx: fixed(tileMpx, 1),
            gestures: RUNS,
            framesPerGesture: 90,
            strokes: strokes.length,
          },
          pass: (m) => m.p95 <= 20 && fps >= 55,
        });
        record(testInfo, settle, WARMUPS, load, {
          id: 'P-PAN',
          metric: `${kind}-${fixture}-settle`,
          name: `Fingers up to the visible page drawn at the settled scale, two-finger ${kind}, ${fixture === '3000' ? '3,000 strokes' : 'pencil shading'}`,
          unit: 'ms',
          target: '<= 250 ms',
          labels: [LABEL.d4],
          reason:
            'Fingers up to the first moment every placed tile has the settled scale and tiles cover the visible ' +
            'page area, with no camera change after it (includes the engine 120 ms settle delay); allTilesP95 is ' +
            'fingers up to the last tile placed or removed, prefetch included',
          extra: {
            allTilesP95: fixed(summarize(allTiles, 0, load).p95, 1),
            timedOut,
            tileMutations,
            zoomMin: fixed(Math.min(...zooms), 3),
            zoomMax: fixed(Math.max(...zooms), 3),
          },
          pass: (m) => m.p95 <= 250,
        });
      }
    });
  }

  test('P-OPEN: warm open of a 100-page notebook to its first ink tile @perf', async ({
    page,
  }, testInfo) => {
    await page.goto('./');
    await waitForAppReady(page);
    await tipsOff(page);
    const notebook = generate100PageNotebook();
    const seeded = await seedStrokes(
      page,
      notebook.title,
      notebook.pages.map((p) => p.strokes),
    );
    await openLibrary(page);
    await installDrivers(page);
    const library = page.getByRole('heading', { level: 1, name: 'All notebooks' });
    const samples: number[] = [];
    const clock = loadClock();
    for (let i = 0; i < WARMUPS + RUNS; i++) {
      const ms = await openTimed(page, seeded.notebookId, 30_000);
      if (i >= WARMUPS) samples.push(ms);
      await page.evaluate(() => {
        (globalThis as unknown as PerfWindow).location.hash = '#/';
      });
      await expect(library).toBeVisible();
      await expect(page.locator('.viewport')).toHaveCount(0);
    }
    const load = clock();
    record(testInfo, samples, WARMUPS, load, {
      id: 'P-OPEN',
      metric: 'warm-first-paint-100',
      name: 'Library to the first ink tile of a 100-page notebook (warm)',
      unit: 'ms',
      target: '<= 500 ms',
      extra: { pages: 100, strokesPerPage: 50 },
      pass: (m) => m.p95 <= 500,
    });
  });

  test('P-COLD: offline cold start to the Library, and the splash layout shift @perf', async ({
    page,
    context,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Chromium only: WebKit aborts offline navigations');
    await page.goto('./');
    await waitForAppReady(page);
    await waitForSwActive(page);
    await page.reload();
    await waitForAppReady(page);
    await page.addInitScript(() => {
      interface ShiftEntry {
        readonly value?: number;
        readonly hadRecentInput?: boolean;
      }
      interface ColdWindow {
        __q1Cold?: { headingAt: number | null; frameAt: number | null; cls: number };
        readonly document: {
          querySelectorAll(selector: string): Iterable<{ readonly textContent: string | null }>;
        };
        readonly MutationObserver: new (callback: () => void) => {
          observe(target: unknown, options: Record<string, boolean>): void;
          disconnect(): void;
        };
        readonly PerformanceObserver: new (
          callback: (list: { getEntries(): readonly ShiftEntry[] }) => void,
        ) => { observe(options: Record<string, unknown>): void };
        requestAnimationFrame(callback: () => void): number;
      }
      const w = globalThis as unknown as ColdWindow;
      const state = { headingAt: null as number | null, frameAt: null as number | null, cls: 0 };
      w.__q1Cold = state;
      try {
        new w.PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.hadRecentInput !== true) state.cls += entry.value ?? 0;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        state.cls = Number.NaN;
      }
      const observer = new w.MutationObserver(() => {
        if (state.headingAt !== null) return;
        for (const heading of w.document.querySelectorAll('h1')) {
          if (heading.textContent === 'All notebooks') {
            state.headingAt = performance.now();
            w.requestAnimationFrame(() => {
              state.frameAt = performance.now();
            });
            observer.disconnect();
            return;
          }
        }
      });
      observer.observe(w.document, { childList: true, subtree: true });
    });
    const library = page.getByRole('heading', { level: 1, name: 'All notebooks' });
    const starts: number[] = [];
    const shifts: number[] = [];
    await context.setOffline(true);
    const clock = loadClock();
    try {
      for (let i = 0; i < WARMUPS + RUNS; i++) {
        await page.reload();
        await waitForAppReady(page);
        await expect(library).toBeVisible();
        const cold = await page.evaluate(async () => {
          const g = globalThis as unknown as {
            __q1Cold?: { frameAt: number | null; cls: number };
          };
          // Late shifts count too: wait a second after the heading's frame.
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 1000);
          });
          return { frameAt: g.__q1Cold?.frameAt ?? null, cls: g.__q1Cold?.cls ?? Number.NaN };
        });
        expect(cold.frameAt, 'the Library heading reached a frame').not.toBeNull();
        if (i < WARMUPS) continue;
        starts.push(cold.frameAt ?? Number.NaN);
        shifts.push(cold.cls);
      }
    } finally {
      await context.setOffline(false);
    }
    const load = clock();
    record(testInfo, starts, WARMUPS, load, {
      id: 'P-COLD',
      metric: 'offline-cold-start',
      name: 'Offline reload to the first frame with the Library heading (service worker cache)',
      unit: 'ms',
      target: '<= 1.5 s',
      reason:
        'Navigation start to the animation frame after the Library h1 appears; browser and caches warm',
      pass: (m) => m.p95 <= 1500,
    });
    record(testInfo, shifts, WARMUPS, load, {
      id: 'P-COLD',
      metric: 'splash-cls',
      name: 'Cumulative layout shift, splash to Library (offline reload)',
      unit: 'ratio',
      target: '< 0.001',
      pass: (m) => m.max < 0.001,
    });
  });

  test('P-PDF: first page of a 100-page PDF import @perf', async ({ page }, testInfo) => {
    // A new seed per import, so no import finds the bytes of an earlier one.
    const pdfs = await Promise.all(
      Array.from({ length: WARMUPS + RUNS }, (_, i) =>
        generateSyntheticPdf(100, (BENCH_SEED + i) >>> 0),
      ),
    );
    const samples: number[] = [];
    let unsettled = 0;
    const clock = loadClock();
    for (const [i, bytes] of pdfs.entries()) {
      await page.goto('about:blank');
      await openLibrary(page);
      if (i === 0) await tipsOff(page);
      await armFirstPaintClock(page);
      await importPdfBytes(page, `Bench 100 pages ${String(i + 1)}.pdf`, bytes);
      await waitForImportedEditor(page);
      await expect.poll(() => firstPaintMs(page), { timeout: 60_000 }).not.toBeNull();
      const ms = await firstPaintMs(page);
      if (i >= WARMUPS) samples.push(ms ?? Number.NaN);
      // Let the import finish before the next page load, so none runs under the next measurement.
      try {
        await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 120_000 });
      } catch {
        unsettled += 1;
      }
    }
    const load = clock();
    record(testInfo, samples, WARMUPS, load, {
      id: 'P-PDF',
      metric: 'first-page-100',
      name: 'File pick to the first dark pixels of page 1, 100-page PDF import',
      unit: 'ms',
      target: '<= 2 s',
      labels: [LABEL.b7f],
      extra: {
        pages: 100,
        seeds: `${SEED} + run index`,
        bytes: pdfs[0]?.length ?? 0,
        importsUnsettledAfter120s: unsettled,
      },
      pass: (m) => m.p95 <= 2000,
    });
  });

  test('P-MEM: tile memory and open page docs while scrolling a 500-page PDF @perf', async ({
    page,
  }, testInfo) => {
    const bytes = await generateSyntheticPdf(500);
    await openLibrary(page);
    await tipsOff(page);
    await importPdfBytes(page, 'Bench 500 pages.pdf', bytes);
    await page.waitForURL(/#\/n\//, { timeout: 180_000 });
    await page
      .locator('.viewport canvas.tile.base')
      .first()
      .waitFor({ state: 'visible', timeout: 180_000 });
    let settled = true;
    try {
      await expect(page.getByTestId('pdf-host-pills')).toHaveCount(0, { timeout: 300_000 });
    } catch {
      settled = false;
    }
    await installDrivers(page);
    for (let i = 0; i < WARMUPS; i++) {
      await runScroll(page, { deltaPx: 600, pauseEvery: 10, pauseMs: 200, maxFrames: 20 });
    }
    const clock = loadClock();
    const down = await runScroll(page, {
      deltaPx: 2500,
      pauseEvery: 40,
      pauseMs: 400,
      maxFrames: 900,
    });
    const up = await runScroll(page, {
      deltaPx: -2500,
      pauseEvery: 40,
      pauseMs: 400,
      maxFrames: 900,
    });
    const load = clock();
    const tileBytes = [...down.tileBytes, ...up.tileBytes];
    const pageDocs = [...down.pageDocs, ...up.pageDocs];
    const visible = [...down.visiblePages, ...up.visiblePages];
    const atRest = [...down.atRest, ...up.atRest];
    expect(tileBytes.length, 'samples taken').toBeGreaterThan(50);
    const maxTileBytes = Math.max(...tileBytes);
    // ADR-0002 §11 and ARCHITECTURE §7.2 (coordinator ruling, 2026-12-09): the engine keeps the docs of the visible
    // pages ± 6 (OPEN_PAGES) open, so at most visible pages + 12 (13 with one page on screen, 14 with two), plus held
    // docs. The HUD's count is the engine's open page docs (`pages.page(id) !== null`): the window and pages held by
    // `pages.hold` (a cross-page move, a handwriting conversion); a doc the store keeps for queued writes or undo after
    // the window lets it go is not in it. The engine exposes no held count, and this run writes nothing once the import
    // has settled, so no doc is held. At rest (camera still for 150 ms) and after each scroll the window has caught up,
    // so those samples are asserted; a moving sample can trail the window, so its largest excess is reported only.
    const held = 0;
    const excess = (docs: number, pages: number): number => docs - (pages + 12);
    const restOverWindow: string[] = [];
    let restMaxExcess: number | null = null;
    let movingMaxExcess: number | null = null;
    let movingOverWindow = 0;
    for (let i = 0; i < pageDocs.length; i++) {
      const docs = pageDocs[i] ?? 0;
      const over = excess(docs, visible[i] ?? 0);
      if (atRest[i] === true) {
        restMaxExcess = Math.max(restMaxExcess ?? over, over);
        if (over > held) {
          restOverWindow.push(`#${String(i)}: ${String(docs)} docs, ${String(visible[i])} visible`);
        }
      } else {
        movingMaxExcess = Math.max(movingMaxExcess ?? over, over);
        if (over > 0) movingOverWindow += 1;
      }
    }
    const endOverWindow = [down.end, up.end]
      .filter((end) => excess(end.pageDocs, end.visiblePages) > held)
      .map((end) => `${String(end.pageDocs)} docs, ${String(end.visiblePages)} visible`);
    const restSamples = atRest.filter(Boolean).length;
    const maxWith = (pages: number): number | null => {
      const docs = pageDocs.filter((_, i) => visible[i] === pages);
      return docs.length === 0 ? null : Math.max(...docs);
    };
    record(
      testInfo,
      tileBytes.map((b) => b / MB),
      WARMUPS,
      load,
      {
        id: 'P-MEM',
        metric: 'tile-mb',
        name: 'Tile pool MB, sampled every frame while wheel-scrolling a 500-page PDF down and up',
        unit: 'MB',
        target: '<= 250 MB (hard assert)',
        extra: {
          frames: down.frames + up.frames,
          topPtReached: fixed(down.topPt, 0),
          importSettled: settled,
        },
        pass: (m) => m.max <= 250,
      },
    );
    record(testInfo, pageDocs, WARMUPS, load, {
      id: 'P-MEM',
      metric: 'page-docs',
      name: 'Open page documents, sampled every frame while scrolling a 500-page PDF',
      unit: 'count',
      target:
        '<= visible pages + 12 (13 with one page visible, 14 with two), not counting docs held open by queued ' +
        'writes or undo',
      reason:
        'ADR-0002 §11 and ARCHITECTURE §7.2 (coordinator ruling 2026-12-09). Hard asserts: every at-rest sample ' +
        '(camera still 150 ms) and the end of each scroll (camera still 400 ms) <= visible pages + 12 + held. ' +
        'movingMaxExcess: the largest open docs - (visible pages + 12) while moving, a finding, not a failure. ' +
        'heldDocs 0: the engine exposes no held count and the run writes nothing',
      extra: {
        heldDocs: held,
        restSamples,
        restMaxExcess,
        movingMaxExcess,
        movingOverWindow,
        endDocs: up.end.pageDocs,
        endVisiblePages: up.end.visiblePages,
        maxVisiblePages: Math.max(...visible),
        maxWithOnePageVisible: maxWith(1),
        maxWithTwoPagesVisible: maxWith(2),
        samples: pageDocs.length,
      },
      pass: () => restOverWindow.length === 0 && endOverWindow.length === 0,
    });
    expect(maxTileBytes, 'tile pool <= 250 MB').toBeLessThanOrEqual(250 * MB);
    expect(restSamples, 'samples with the camera at rest').toBeGreaterThan(10);
    expect(restOverWindow, 'open page docs at rest <= visible pages + 12 + held').toEqual([]);
    expect(endOverWindow, 'open page docs <= visible pages + 12 + held after each scroll').toEqual(
      [],
    );
  });

  test('P-HWR: handwriting line recognition time and character error rate (TrOCR) @perf', async ({
    page,
  }, testInfo) => {
    const model = handwritingModel();
    const ppocr = {
      id: 'P-HWR',
      metric: 'ppocrv5-per-line',
      name: 'PP-OCRv5 line recognition',
      unit: 'ms',
      target: '<= 800 ms per line',
      reason:
        'R3: no PP-OCRv5 handwriting model is pinned in scripts/models.lock.json or fetched by npm run fetch:models; ' +
        'follow-up in docs/notes/Q1.md',
    } as const;
    if (!model.built) {
      const reason =
        'dist-e2e has no model files: run npm run fetch:models, then npm run build:e2e';
      notMeasured(testInfo, {
        id: 'P-HWR',
        metric: 'per-line',
        name: 'TrOCR line recognition',
        unit: 'ms',
        target: '<= 800 ms per line',
        reason,
      });
      notMeasured(testInfo, {
        id: 'P-HWR',
        metric: 'cer-synthetic',
        name: 'TrOCR character error rate',
        unit: 'ratio',
        target: 'recorded only',
        reason,
      });
      notMeasured(testInfo, ppocr);
      return;
    }
    await page.goto('./');
    await waitForRecognition(page);
    await waitForSwActive(page);
    await page.reload();
    await waitForRecognition(page);
    await tipsOff(page);
    await page.evaluate(async () => {
      const recognition = (globalThis as unknown as PerfWindow).__nen.services?.services
        .recognition;
      if (recognition === undefined) throw new Error('No recognition client');
      await recognition.download();
    });
    await expect.poll(() => recognitionKind(page), { timeout: 300_000 }).toBe('ready');
    const warm = ['world', 'tea', 'dots'];
    const lines = ['world', 'tea', 'dots', 'hello world', 'the cat', 'red rose', 'all set'];
    for (let i = 0; i < WARMUPS; i++)
      await recognizeOnce(page, wordBytes(warm[i % warm.length] ?? 'world'));
    const times: number[] = [];
    const errors: number[] = [];
    const texts: string[] = [];
    const clock = loadClock();
    for (let i = 0; i < RUNS; i++) {
      const truth = lines[i % lines.length] ?? 'world';
      const { text, ms } = await recognizeOnce(page, wordBytes(truth));
      const got = normaliseLine(text ?? '');
      times.push(ms);
      errors.push(editDistance(got, truth) / truth.length);
      texts.push(`${truth}=>${got}`);
    }
    const load = clock();
    const modelExtra = {
      model: `${model.id}@${model.revision}`,
      ort: model.ortVersion,
      modelBytes: model.modelBytes,
      ortBytes: model.ortBytes,
    };
    record(testInfo, times, WARMUPS, load, {
      id: 'P-HWR',
      metric: 'per-line',
      name: 'TrOCR line recognition, foreground, synthetic glyph handwriting',
      unit: 'ms',
      target: '<= 800 ms per line',
      reason: 'recognizeLine in the recognition worker (ORT web, WASM), timed in the page',
      extra: { ...modelExtra, lines: RUNS },
      pass: (m) => m.p95 <= 800,
    });
    record(testInfo, errors, WARMUPS, load, {
      id: 'P-HWR',
      metric: 'cer-synthetic',
      name: 'TrOCR character error rate per line, synthetic glyph handwriting',
      unit: 'ratio',
      target: 'recorded only (an IAM CER waits on the owner decision 3A)',
      extra: { ...modelExtra, texts: texts.join(' | ') },
    });
    notMeasured(testInfo, ppocr);
  });

  // eslint-disable-next-line no-empty-pattern -- Playwright needs a destructured first argument; no fixture is used
  test('P-SRCH and P-XFORM: browser rows left to Vitest and the iPad @perf', ({}, testInfo) => {
    notMeasured(testInfo, {
      id: 'P-SRCH',
      metric: 'browser-keystroke-10k',
      name: 'Library search keystroke to results, 10,000 pages, browser',
      unit: 'ms',
      target: '<= 150 ms p95',
      reason:
        'Seeding 10,000 pages through IndexedDB does not fit the bench budget; the Vitest row times the 10k query ' +
        '(src/test/bench/search.bench.ts) and the keystroke figure is an iPad follow-up',
    });
    notMeasured(testInfo, {
      id: 'P-XFORM',
      metric: 'worker-round-trip',
      name: '1,000-stroke transform through the worker, browser',
      unit: 'ms',
      target: '< 20 ms',
      reason:
        'Optional row: the Vitest row times the bake and encode (src/test/ink/ink.bench.ts); a lasso drag of 1,000 ' +
        'strokes on the iPad covers the round trip',
    });
  });

  test('HUD and Export ink trace: ?hud=1&predict=0, the ring, the Settings rows and a local download @perf', async ({
    page,
  }, testInfo) => {
    const opened = await openNotebook(page, 1);
    await tipsOff(page);
    await page.goto(`./?hud=1&predict=0#/n/${encodeURIComponent(opened.notebookId)}`);
    await waitForAppReady(page);
    await page.locator('.viewport canvas.tile.ink').first().waitFor({ state: 'visible' });
    const panel = page.getByTestId('diagnostics-hud');
    await expect(panel).toBeVisible();
    await expect(panel.locator('dd[data-metric="predict"]')).toHaveText('off');
    await installDrivers(page);
    await runStrokes(page, {
      warmups: 0,
      strokes: 3,
      moves: 16,
      stepPx: 10,
      gapMs: 8,
      wetCheck: false,
      layoutSpy: false,
      diagnostics: false,
    });
    expect(await traceEventCount(page), 'the ring holds the strokes').toBeGreaterThan(0);
    // Every HUD label stays clear of its value, also where the value wraps (the Pen row's pose line is wider than
    // the panel): the rendered text boxes of each <dt> and its <dd> never intersect.
    interface TextBox {
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly bottom: number;
      readonly width: number;
      readonly height: number;
    }
    interface HudNode {
      readonly textContent: string | null;
      readonly nextElementSibling: HudNode | null;
    }
    interface HudTextWindow {
      readonly document: {
        querySelectorAll(selector: string): ArrayLike<HudNode>;
        createRange(): {
          selectNodeContents(node: HudNode): void;
          getClientRects(): ArrayLike<TextBox>;
        };
      };
    }
    await expect(panel.locator('dd[data-metric="pen"] span')).toHaveCount(3);
    const covered = await page.evaluate(() => {
      const { document } = globalThis as unknown as HudTextWindow;
      const boxes = (node: HudNode): TextBox[] => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return Array.from(range.getClientRects()).filter((box) => box.width > 0 && box.height > 0);
      };
      const crosses = (a: TextBox, b: TextBox): boolean =>
        a.left < b.right - 0.5 &&
        b.left < a.right - 0.5 &&
        a.top < b.bottom - 0.5 &&
        b.top < a.bottom - 0.5;
      return Array.from(document.querySelectorAll('[data-testid="diagnostics-hud"] dt')).flatMap(
        (label) => {
          const value = label.nextElementSibling;
          if (value === null) return [];
          const valueBoxes = boxes(value);
          const hit = boxes(label).some((a) => valueBoxes.some((b) => crosses(a, b)));
          return hit ? [label.textContent ?? ''] : [];
        },
      );
    });
    expect(covered, 'HUD labels covered by their values').toEqual([]);
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      await shot(page, testInfo, `hud-${scheme}`);
    }
    await setColorScheme(page, 'light');

    // Settings opens over the editor (still mounted, so its ring is what the export saves).
    await page.evaluate(() => {
      (globalThis as unknown as PerfWindow).location.hash = '#/settings/gestures';
    });
    // `?hud=1` alone brings Q1's rows in under the Diagnostics HUD switch, which stays off: the force never writes
    // `diagnostics.hud`.
    const hudSwitch = page.getByTestId('b12-row-hud').getByRole('switch');
    await expect(hudSwitch).toBeVisible();
    await expect(hudSwitch).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('q1-row-prediction').getByRole('switch')).toBeVisible();
    const exportButton = page.getByTestId('q1-export-trace');
    await exportButton.scrollIntoViewIfNeeded();
    for (const scheme of ['light', 'dark'] as const) {
      await setColorScheme(page, scheme);
      await settleTransitions(page);
      await shot(page, testInfo, `settings-q1-rows-${scheme}`);
    }
    await setColorScheme(page, 'light');
    const downloading = page.waitForEvent('download');
    await exportButton.click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^notenoughnotes-\d{8}-\d{6}\.nentrace\.json$/);
    const trace = JSON.parse(readFileSync(await download.path(), 'utf8')) as {
      readonly format?: unknown;
      readonly version?: unknown;
      readonly events?: unknown;
      readonly viewport?: { readonly zoom?: unknown; readonly pageId?: unknown };
    };
    expect(trace.format).toBe('nentrace');
    expect(trace.version).toBe(1);
    expect(Array.isArray(trace.events) ? trace.events.length : 0).toBeGreaterThan(0);
    expect(typeof trace.viewport?.zoom).toBe('number');
    expect(trace.viewport?.pageId).toBe(opened.pageIds[0]);
  });
});
