// @vitest-environment jsdom
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx2D, EngineExtensionContext, TapEvent } from '@/engine/types';

type TapHandler = (tap: TapEvent) => boolean;
import { bakeTransform, TOOL, type PathSink, type StrokeData } from '@/ink';
import { createEmitter } from '@/lib/emitter';
import { AUDIO_ORIGIN, notebookDocId, notebookOf } from '@/model';
import { createTestAudioHarness } from '@/test/audio';
import { createTestServices } from '@/test/services';
import {
  classifyStrokeReplayPhase,
  computeTransitionTimestamps,
  createReplayController,
  nextTransitionAfter,
} from './replay';
// region C6
import {
  dashKit,
  lineStyleOf,
  loadDashKit,
  outlineStroke,
  traceOutline,
  withLineStyle,
  type LineStyle,
} from '@/ink';
// endregion C6
// region C6b
import { arrowKit, loadArrowKit, SHAPE_KIND, shapeSamples, type ShapeFit } from '@/ink';
// Test data only: the arrow fits come from the real arrow module; the replay reads the kit through `arrowKit()`.
import { withArrowheads } from '@/ink/shapes/arrow';
// endregion C6b

function makeStroke(opts: {
  readonly recordingId?: string;
  readonly offsetMs?: number;
  readonly durationMs?: number;
  readonly x?: number;
  readonly y?: number;
  readonly tool?: 1 | 4;
}): StrokeData {
  const x0 = opts.x ?? 40;
  const y0 = opts.y ?? 60;
  const dur = opts.durationMs ?? 400;
  return {
    tool: opts.tool ?? TOOL.ballpoint,
    style: {
      color: '#191820ff',
      width: 2.5,
      stabiliser: 0,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: 1,
    createdAt: { ms: 1_700_000_000_000, counter: 1 },
    ...(opts.recordingId !== undefined && opts.offsetMs !== undefined
      ? { audio: { recordingId: opts.recordingId, offsetMs: opts.offsetMs } }
      : {}),
    pressureMode: 'none',
    samples: {
      x: new Float64Array([x0, x0 + 18, x0 + 36]),
      y: new Float64Array([y0, y0 + 6, y0 + 12]),
      t: new Float64Array([0, Math.floor(dur / 2), dur]),
    },
  };
}

interface DrawOp {
  readonly kind: 'fill' | 'stroke';
  readonly alpha: number;
  readonly fillStyle: string;
  readonly strokeStyle: string;
}

function createSpyCanvas2d(): { readonly ctx2d: Ctx2D; readonly ops: DrawOp[]; clearOps(): void } {
  const ops: DrawOp[] = [];
  let globalAlpha = 1;
  let fillStyle = '#000000';
  let strokeStyle = '#000000';
  let globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  const stack: {
    alpha: number;
    fill: string;
    stroke: string;
    comp: GlobalCompositeOperation;
  }[] = [];

  const mock = {
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(v: number) {
      globalAlpha = v;
    },
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = v;
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string) {
      strokeStyle = v;
    },
    get globalCompositeOperation() {
      return globalCompositeOperation;
    },
    set globalCompositeOperation(v: GlobalCompositeOperation) {
      globalCompositeOperation = v;
    },
    lineWidth: 1,
    lineJoin: 'round',
    lineCap: 'round',
    save() {
      stack.push({
        alpha: globalAlpha,
        fill: fillStyle,
        stroke: strokeStyle,
        comp: globalCompositeOperation,
      });
    },
    restore() {
      const top = stack.pop();
      if (top) {
        globalAlpha = top.alpha;
        fillStyle = top.fill;
        strokeStyle = top.stroke;
        globalCompositeOperation = top.comp;
      }
    },
    setTransform() {
      // no-op
    },
    clearRect() {
      ops.length = 0;
    },
    beginPath() {
      // no-op
    },
    rect() {
      // no-op
    },
    clip() {
      // no-op
    },
    fill() {
      ops.push({ kind: 'fill', alpha: globalAlpha, fillStyle, strokeStyle });
    },
    stroke() {
      ops.push({ kind: 'stroke', alpha: globalAlpha, fillStyle, strokeStyle });
    },
  };

  return {
    ctx2d: mock as unknown as Ctx2D,
    ops,
    clearOps() {
      ops.length = 0;
    },
  };
}

