import '@/ui/strings/registerEditor';
import {
  canRender,
  decodeStroke,
  highlighterComposite,
  OUTLINE_FILL_RULE,
  outlineStroke,
  resolveInkColor,
  splitInkHex,
  strokeBounds,
  TOOL,
  traceOutline,
  type PathSink,
  type StrokeData,
} from '@/ink';
import { monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type { Point, Rect, Unsubscribe } from '@/lib/pure/geometry';
import { isPurgeValid, isTrashed } from '@/model';
import type { Ctx2D, EngineExtensionContext, TapEvent } from '@/engine/types';
import {
  dismissTapHintStorage,
  MIN_HALO_DURATION_MS,
  REPLAY_ACTIVE_OPACITY,
  REPLAY_COMPLETED_OPACITY,
  REPLAY_FUTURE_OPACITY,
  TAP_FLASH_DURATION_MS,
  TAP_SEEK_LEAD_IN_MS,
  type AudioService,
} from './constants';
// region C6
import { arrowKit, dashKit, lineStyleOf, needsArrowKit } from '@/ink';

/** Replay paths of dashed or dotted strokes traced solid before the dash kit loaded (C6 split): rebuilt once it has. */
const solidFallbacks = new WeakSet<PathSink>();
// region C6b
/** Replay paths of dashed or dotted polylines traced before the arrow kit loaded (C6b T14m): rebuilt once it has. */
const headFallbacks = new WeakSet<PathSink>();
// endregion C6b
// endregion C6

export type ReplayStrokePhase = 'future' | 'active' | 'completed';

/**
 * Pure classification of a recorded stroke's replay state at `playheadMs` (`B8.md` §5, A7):
 * - Future (`playheadMs < offsetMs`) -> `0.25` opacity
 * - Active (`offsetMs <= playheadMs <= offsetMs + strokeDurationMs`) -> `1.0` over `--accent-wash` under-halo
 * - Completed (`playheadMs > offsetMs + strokeDurationMs`) -> `1.0` opacity
 */
export function classifyStrokeReplayPhase(
  offsetMs: number,
  strokeDurationMs: number,
  playheadMs: number,
): ReplayStrokePhase {
  if (playheadMs < offsetMs) {
    return 'future';
  }
  if (playheadMs <= offsetMs + Math.max(0, strokeDurationMs)) {
    return 'active';
  }
  return 'completed';
}

export function strokeDurationOf(stroke: StrokeData): number {
  const len = stroke.samples.t.length;
  if (len === 0) return 0;
  return Math.max(0, stroke.samples.t[len - 1] ?? 0);
}

/**
 * Computes sorted unique playhead timestamps where at least one recorded stroke changes phase.
 * Used to schedule exact transition timers so ZERO per-frame overlay redraws occur (`A7`).
 */
export function computeTransitionTimestamps(
  strokes: readonly { readonly offsetMs: number; readonly durationMs: number }[],
): readonly number[] {
  const points = new Set<number>();
  for (const s of strokes) {
    points.add(Math.max(0, Math.round(s.offsetMs)));
    points.add(Math.max(0, Math.round(s.offsetMs + Math.max(0, s.durationMs))) + 1);
  }
  return [...points].sort((a, b) => a - b);
}

/** Binary search for the smallest transition timestamp strictly greater than `playheadMs`. */
export function nextTransitionAfter(
  transitions: readonly number[],
  playheadMs: number,
): number | null {
  let lo = 0;
  let hi = transitions.length - 1;
  let ans: number | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const val = transitions[mid];
    if (val !== undefined && val > playheadMs) {
      ans = val;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

interface CachedReplayStroke {
  readonly pageId: string;
  readonly strokeId: string;
  readonly data: StrokeData;
  readonly offsetMs: number;
  readonly durationMs: number;
  /** Effective halo duration (>= MIN_HALO_DURATION_MS or until next stroke starts, n4). */
  haloDurationMs: number;
  readonly bbox: Rect;
  /** Cached page-space Path2D (or PathSink in recording tests) so outlines are never recomputed on redraw! */
  path: PathSink | null;
}

/** Computes effective halo duration for a stroke so brief dots/ticks stay visible (n4). */
export function effectiveHaloDurationMs(
  strokeDurationMs: number,
  offsetMs: number,
  nextStrokeOffsetMs: number | null,
): number {
  const raw = Math.max(0, strokeDurationMs);
  if (nextStrokeOffsetMs !== null && nextStrokeOffsetMs > offsetMs) {
    const gap = nextStrokeOffsetMs - offsetMs;
    return Math.max(raw, Math.min(MIN_HALO_DURATION_MS, gap));
  }
  return Math.max(raw, MIN_HALO_DURATION_MS);
}

export interface ReplayHost {
  readonly makePath?: () => PathSink;
  readonly getContext2d?: (canvas: HTMLCanvasElement) => Ctx2D | null;
}

export interface ReplayController {
  strokeTicks(): readonly number[];
  redrawCount(): number;
  lastRedrawMs(): number;
  /** Exposes manual redraw for unit benchmarks (e.g. 1,000-stroke p95 measurement). */
  redrawNow(): void;
  destroy(): void;
}

function defaultMakePath(): PathSink {
  if (typeof Path2D === 'function') {
    return new Path2D();
  }
  return {
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
  };
}

function resolvePageTone(paper: string): 'light' | 'dark' {
  return paper === 'dark' || paper === 'oled' || paper === 'slate' ? 'dark' : 'light';
}

function resolveDarkPaperHex(paper: string): string | undefined {
  if (paper === 'oled') return '#000000';
  if (paper === 'dark' || paper === 'slate') return '#222129';
  return undefined;
}

export function createReplayController(
  ctx: EngineExtensionContext,
  audio: AudioService,
  onSnapshotChanged: () => void,
  host: ReplayHost = {},
): ReplayController {
  const doc = ctx.overlay.element.ownerDocument;
  const win = doc.defaultView;
  const makePath = host.makePath ?? defaultMakePath;

  let activeRecordingId: string | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let canvasCtx: Ctx2D | null = null;

  const pageExclusions = new Map<string, Unsubscribe>();
  const pageObservers = new Map<string, Unsubscribe>();
  const cachedByPage = new Map<string, CachedReplayStroke[]>();
  let allStrokes: CachedReplayStroke[] = [];
  let transitions: readonly number[] = [];
  let ticks: readonly number[] = [];
  let lastPhaseSignature = '';

  let cancelTransitionTimer: TimerCancel | null = null;
  let cancelFlashTimer: TimerCancel | null = null;
  let flashedStroke: { readonly pageId: string; readonly strokeId: string } | null = null;
  let unsubTapHandler: Unsubscribe | null = null;

  // m7: batch camera redraws to 1/frame and cache overlay rect & tone-aware halo colours
  let cameraRafId: number | null = null;
  let cachedOverlayRect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null = null;
  let cachedToneColors: {
    readonly lightWash: string;
    readonly lightFlash: string;
    readonly darkWash: string;
    readonly darkFlash: string;
  } | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let themeObserver: MutationObserver | null = null;

  let redraws = 0;
  let lastDrawDurationMs = 0;
  let destroyed = false;

  function readCssToken(name: string, fallbackHex: string): string {
    if (!win || typeof win.getComputedStyle !== 'function') {
      return fallbackHex;
    }
    const style = win.getComputedStyle(doc.documentElement);
    return style.getPropertyValue(name).trim() || fallbackHex;
  }

  function getToneColors(): {
    readonly lightWash: string;
    readonly lightFlash: string;
    readonly darkWash: string;
    readonly darkFlash: string;
  } {
    // m6: pick halo & flash colours by page tone (light paper vs dark paper), never app-theme --accent-wash
    cachedToneColors ??= {
      lightWash: readCssToken('--nen-lavender-300', '#bca5f2'),
      lightFlash: readCssToken('--nen-lavender-500', '#9373d1'),
      darkWash: readCssToken('--nen-lavender-400', '#a88be3'),
      darkFlash: readCssToken('--nen-lavender-300', '#bca5f2'),
    };
    return cachedToneColors;
  }

  function getOverlayRect(): {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } {
    if (cachedOverlayRect === null) {
      const r = ctx.overlay.element.getBoundingClientRect();
      cachedOverlayRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    return cachedOverlayRect;
  }

  function invalidateOverlayRect(): void {
    cachedOverlayRect = null;
  }

  function cancelCameraRaf(): void {
    if (cameraRafId !== null) {
      if (win && typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(cameraRafId);
      } else if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(cameraRafId);
      }
      cameraRafId = null;
    }
  }

  function scheduleCameraRedraw(): void {
    if (destroyed || activeRecordingId === null || cameraRafId !== null) return;
    const onFrame = (): void => {
      cameraRafId = null;
      if (!destroyed && activeRecordingId !== null) {
        drawOverlay(currentPlayheadMs(), true);
      }
    };
    if (win && typeof win.requestAnimationFrame === 'function') {
      cameraRafId = win.requestAnimationFrame(onFrame);
    } else if (typeof globalThis.requestAnimationFrame === 'function') {
      cameraRafId = globalThis.requestAnimationFrame(onFrame);
    } else {
      drawOverlay(currentPlayheadMs(), true);
    }
  }

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      invalidateOverlayRect();
    });
    resizeObserver.observe(ctx.overlay.element);
  }
  const onWinResize = (): void => {
    invalidateOverlayRect();
  };
  win?.addEventListener('resize', onWinResize);
  if (typeof MutationObserver === 'function') {
    themeObserver = new MutationObserver(() => {
      cachedToneColors = null;
    });
    themeObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class', 'style'],
    });
  }

  function clearTransitionTimer(): void {
    cancelTransitionTimer?.();
    cancelTransitionTimer = null;
  }

  function clearFlashTimer(): void {
    cancelFlashTimer?.();
    cancelFlashTimer = null;
    flashedStroke = null;
  }

  function releaseAllPageBindings(): void {
    for (const off of pageExclusions.values()) off();
    pageExclusions.clear();
    for (const off of pageObservers.values()) off();
    pageObservers.clear();
    cachedByPage.clear();
    allStrokes = [];
    transitions = [];
    ticks = [];
    lastPhaseSignature = '';
  }

  function teardownCanvasAndTap(): void {
    cancelCameraRaf();
    clearTransitionTimer();
    clearFlashTimer();
    unsubTapHandler?.();
    unsubTapHandler = null;
    releaseAllPageBindings();
    invalidateOverlayRect();
    if (canvas !== null) {
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
      canvas = null;
      canvasCtx = null;
    }
  }

  function ensureCanvas(): Ctx2D | null {
    if (canvas === null) {
      canvas = doc.createElement('canvas');
      canvas.dataset.testid = 'nen-audio-replay-canvas';
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      });
      ctx.overlay.element.prepend(canvas);
    }
    canvasCtx ??= host.getContext2d ? host.getContext2d(canvas) : canvas.getContext('2d');
    return canvasCtx;
  }

  function getOrBuildPath(entry: CachedReplayStroke): PathSink | null {
    // region C6
    if (entry.path !== null && solidFallbacks.has(entry.path) && dashKit() !== null)
      entry.path = null;
    // region C6b
    if (entry.path !== null && headFallbacks.has(entry.path) && arrowKit() !== null)
      entry.path = null;
    // endregion C6b
    // endregion C6
    if (entry.path !== null) return entry.path;
    // region C6
    if (lineStyleOf(entry.data) !== 'solid') {
      const kit = dashKit();
      const dashed = makePath();
      traceOutline(
        kit === null ? outlineStroke(entry.data) : kit.styledOutline(entry.data),
        dashed,
      );
      if (kit === null) solidFallbacks.add(dashed);
      else if (needsArrowKit(entry.data) && arrowKit() === null) headFallbacks.add(dashed);
      entry.path = dashed;
      return dashed;
    }
    // endregion C6
    const outline = outlineStroke(entry.data);
    const p = makePath();
    traceOutline(outline, p);
    entry.path = p;
    return p;
  }

  function rebuildDerivedTables(durationMs: number): void {
    const flat: CachedReplayStroke[] = [];
    for (const pageRec of ctx.pages.list()) {
      const list = cachedByPage.get(pageRec.id);
      if (list) {
        flat.push(...list);
      }
    }
    // n4: compute effective halo duration (>= MIN_HALO_DURATION_MS or until next stroke starts)
    const byOffset = [...flat].sort((a, b) => a.offsetMs - b.offsetMs);
    for (let i = 0; i < byOffset.length; i++) {
      const cur = byOffset[i];
      if (!cur) continue;
      let nextOffset: number | null = null;
      for (let j = i + 1; j < byOffset.length; j++) {
        const candidate = byOffset[j];
        if (candidate && candidate.offsetMs > cur.offsetMs) {
          nextOffset = candidate.offsetMs;
          break;
        }
      }
      cur.haloDurationMs = effectiveHaloDurationMs(cur.durationMs, cur.offsetMs, nextOffset);
    }

    allStrokes = flat;
    transitions = computeTransitionTimestamps(
      flat.map((s) => ({ offsetMs: s.offsetMs, durationMs: s.haloDurationMs })),
    );

    if (durationMs > 0 && flat.length > 0) {
      const bucketed = new Set<number>();
      for (const s of flat) {
        const ratio = Math.max(0, Math.min(1, s.offsetMs / durationMs));
        bucketed.add(Math.round(ratio * 200) / 200);
      }
      ticks = [...bucketed].sort((a, b) => a - b);
    } else {
      ticks = [];
    }
  }

  function indexPageStrokes(pageId: string, recordingId: string): void {
    const prevExcl = pageExclusions.get(pageId);
    prevExcl?.();
    pageExclusions.delete(pageId);

    const pageAcc = ctx.pages.page(pageId);
    if (pageAcc === null) {
      cachedByPage.delete(pageId);
      return;
    }

    const previousMap = new Map<string, CachedReplayStroke>();
    for (const old of cachedByPage.get(pageId) ?? []) {
      previousMap.set(old.strokeId, old);
    }

    const matchedIds: string[] = [];
    const matchedEntries: CachedReplayStroke[] = [];

    for (const strokeId of pageAcc.strokeIds()) {
      const liveStroke = ctx.hit.stroke(pageId, strokeId);
      let decoded: StrokeData | null = liveStroke;
      if (decoded === null) {
        const raw = pageAcc.stroke(strokeId);
        if (raw !== null) {
          const r = decodeStroke(raw);
          if (r.ok && canRender(r.stroke)) {
            decoded = r.stroke;
          }
        }
      }
      if (decoded?.audio?.recordingId !== recordingId || !canRender(decoded)) {
        continue;
      }

      matchedIds.push(strokeId);
      const nextBbox = strokeBounds(decoded);
      const prev = previousMap.get(strokeId);
      const sampleLen = decoded.samples.x.length;
      const sameGeometry =
        prev !== undefined &&
        (prev.data === decoded ||
          (prev.data.samples.x.length === sampleLen &&
            prev.data.samples.x[0] === decoded.samples.x[0] &&
            prev.data.samples.y[0] === decoded.samples.y[0] &&
            prev.data.samples.x[sampleLen - 1] === decoded.samples.x[sampleLen - 1] &&
            prev.data.samples.y[sampleLen - 1] === decoded.samples.y[sampleLen - 1] &&
            prev.bbox.x === nextBbox.x &&
            prev.bbox.y === nextBbox.y &&
            prev.bbox.w === nextBbox.w &&
            prev.bbox.h === nextBbox.h));

      if (
        prev !== undefined &&
        sameGeometry &&
        prev.data.createdAt.ms === decoded.createdAt.ms &&
        prev.data.createdAt.counter === decoded.createdAt.counter &&
        prev.data.style.color === decoded.style.color &&
        prev.data.style.width === decoded.style.width
      ) {
        matchedEntries.push(prev);
      } else {
        matchedEntries.push({
          pageId,
          strokeId,
          data: decoded,
          offsetMs: decoded.audio.offsetMs,
          durationMs: strokeDurationOf(decoded),
          haloDurationMs: Math.max(strokeDurationOf(decoded), MIN_HALO_DURATION_MS),
          bbox: nextBbox,
          path: null,
        });
      }
    }

    cachedByPage.set(pageId, matchedEntries);
    if (matchedIds.length > 0) {
      pageExclusions.set(pageId, ctx.pages.excludeFromTiles(pageId, matchedIds));
    }
  }

  function syncOpenPages(recordingId: string, durationMs: number): void {
    const openIds = new Set<string>();
    for (const p of ctx.pages.list()) {
      if (ctx.pages.page(p.id) !== null) {
        openIds.add(p.id);
      }
    }

    for (const [pid, off] of pageObservers.entries()) {
      if (!openIds.has(pid)) {
        off();
        pageObservers.delete(pid);
        pageExclusions.get(pid)?.();
        pageExclusions.delete(pid);
        cachedByPage.delete(pid);
      }
    }

    for (const pid of openIds) {
      if (!pageObservers.has(pid)) {
        const pageAcc = ctx.pages.page(pid);
        if (pageAcc !== null) {
          indexPageStrokes(pid, recordingId);
          const off = pageAcc.observe(() => {
            if (destroyed || activeRecordingId !== recordingId) return;
            indexPageStrokes(pid, recordingId);
            const st = audio.state();
            const dur = st.kind === 'playing' || st.kind === 'pausedPlayback' ? st.durationMs : 0;
            rebuildDerivedTables(dur);
            drawOverlay(currentPlayheadMs(), true);
            scheduleNextTransition();
            onSnapshotChanged();
          });
          pageObservers.set(pid, off);
        }
      }
    }

    rebuildDerivedTables(durationMs);
  }

  function currentPlayheadMs(): number {
    const st = audio.state();
    if (
      (st.kind === 'playing' || st.kind === 'pausedPlayback') &&
      st.notebookId === ctx.notebookId
    ) {
      return st.positionMs;
    }
    return 0;
  }

  function computePhaseSignature(playheadMs: number): string {
    let futureCount = 0;
    let activeIds = '';
    for (const s of allStrokes) {
      const ph = classifyStrokeReplayPhase(s.offsetMs, s.haloDurationMs, playheadMs);
      if (ph === 'future') {
        futureCount += 1;
      } else if (ph === 'active') {
        activeIds += `${s.strokeId},`;
      }
    }
    const flashKey = flashedStroke ? `${flashedStroke.pageId}:${flashedStroke.strokeId}` : '';
    return `${String(futureCount)}|${activeIds}|${flashKey}`;
  }

  function pageOriginInOverlay(pageId: string): Point | null {
    const clientOrigin = ctx.camera.toClient(pageId, { x: 0, y: 0 });
    if (clientOrigin === null) return null;
    const overlayRect = getOverlayRect();
    return {
      x: clientOrigin.x - overlayRect.left,
      y: clientOrigin.y - overlayRect.top,
    };
  }

  function drawOverlay(playheadMs: number, forceRedraw: boolean): void {
    if (destroyed || activeRecordingId === null) return;

    const sig = computePhaseSignature(playheadMs);
    if (!forceRedraw && sig === lastPhaseSignature) {
      return;
    }
    lastPhaseSignature = sig;

    const t0 = monotonicNow(ctx.clock);
    const c = ensureCanvas();
    if (c === null || canvas === null) return;

    const overlayRect = getOverlayRect();
    const cssW = Math.max(1, Math.round(overlayRect.width || (win?.innerWidth ?? 1024)));
    const cssH = Math.max(1, Math.round(overlayRect.height || (win?.innerHeight ?? 768)));
    const dpr = Math.max(1, win?.devicePixelRatio ?? 1);
    const widthPx = Math.round(cssW * dpr);
    const heightPx = Math.round(cssH * dpr);

    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, widthPx, heightPx);

    const zoom = ctx.camera.zoom();
    const toneColors = getToneColors();

    for (const pageRec of ctx.pages.list()) {
      const entries = cachedByPage.get(pageRec.id);
      if (!entries || entries.length === 0) continue;

      const origin = pageOriginInOverlay(pageRec.id);
      if (origin === null) continue;

      // Viewport culling at page level
      const pageW = pageRec.size.w * zoom;
      const pageH = pageRec.size.h * zoom;
      if (origin.x + pageW < 0 || origin.x > cssW || origin.y + pageH < 0 || origin.y > cssH) {
        continue;
      }

      const tone = resolvePageTone(pageRec.paper);
      const washColor = tone === 'dark' ? toneColors.darkWash : toneColors.lightWash;
      const flashColor = tone === 'dark' ? toneColors.darkFlash : toneColors.lightFlash;
      const darkHex = resolveDarkPaperHex(pageRec.paper);
      const hlSpec = highlighterComposite(tone);

      c.save();
      // Clip to page box in screen space and set page-pt transform
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.beginPath();
      c.rect(origin.x, origin.y, pageW, pageH);
      c.clip();
      const scale = zoom * dpr;
      c.setTransform(scale, 0, 0, scale, origin.x * dpr, origin.y * dpr);

      for (const entry of entries) {
        // Frustum cull individual strokes in page pt
        const sx1 = origin.x + entry.bbox.x * zoom;
        const sy1 = origin.y + entry.bbox.y * zoom;
        const sx2 = sx1 + entry.bbox.w * zoom;
        const sy2 = sy1 + entry.bbox.h * zoom;
        if (sx2 < -16 || sx1 > cssW + 16 || sy2 < -16 || sy1 > cssH + 16) {
          continue;
        }

        const path = getOrBuildPath(entry);
        if (path === null) continue;

        const phase = classifyStrokeReplayPhase(entry.offsetMs, entry.haloDurationMs, playheadMs);
        const opacity =
          phase === 'future'
            ? REPLAY_FUTURE_OPACITY
            : phase === 'active'
              ? REPLAY_ACTIVE_OPACITY
              : REPLAY_COMPLETED_OPACITY;

        const isFlashed =
          flashedStroke?.pageId === entry.pageId && flashedStroke.strokeId === entry.strokeId;

        // Calm `--accent-wash` under-halo for active strokes, or `--accent-highlight` pulse on tap-seek
        if (phase === 'active' || isFlashed) {
          c.save();
          c.globalAlpha = isFlashed ? 0.55 : 0.42;
          c.strokeStyle = isFlashed ? flashColor : washColor;
          c.fillStyle = isFlashed ? flashColor : washColor;
          c.lineWidth = Math.max(6, entry.data.style.width + 6);
          c.lineJoin = 'round';
          c.lineCap = 'round';
          if (typeof (c as Partial<CanvasRenderingContext2D>).stroke === 'function') {
            c.stroke(path as Path2D);
          }
          c.fill(path as Path2D, OUTLINE_FILL_RULE);
          c.restore();
        }

        const isHl = entry.data.tool === TOOL.highlighter;
        const role = isHl ? 'highlighter' : 'pen';
        let resolvedColor: string;
        try {
          resolvedColor =
            darkHex === undefined
              ? resolveInkColor(entry.data.style.color, tone, role)
              : resolveInkColor(entry.data.style.color, tone, role, darkHex);
        } catch {
          resolvedColor = entry.data.style.color;
        }

        c.save();
        if (isHl) {
          c.globalCompositeOperation = hlSpec.blend;
          c.globalAlpha = hlSpec.alpha * opacity;
          c.fillStyle = splitInkHex(resolvedColor).rgb;
        } else {
          c.globalAlpha = opacity;
          c.fillStyle = resolvedColor;
        }
        c.fill(path as Path2D, OUTLINE_FILL_RULE);
        c.restore();
      }

      c.restore();
    }

    redraws += 1;
    lastDrawDurationMs = Math.max(0, monotonicNow(ctx.clock) - t0);
  }

  function scheduleNextTransition(): void {
    clearTransitionTimer();
    if (destroyed || activeRecordingId === null) return;
    const st = audio.state();
    if (st.kind !== 'playing' || st.notebookId !== ctx.notebookId) {
      return;
    }
    const nextMs = nextTransitionAfter(transitions, st.positionMs);
    if (nextMs === null) return;

    const deltaWallMs = Math.max(8, Math.ceil((nextMs - st.positionMs) / st.rate));
    cancelTransitionTimer = scheduleClockTimer(ctx.clock, deltaWallMs, () => {
      cancelTransitionTimer = null;
      if (destroyed || activeRecordingId === null) return;
      drawOverlay(currentPlayheadMs(), false);
      scheduleNextTransition();
    });
  }

  function handleTap(tap: TapEvent): boolean {
    if (destroyed || activeRecordingId === null || tap.strokeId === null) {
      return false;
    }
    const stroke = ctx.hit.stroke(tap.pageId, tap.strokeId);
    const audioRef = stroke?.audio;
    if (!audioRef) {
      return false;
    }
    const nbAcc = ctx.pages.notebook();
    const rec = nbAcc?.recordings.get(audioRef.recordingId) ?? null;
    if (rec === null || isTrashed(rec) || isPurgeValid(rec)) {
      return false;
    }

    const targetMs = Math.max(0, audioRef.offsetMs - TAP_SEEK_LEAD_IN_MS);

    // Trigger 400 ms `--accent-highlight` pulse (static immediate flash cleared cleanly after 400 ms)
    clearFlashTimer();
    flashedStroke = { pageId: tap.pageId, strokeId: tap.strokeId };

    if (audioRef.recordingId !== activeRecordingId) {
      void audio.play(ctx.notebookId, audioRef.recordingId, targetMs);
    } else {
      audio.seek(targetMs);
    }

    drawOverlay(targetMs, true);
    cancelFlashTimer = scheduleClockTimer(ctx.clock, TAP_FLASH_DURATION_MS, () => {
      cancelFlashTimer = null;
      flashedStroke = null;
      if (!destroyed && activeRecordingId !== null) {
        drawOverlay(currentPlayheadMs(), true);
      }
    });

    // m1: hide the tap-to-seek hint after the first successful stroke tap
    dismissTapHintStorage();
    onSnapshotChanged();

    return true;
  }

  let prevPositionMs = -1;
  let prevPlaying = false;
  let prevRate = 1;

  function syncWithAudioState(): void {
    if (destroyed) return;
    const st = audio.state();
    const isOpenForThisNotebook =
      (st.kind === 'playing' || st.kind === 'pausedPlayback') && st.notebookId === ctx.notebookId;

    if (!isOpenForThisNotebook) {
      if (activeRecordingId !== null) {
        activeRecordingId = null;
        prevPositionMs = -1;
        prevPlaying = false;
        teardownCanvasAndTap();
        onSnapshotChanged();
      }
      return;
    }

    const recordingChanged = st.recordingId !== activeRecordingId;
    if (recordingChanged) {
      teardownCanvasAndTap();
      activeRecordingId = st.recordingId;
      unsubTapHandler = ctx.selection.registerTapHandler(handleTap);
      syncOpenPages(st.recordingId, st.durationMs);
      drawOverlay(st.positionMs, true);
      prevPositionMs = st.positionMs;
      prevPlaying = st.kind === 'playing';
      prevRate = st.rate;
      scheduleNextTransition();
      onSnapshotChanged();
      return;
    }

    const nowPlaying = st.kind === 'playing';
    const jumped = Math.abs(st.positionMs - prevPositionMs) > 250 || !nowPlaying;
    const rateChanged = st.rate !== prevRate;
    const playStateChanged = nowPlaying !== prevPlaying;

    prevPositionMs = st.positionMs;
    prevPlaying = nowPlaying;
    prevRate = st.rate;

    // Event-driven only: redraw on seek or phase change (computePhaseSignature guards no-op redraws!)
    drawOverlay(st.positionMs, false);
    if (jumped || rateChanged || playStateChanged) {
      scheduleNextTransition();
    }
  }

  const unsubAudio = audio.subscribe(syncWithAudioState);
  const unsubPages = ctx.pages.subscribe(() => {
    if (destroyed || activeRecordingId === null) return;
    const st = audio.state();
    const dur = st.kind === 'playing' || st.kind === 'pausedPlayback' ? st.durationMs : 0;
    syncOpenPages(activeRecordingId, dur);
    drawOverlay(currentPlayheadMs(), true);
    scheduleNextTransition();
    onSnapshotChanged();
  });
  const unsubCamera = ctx.camera.subscribe(() => {
    scheduleCameraRedraw();
  });

  syncWithAudioState();

  return {
    strokeTicks(): readonly number[] {
      return ticks;
    },
    redrawCount(): number {
      return redraws;
    },
    lastRedrawMs(): number {
      return lastDrawDurationMs;
    },
    redrawNow(): void {
      if (destroyed || activeRecordingId === null) return;
      drawOverlay(currentPlayheadMs(), true);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      cancelCameraRaf();
      resizeObserver?.disconnect();
      resizeObserver = null;
      themeObserver?.disconnect();
      themeObserver = null;
      win?.removeEventListener('resize', onWinResize);
      unsubAudio();
      unsubPages();
      unsubCamera();
      activeRecordingId = null;
      teardownCanvasAndTap();
    },
  };
}