describe('src/features/audio/replay — phase transitions, ref-counted tile exclusion, event-driven redraws, registerTapHandler & 1,000-stroke p95', () => {
  it('classifies future/active/completed monotonically and finds exact next transition timestamps (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 5_000 }),
        fc.integer({ min: 0, max: 110_000 }),
        (offsetMs, durMs, playheadMs) => {
          const ph = classifyStrokeReplayPhase(offsetMs, durMs, playheadMs);
          if (playheadMs < offsetMs) expect(ph).toBe('future');
          else if (playheadMs <= offsetMs + durMs) expect(ph).toBe('active');
          else expect(ph).toBe('completed');

          const transitions = computeTransitionTimestamps([{ offsetMs, durationMs: durMs }]);
          const next = nextTransitionAfter(transitions, playheadMs);
          if (playheadMs < offsetMs) {
            expect(next).toBe(offsetMs);
          } else if (playheadMs <= offsetMs + durMs) {
            expect(next).toBe(offsetMs + durMs + 1);
          } else {
            expect(next).toBeNull();
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('draws 0.25 future / 1.0 active with --accent-wash halo / 1.0 completed, never redraws per-frame, excludes from tiles, and seeks via registerTapHandler to max(0, offsetMs - 2000)', async () => {
    document.documentElement.style.setProperty('--accent-wash', '#BCA5F2');
    document.documentElement.style.setProperty('--accent-highlight', '#9373D1');

    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Replay Notebook' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pageRec = nbAcc.pages.create(undefined, 'system');

      const blobs = new Map<string, Blob>();
      const memBlobStore = {
        put: (b: Blob, mime: string) => {
          const id = `sha_${String(blobs.size + 1).padStart(60, '0')}`;
          blobs.set(id, new Blob([b], { type: mime }));
          return Promise.resolve(id);
        },
        get: (id: string) => Promise.resolve(blobs.get(id) ?? null),
        has: (id: string) => Promise.resolve(blobs.has(id)),
      };

      const shaA = await memBlobStore.put(
        new Blob([new Uint8Array([1, 2])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const shaB = await memBlobStore.put(
        new Blob([new Uint8Array([3, 4])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const recA = nbAcc.recordings.create(
        { id: 'rec_replay_00001', title: 'Rec A' },
        AUDIO_ORIGIN,
      );
      const recB = nbAcc.recordings.create(
        { id: 'rec_replay_00002', title: 'Rec B' },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: shaA, kind: 'audio', mime: 'audio/mp4', bytes: 2 },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: shaB, kind: 'audio', mime: 'audio/mp4', bytes: 2 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        recA.id,
        { blob: shaA, startMs: 0, durationMs: 10_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        recB.id,
        { blob: shaB, startMs: 0, durationMs: 10_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      const strokes = new Map<string, StrokeData>([
        ['s1', makeStroke({ recordingId: recA.id, offsetMs: 1_000, durationMs: 500, x: 50 })],
        ['s2', makeStroke({ recordingId: recA.id, offsetMs: 4_500, durationMs: 500, x: 120 })],
        [
          's_other_rec',
          makeStroke({ recordingId: recB.id, offsetMs: 5_200, durationMs: 300, x: 180 }),
        ],
        ['s_unstamped', makeStroke({ x: 240 })],
      ]);

      const excludedByPage = new Map<string, Set<string>>();
      const pageObs = createEmitter();
      const pagesObs = createEmitter();
      const camObs = createEmitter();
      let registeredTap: TapHandler | null = null;

      const overlayHost = document.createElement('div');
      Object.defineProperty(overlayHost, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768 }),
      });

      const fakePageAcc = {
        strokeIds: () => [...strokes.keys()],
        stroke: () => null,
        observe: (cb: () => void) => pageObs.subscribe(cb),
      };

      const ctx = {
        notebookId: nb.id,
        clock: h.clock,
        overlay: { element: overlayHost },
        pages: {
          list: () => [
            {
              id: pageRec.id,
              size: { w: 612, h: 792 },
              paper: 'white',
            },
          ],
          page: (id: string) => (id === pageRec.id ? fakePageAcc : null),
          notebook: () => nbAcc,
          subscribe: (cb: () => void) => pagesObs.subscribe(cb),
          excludeFromTiles: (pageId: string, ids: Iterable<string>) => {
            const set = new Set(ids);
            excludedByPage.set(pageId, set);
            return () => {
              if (excludedByPage.get(pageId) === set) {
                excludedByPage.delete(pageId);
              }
            };
          },
        },
        hit: {
          stroke: (_pageId: string, strokeId: string) => strokes.get(strokeId) ?? null,
        },
        camera: {
          zoom: () => 1,
          toClient: (_pid: string, pt: { x: number; y: number }) => pt,
          subscribe: (cb: () => void) => camObs.subscribe(cb),
        },
        selection: {
          registerTapHandler: (fn: TapHandler) => {
            registeredTap = fn;
            return () => {
              if (registeredTap === fn) registeredTap = null;
            };
          },
        },
      } as unknown as EngineExtensionContext;

      const harness = createTestAudioHarness({
        ...h.services,
        blobStore: memBlobStore,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const spy2d = createSpyCanvas2d();
      const onSnapshot = vi.fn();
      const controller = createReplayController(ctx, harness.audio, onSnapshot, {
        getContext2d: () => spy2d.ctx2d,
      });

      // Idle initially -> zero tile exclusions, no tap handler
      expect(excludedByPage.size).toBe(0);
      expect(registeredTap).toBeNull();

      // Open playback at 0 ms -> both s1 (1000..1500) and s2 (4500..5000) are Future (0.25 opacity)!
      await harness.audio.play(nb.id, recA.id, 0);
      expect(excludedByPage.get(pageRec.id)).toEqual(new Set(['s1', 's2']));
      expect(registeredTap).not.toBeNull();
      expect(controller.strokeTicks()).toHaveLength(2);
      expect(spy2d.ops.filter((op) => op.kind === 'fill').map((op) => op.alpha)).toEqual([
        0.25, 0.25,
      ]);

      const redrawsAtStart = controller.redrawCount();
      // Advance 600 ms (0 -> 600 ms, no stroke changes phase!) -> ZERO extra overlay redraws!
      h.clock.advance(600);
      expect(controller.redrawCount()).toBe(redrawsAtStart);

      // Advance to 1,200 ms -> s1 is Active (under-halo + 1.0), s2 is Future (0.25)!
      h.clock.advance(600);
      expect(harness.audio.state()).toMatchObject({ kind: 'playing', positionMs: 1_200 });
      const activeFillAlphas = spy2d.ops.filter((op) => op.kind === 'fill').map((op) => op.alpha);
      // s1 under-halo (0.42) + s1 ink (1.0) + s2 future (0.25)
      expect(activeFillAlphas).toEqual([0.42, 1, 0.25]);

      // Advance to 2,100 ms (past 1,000 ms minimum halo for s1, n4) -> s1 is Completed (1.0, no halo), s2 is Future (0.25)!
      h.clock.advance(900);
      expect(spy2d.ops.filter((op) => op.kind === 'fill').map((op) => op.alpha)).toEqual([1, 0.25]);

      // Tap handler on unrecorded stroke or empty canvas returns false (leaves normal selection intact)
      const tapFn = registeredTap as TapHandler | null;
      if (!tapFn) throw new Error('expected registeredTap');
      expect(
        tapFn({
          pageId: pageRec.id,
          at: { x: 10, y: 10 },
          pointerType: 'touch',
          strokeId: null,
          itemId: null,
        }),
      ).toBe(false);
      expect(
        tapFn({
          pageId: pageRec.id,
          at: { x: 240, y: 60 },
          pointerType: 'touch',
          strokeId: 's_unstamped',
          itemId: null,
        }),
      ).toBe(false);

      // Tap s2 (offsetMs = 4,500) -> seeks to max(0, 4500 - 2000) = 2,500 ms + 400 ms flash, returns true!
      expect(
        tapFn({
          pageId: pageRec.id,
          at: { x: 120, y: 60 },
          pointerType: 'touch',
          strokeId: 's2',
          itemId: null,
        }),
      ).toBe(true);
      expect(harness.audio.state()).toMatchObject({ positionMs: 2_500 });
      // Flash draws 0.55 highlight halo on s2; clears after 400 ms!
      expect(spy2d.ops.some((op) => op.alpha === 0.55)).toBe(true);
      h.clock.advance(450);
      expect(spy2d.ops.some((op) => op.alpha === 0.55)).toBe(false);

      // Tap s1 (offsetMs = 1,000) -> clamps to max(0, 1000 - 2000) = 0 ms!
      tapFn({
        pageId: pageRec.id,
        at: { x: 50, y: 60 },
        pointerType: 'touch',
        strokeId: 's1',
        itemId: null,
      });
      expect(harness.audio.state()).toMatchObject({ positionMs: 0 });

      // Tap stroke belonging to ANOTHER recording (recB, offsetMs = 5,200) -> switches recording to recB at 3,200 ms!
      expect(
        tapFn({
          pageId: pageRec.id,
          at: { x: 180, y: 60 },
          pointerType: 'touch',
          strokeId: 's_other_rec',
          itemId: null,
        }),
      ).toBe(true);
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({
          kind: 'playing',
          recordingId: recB.id,
        });
      });

      // Closing player releases tile exclusions and tap handler immediately
      harness.audio.closePlayer();
      expect(excludedByPage.size).toBe(0);
      expect(registeredTap).toBeNull();

      controller.destroy();

      // m1: Lasso move via bakeTransform preserves createdAt/color/width while translating samples;
      // replay cache must rebuild Path2D & bounds at the translated coordinates!
      interface SpyPath extends PathSink {
        readonly minX: number;
        readonly maxX: number;
        readonly minY: number;
        readonly maxY: number;
      }
      const filledPaths: SpyPath[] = [];
      const makeSpyPath = (): SpyPath => {
        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        const see = (x: number, y: number): void => {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        };
        return {
          get minX() {
            return minX;
          },
          get maxX() {
            return maxX;
          },
          get minY() {
            return minY;
          },
          get maxY() {
            return maxY;
          },
          moveTo(x, y) {
            see(x, y);
          },
          lineTo(x, y) {
            see(x, y);
          },
          quadraticCurveTo(cpx, cpy, x, y) {
            see(cpx, cpy);
            see(x, y);
          },
          closePath() {
            // no-op
          },
        };
      };
      const baseCtx2d = spy2d.ctx2d;
      const pathTrackingCtx = Object.create(baseCtx2d) as Ctx2D & {
        fill(path: unknown): void;
      };
      pathTrackingCtx.fill = (path: unknown) => {
        if (path && typeof path === 'object' && 'minX' in path) {
          filledPaths.push(path as SpyPath);
        }
      };

      const moveController = createReplayController(ctx, harness.audio, onSnapshot, {
        getContext2d: () => pathTrackingCtx,
        makePath: makeSpyPath,
      });

      await harness.audio.play(nb.id, recA.id, 0);
      expect(filledPaths.length).toBeGreaterThanOrEqual(2);
      const initialS1MinX = filledPaths[0]?.minX ?? 0;
      expect(initialS1MinX).toBeLessThan(80);

      filledPaths.length = 0;
      const origS1 = strokes.get('s1');
      if (!origS1) throw new Error('missing s1');
      const movedS1 = bakeTransform(origS1, [1, 0, 0, 1, 220, 140]);
      expect(movedS1.createdAt).toEqual(origS1.createdAt);
      expect(movedS1.style.color).toBe(origS1.style.color);
      expect(movedS1.style.width).toBe(origS1.style.width);
      strokes.set('s1', movedS1);
      pageObs.emit();

      expect(filledPaths.length).toBeGreaterThanOrEqual(2);
      expect(filledPaths.some((p) => p.minX > 250 && p.minY > 180)).toBe(true);
      moveController.destroy();

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('redraws 1,000 recorded strokes on a page using cached Path2D outlines with low p95 latency', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Benchmark 1000' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pageRec = nbAcc.pages.create(undefined, 'system');

      const blobs = new Map<string, Blob>();
      const memBlobStore = {
        put: (b: Blob, mime: string) => {
          const id = `sha_b_${String(blobs.size + 1).padStart(58, '0')}`;
          blobs.set(id, new Blob([b], { type: mime }));
          return Promise.resolve(id);
        },
        get: (id: string) => Promise.resolve(blobs.get(id) ?? null),
        has: (id: string) => Promise.resolve(blobs.has(id)),
      };

      const sha = await memBlobStore.put(
        new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const rec = nbAcc.recordings.create({ id: 'rec_bench_1000_s', title: 'Bench' }, AUDIO_ORIGIN);
      nbAcc.registerAsset(
        { sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 3 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        { blob: sha, startMs: 0, durationMs: 600_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      const thousandStrokes = new Map<string, StrokeData>();
      for (let i = 0; i < 1_000; i++) {
        thousandStrokes.set(
          `st_${String(i)}`,
          makeStroke({
            recordingId: rec.id,
            offsetMs: i * 500,
            durationMs: 350,
            x: 24 + (i % 25) * 20,
            y: 24 + Math.floor(i / 25) * 16,
            tool: i % 10 === 0 ? TOOL.highlighter : TOOL.ballpoint,
          }),
        );
      }

      const overlayHost = document.createElement('div');
      Object.defineProperty(overlayHost, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768 }),
      });

      const ctx = {
        notebookId: nb.id,
        clock: h.clock,
        overlay: { element: overlayHost },
        pages: {
          list: () => [{ id: pageRec.id, size: { w: 612, h: 792 }, paper: 'white' }],
          page: () => ({
            strokeIds: () => [...thousandStrokes.keys()],
            stroke: () => null,
            observe: () => () => undefined,
          }),
          notebook: () => nbAcc,
          subscribe: () => () => undefined,
          excludeFromTiles: () => () => undefined,
        },
        hit: {
          stroke: (_pid: string, sid: string) => thousandStrokes.get(sid) ?? null,
        },
        camera: {
          zoom: () => 1,
          toClient: (_pid: string, pt: { x: number; y: number }) => pt,
          subscribe: () => () => undefined,
        },
        selection: {
          registerTapHandler: () => () => undefined,
        },
      } as unknown as EngineExtensionContext;

      const harness = createTestAudioHarness({
        ...h.services,
        blobStore: memBlobStore,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const spy2d = createSpyCanvas2d();
      const controller = createReplayController(ctx, harness.audio, () => undefined, {
        getContext2d: () => spy2d.ctx2d,
      });

      // Initial open populates Path2D cache once
      await harness.audio.play(nb.id, rec.id, 0);

      // Measure 30 subsequent state-transition redraws with 1,000 cached strokes
      const samplesMs: number[] = [];
      for (let step = 1; step <= 30; step++) {
        harness.audio.seek(step * 15_000);
        const t0 = performance.now();
        controller.redrawNow();
        samplesMs.push(performance.now() - t0);
      }
      samplesMs.sort((a, b) => a - b);
      const p95Ms = samplesMs[Math.floor(samplesMs.length * 0.95)] ?? 0;

      // Verify p95 is fast and deterministic (< 8 ms target on cached Path2D; allow generous CI headroom)
      expect(p95Ms).toBeLessThan(25);

      controller.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('m6, m7, n4: uses light-paper lavender halo in dark mode, batches 10 camera moves to 1 redraw per frame, and keeps short-stroke halo >= 1s', async () => {
    const h = await createTestServices();
    const prevTheme = document.documentElement.dataset.theme;
    const prevWash = document.documentElement.style.getPropertyValue('--accent-wash');
    const prevLav300 = document.documentElement.style.getPropertyValue('--nen-lavender-300');
    try {
      document.documentElement.dataset.theme = 'dark';
      document.documentElement.style.setProperty('--accent-wash', '#2e234a');
      document.documentElement.style.setProperty('--nen-lavender-300', '#bca5f2');

      const nb = h.services.library.accessor.notebooks.create({ title: 'Dark Mode Halo' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      const rec = nbAcc.recordings.create({ title: 'Lecture' }, AUDIO_ORIGIN);
      const blobs = new Map<string, Blob>();
      const memBlobStore = {
        ...h.services.blobStore,
        put: (blob: Blob) => {
          const sha256 = `sha_m6_${String(blobs.size)}`;
          blobs.set(sha256, blob);
          return Promise.resolve(sha256);
        },
        get: (sha256: string) => Promise.resolve(blobs.get(sha256) ?? null),
      };
      const blobSha = await memBlobStore.put(
        new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' }),
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        { startMs: 0, durationMs: 10_000, blob: blobSha, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      // n4: brief 100 ms stroke at offset 1,000 ms on white paper
      const dotStroke = makeStroke({ recordingId: rec.id, offsetMs: 1_000, durationMs: 100 });
      const pageRec = {
        id: 'pg_white',
        size: { w: 612, h: 792 },
        paper: 'white',
      };
      const cameraEmitter = createEmitter();
      const pagesEmitter = createEmitter();
      const overlayEl = document.createElement('div');
      Object.defineProperty(overlayEl, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }),
      });

      const ctx = {
        notebookId: nb.id,
        clock: h.clock,
        overlay: { element: overlayEl },
        camera: {
          zoom: () => 1,
          toClient: (_pid: string, pt: { x: number; y: number }) => pt,
          subscribe: (cb: () => void) => cameraEmitter.subscribe(cb),
        },
        pages: {
          notebook: () => nbAcc,
          list: () => [pageRec],
          page: (pid: string) =>
            pid === pageRec.id
              ? {
                  strokeIds: () => ['s_dot'],
                  stroke: () => null,
                  observe: () => () => undefined,
                }
              : null,
          subscribe: (cb: () => void) => pagesEmitter.subscribe(cb),
          excludeFromTiles: () => () => undefined,
        },
        hit: {
          stroke: (_pid: string, sid: string) => (sid === 's_dot' ? dotStroke : null),
        },
        selection: {
          registerTapHandler: () => () => undefined,
        },
      } as unknown as EngineExtensionContext;

      const harness = createTestAudioHarness({
        ...h.services,
        blobStore: memBlobStore,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const spy2d = createSpyCanvas2d();
      const controller = createReplayController(ctx, harness.audio, () => undefined, {
        getContext2d: () => spy2d.ctx2d,
      });

      // Seek to 1,500 ms (500 ms after 100 ms dot started -> still active because of n4 1s min halo!)
      await harness.audio.play(nb.id, rec.id, 1_500);
      const haloOps = spy2d.ops.filter((op) => op.kind === 'fill' && op.alpha === 0.42);
      expect(haloOps).toHaveLength(1);
      // m6: white paper in dark theme uses light-paper lavender (#bca5f2), never dark --accent-wash (#2e234a)
      expect(haloOps[0]?.fillStyle.toLowerCase()).toBe('#bca5f2');

      // m7: 10 camera moves inside one animation frame trigger only 1 redraw (not 10)
      const rafCallbacks: FrameRequestCallback[] = [];
      const rafSpy = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          rafCallbacks.push(cb);
          return rafCallbacks.length;
        });
      const beforeCamera = controller.redrawCount();
      for (let i = 0; i < 10; i++) {
        cameraEmitter.emit();
      }
      expect(controller.redrawCount()).toBe(beforeCamera);
      expect(rafCallbacks).toHaveLength(1);
      rafCallbacks[0]?.(16);
      expect(controller.redrawCount()).toBe(beforeCamera + 1);
      rafSpy.mockRestore();

      controller.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      if (prevTheme === undefined) {
        delete document.documentElement.dataset.theme;
      } else {
        document.documentElement.dataset.theme = prevTheme;
      }
      document.documentElement.style.setProperty('--accent-wash', prevWash);
      document.documentElement.style.setProperty('--nen-lavender-300', prevLav300);
      await h.dispose();
    }
  });
});

// region C6
/** Records a replay path's commands, so a test can compare it with a traced outline (C6 item 14, B8). */
class ReplaySinkRecorder implements PathSink {
  readonly ops: string[] = [];
  moveTo(x: number, y: number): void {
    this.ops.push(`M${x.toFixed(3)},${y.toFixed(3)}`);
  }
  lineTo(x: number, y: number): void {
    this.ops.push(`L${x.toFixed(3)},${y.toFixed(3)}`);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.ops.push(`Q${cpx.toFixed(3)},${cpy.toFixed(3)},${x.toFixed(3)},${y.toFixed(3)}`);
  }
  closePath(): void {
    this.ops.push('Z');
  }
}

function tracedOps(outline: Parameters<typeof traceOutline>[0]): string {
  const sink = new ReplaySinkRecorder();
  traceOutline(outline, sink);
  return sink.ops.join(' ');
}

function moveCount(ops: string | undefined): number {
  return (ops ?? '').split(' ').filter((op) => op.startsWith('M')).length;
}

describe('[C6 item 14, B8] replay paths of dashed and dotted strokes', () => {
  it('traces the solid outline before the dash kit loads, then rebuilds those paths once with the styled outline', async () => {
    // A fresh module graph per test file (vitest isolate), and nothing in this file starts the kit before here.
    expect(dashKit()).toBeNull();
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Dashed replay' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pageRec = nbAcc.pages.create(undefined, 'system');

      const blobs = new Map<string, Blob>();
      const memBlobStore = {
        put: (b: Blob, mime: string) => {
          const id = `sha_b_${String(blobs.size + 1).padStart(58, '0')}`;
          blobs.set(id, new Blob([b], { type: mime }));
          return Promise.resolve(id);
        },
        get: (id: string) => Promise.resolve(blobs.get(id) ?? null),
        has: (id: string) => Promise.resolve(blobs.has(id)),
      };
      const sha = await memBlobStore.put(
        new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const rec = nbAcc.recordings.create(
        { id: 'rec_c6dash_000_s', title: 'Dashes' },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 3 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        { blob: sha, startMs: 0, durationMs: 60_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      const styledStroke = (
        look: LineStyle,
        tool: StrokeData['tool'],
        offsetMs: number,
        x: number,
      ): StrokeData => {
        const base = makeStroke({ recordingId: rec.id, offsetMs, durationMs: 400, x, y: 80 });
        return { ...base, tool, style: withLineStyle(base.style, look) };
      };
      const strokes = new Map<string, StrokeData>([
        ['dashed', styledStroke('dashed', TOOL.ballpoint, 1_000, 40)],
        ['dotted', styledStroke('dotted', TOOL.fineliner, 2_000, 140)],
        ['solid', styledStroke('solid', TOOL.ballpoint, 3_000, 240)],
      ]);
      expect([...strokes.values()].map(lineStyleOf)).toEqual(['dashed', 'dotted', 'solid']);

      const overlayHost = document.createElement('div');
      Object.defineProperty(overlayHost, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768 }),
      });
      const ctx = {
        notebookId: nb.id,
        clock: h.clock,
        overlay: { element: overlayHost },
        pages: {
          list: () => [{ id: pageRec.id, size: { w: 612, h: 792 }, paper: 'white' }],
          page: () => ({
            strokeIds: () => [...strokes.keys()],
            stroke: () => null,
            observe: () => () => undefined,
          }),
          notebook: () => nbAcc,
          subscribe: () => () => undefined,
          excludeFromTiles: () => () => undefined,
        },
        hit: {
          stroke: (_pid: string, sid: string) => strokes.get(sid) ?? null,
        },
        camera: {
          zoom: () => 1,
          toClient: (_pid: string, pt: { x: number; y: number }) => pt,
          subscribe: () => () => undefined,
        },
        selection: {
          registerTapHandler: () => () => undefined,
        },
      } as unknown as EngineExtensionContext;

      const harness = createTestAudioHarness({
        ...h.services,
        blobStore: memBlobStore,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const made: ReplaySinkRecorder[] = [];
      const filled: unknown[] = [];
      const trackingCtx = Object.create(createSpyCanvas2d().ctx2d) as Ctx2D & {
        fill(path: unknown): void;
      };
      trackingCtx.fill = (path: unknown) => {
        filled.push(path);
      };
      const controller = createReplayController(ctx, harness.audio, () => undefined, {
        getContext2d: () => trackingCtx,
        makePath: () => {
          const path = new ReplaySinkRecorder();
          made.push(path);
          return path;
        },
      });
      const opsOf = (path: unknown): string =>
        path instanceof ReplaySinkRecorder ? path.ops.join(' ') : '';
      const solidOps = new Map([...strokes].map(([id, s]) => [id, tracedOps(outlineStroke(s))]));

      // Before the kit loads every stroke draws its solid outline, and nothing throws.
      await harness.audio.play(nb.id, rec.id, 0);
      expect(dashKit()).toBeNull();
      expect(made).toHaveLength(3);
      expect(new Set(filled.map(opsOf))).toEqual(new Set(solidOps.values()));
      const solidPath = made.find((p) => opsOf(p) === solidOps.get('solid'));
      expect(solidPath).toBeDefined();

      const kit = await loadDashKit();
      if (kit === null) throw new Error('the dash kit did not load');
      const styledOps = new Map(
        [...strokes].map(([id, s]) => [id, tracedOps(kit.styledOutline(s))]),
      );
      for (const id of ['dashed', 'dotted']) {
        expect(styledOps.get(id), id).not.toBe(solidOps.get(id));
        expect(moveCount(styledOps.get(id)), id).toBeGreaterThan(moveCount(solidOps.get(id)) + 1);
      }
      expect(styledOps.get('solid')).toBe(solidOps.get('solid'));

      // The next redraw rebuilds the two solid stand-ins with the styled outline and keeps the solid stroke's path.
      filled.length = 0;
      controller.redrawNow();
      expect(made).toHaveLength(5);
      expect(new Set(filled.map(opsOf))).toEqual(new Set(styledOps.values()));
      expect(filled).toContain(solidPath);

      // Rebuilt once: later redraws reuse the styled paths.
      filled.length = 0;
      controller.redrawNow();
      expect(made).toHaveLength(5);
      expect(new Set(filled.map(opsOf))).toEqual(new Set(styledOps.values()));

      controller.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
// endregion C6

// region C6b
describe('[C6b T14m] replay paths of dashed and dotted arrows', () => {
  it('traces dashed heads until the arrow kit loads, then rebuilds those paths once with whole heads', async () => {
    // Nothing in this file loads the arrow kit; the dash kit is in, as it is once the editor has opened.
    expect(arrowKit()).toBeNull();
    const dash = await loadDashKit();
    if (dash === null) throw new Error('the dash kit did not load');
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Arrow replay' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pageRec = nbAcc.pages.create(undefined, 'system');
      const blobs = new Map<string, Blob>();
      const memBlobStore = {
        put: (b: Blob, mime: string) => {
          const id = `sha_b_${String(blobs.size + 1).padStart(58, '0')}`;
          blobs.set(id, new Blob([b], { type: mime }));
          return Promise.resolve(id);
        },
        get: (id: string) => Promise.resolve(blobs.get(id) ?? null),
        has: (id: string) => Promise.resolve(blobs.has(id)),
      };
      const sha = await memBlobStore.put(
        new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const rec = nbAcc.recordings.create(
        { id: 'rec_c6barrow_0_s', title: 'Arrows' },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 3 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        rec.id,
        { blob: sha, startMs: 0, durationMs: 60_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      /** A replayed stroke drawn `look`; with `heads`, snapped to an arrow along y = `y` with both heads. */
      const replayed = (
        look: LineStyle,
        offsetMs: number,
        y: number,
        heads: boolean,
      ): StrokeData => {
        const base = makeStroke({ recordingId: rec.id, offsetMs, durationMs: 400, x: 40, y });
        const raw = { ...base, style: withLineStyle(base.style, look) };
        if (!heads) return raw;
        const shaft: ShapeFit = { kind: SHAPE_KIND.line, params: [60, y, 400, y] };
        const s = shapeSamples(withArrowheads(shaft, { start: true, end: true }, 2.5), raw);
        if (s === null) throw new Error('invalid fit');
        return s;
      };
      const strokes = new Map<string, StrokeData>([
        ['dashed arrow', replayed('dashed', 1_000, 80, true)],
        ['dotted arrow', replayed('dotted', 2_000, 180, true)],
        ['dashed', replayed('dashed', 3_000, 280, false)],
      ]);

      const overlayHost = document.createElement('div');
      Object.defineProperty(overlayHost, 'getBoundingClientRect', {
        value: () => ({ left: 0, top: 0, width: 1024, height: 768, right: 1024, bottom: 768 }),
      });
      const ctx = {
        notebookId: nb.id,
        clock: h.clock,
        overlay: { element: overlayHost },
        pages: {
          list: () => [{ id: pageRec.id, size: { w: 612, h: 792 }, paper: 'white' }],
          page: () => ({
            strokeIds: () => [...strokes.keys()],
            stroke: () => null,
            observe: () => () => undefined,
          }),
          notebook: () => nbAcc,
          subscribe: () => () => undefined,
          excludeFromTiles: () => () => undefined,
        },
        hit: { stroke: (_pid: string, sid: string) => strokes.get(sid) ?? null },
        camera: {
          zoom: () => 1,
          toClient: (_pid: string, pt: { x: number; y: number }) => pt,
          subscribe: () => () => undefined,
        },
        selection: { registerTapHandler: () => () => undefined },
      } as unknown as EngineExtensionContext;

      const harness = createTestAudioHarness({
        ...h.services,
        blobStore: memBlobStore,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      const made: ReplaySinkRecorder[] = [];
      const filled: unknown[] = [];
      const trackingCtx = Object.create(createSpyCanvas2d().ctx2d) as Ctx2D & {
        fill(path: unknown): void;
      };
      trackingCtx.fill = (path: unknown) => {
        filled.push(path);
      };
      const controller = createReplayController(ctx, harness.audio, () => undefined, {
        getContext2d: () => trackingCtx,
        makePath: () => {
          const path = new ReplaySinkRecorder();
          made.push(path);
          return path;
        },
      });
      const opsOf = (path: unknown): string =>
        path instanceof ReplaySinkRecorder ? path.ops.join(' ') : '';
      const dashedOps = new Map(
        [...strokes].map(([id, s]) => [id, tracedOps(dash.dashOutline(s))]),
      );

      // Before the arrow kit loads each stroke draws its dashes and dots, the arrows' heads included.
      await harness.audio.play(nb.id, rec.id, 0);
      expect(arrowKit()).toBeNull();
      expect(made).toHaveLength(3);
      expect(new Set(filled.map(opsOf))).toEqual(new Set(dashedOps.values()));
      const plainPath = made.find((p) => opsOf(p) === dashedOps.get('dashed'));
      expect(plainPath).toBeDefined();

      expect(await loadArrowKit()).not.toBeNull();
      const wholeOps = new Map(
        [...strokes].map(([id, s]) => [id, tracedOps(dash.styledOutline(s))]),
      );
      for (const id of ['dashed arrow', 'dotted arrow']) {
        expect(moveCount(wholeOps.get(id)), id).toBeLessThan(moveCount(dashedOps.get(id)));
      }
      expect(wholeOps.get('dashed')).toBe(dashedOps.get('dashed'));

      // The next redraw rebuilds the two arrows' paths with whole heads and keeps the plain dashed stroke's path.
      filled.length = 0;
      controller.redrawNow();
      expect(made).toHaveLength(5);
      expect(new Set(filled.map(opsOf))).toEqual(new Set(wholeOps.values()));
      expect(filled).toContain(plainPath);

      // Rebuilt once: later redraws reuse them.
      filled.length = 0;
      controller.redrawNow();
      expect(made).toHaveLength(5);

      controller.destroy();
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
// endregion C6b
