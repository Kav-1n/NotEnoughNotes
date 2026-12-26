/**
 * Camera model (ADR-0002 §5, ADR-0006 §6, PAGE-1): zoom and the world point at the viewport's top-left, in pt.
 *
 * Pure state, no DOM: the engine feeds it the viewport size (from a ResizeObserver), the column extent (from the
 * layout) and time, and reads back the view. World x = 0 is the column centre; world y = 0 is the top of the column
 * (the first page starts one gap below it). Display positions are snapped so the `.world` translation is a whole
 * number of device pixels while the precise position keeps sub-pixel pans.
 */
import type { Point } from '@/lib/pure/geometry';
import {
  BOTTOM_OVERSCROLL_FRACTION,
  MAX_ZOOM,
  MIN_ZOOM_ABSOLUTE,
  MIN_ZOOM_FIT_FRACTION,
  MOMENTUM_DECAY,
  MOMENTUM_STOP_PX_PER_MS,
  PAGE_GAP_PT,
  RUBBER_BAND,
} from './constants';

export interface CameraViewport {
  /** CSS px. */
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface ColumnExtent {
  /** Widest page, pt. */
  readonly maxPageWidth: number;
  /** Bottom of the last page in world pt (0 without pages). */
  readonly contentBottom: number;
}

/** World pt at the viewport's top-left, plus zoom (CSS px per pt). */
export interface WorldView {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface CameraOptions {
  readonly gapPt?: number;
  readonly reducedMotion?: boolean;
  readonly springBackMs?: number;
}

export interface CameraModel {
  /** Displayed view (snapped to device pixels, rubber band included). */
  view(): WorldView;
  viewport(): CameraViewport;
  fitWidthZoom(): number;
  minZoom(): number;
  maxZoom(): number;
  isFitWidth(): boolean;
  reducedMotion(): boolean;
  setReducedMotion(reduced: boolean): void;
  /** Resize: fit-width stays fit-width, otherwise zoom and the top world point stay (ADR-0006 §6). */
  setViewport(vp: CameraViewport): void;
  setExtent(extent: ColumnExtent): void;
  /** Moves the view with the content (world pt), unclamped: a relayout under a held page (PEN-STOP). */
  shift(dx: number, dy: number): void;
  /** Zooms around a viewport-local anchor (default: viewport centre); stops animations. */
  setZoom(zoom: number, anchor?: Point): void;
  fitWidth(): void;
  /**
   * CSS px the view can still scroll down, when the bottom of the last page is in view; else `null` (NEN-PULL-ADD).
   */
  roomBelow(): number | null;
  /** Hard-clamped pan by CSS px (positive moves content up/left like scrolling). */
  panBy(dxPx: number, dyPx: number): void;
  /** Finger pan by CSS px with rubber banding past the limits (none under reduced motion). */
  dragBy(dxPx: number, dyPx: number): void;
  /** Ends a drag: momentum from the release velocity (CSS px per ms), or a spring back when over-scrolled. */
  release(vxPxPerMs: number, vyPxPerMs: number, now: number): void;
  /** Moves to world `y` (and optionally `x`); `smoothMs > 0` animates unless reduced motion is on. */
  scrollTo(
    target: { readonly x?: number; readonly y: number },
    smoothMs: number,
    now: number,
  ): void;
  restore(view: {
    readonly x?: number;
    readonly y: number;
    readonly zoom: number;
    readonly fitWidth: boolean;
  }): void;
  stopAnimation(): void;
  /**
   * A Pencil or mouse contact is about to act on the page (PEN-STOP): every animation stops and the view stays exactly
   * where it is, over-scrolled included, until `unhold`.
   */
  hold(): void;
  /** The last such contact ended: an over-scrolled view springs back now. */
  unhold(now: number): void;
  /** Whether such a contact is down. */
  held(): boolean;
  animating(): boolean;
  /** Advances animations; returns `true` while still animating. */
  step(now: number): boolean;
  toViewport(world: Point): Point;
  toWorld(viewportPt: Point): Point;
  /** The `.world` CSS translation (CSS px, whole device pixels). */
  translatePx(): Point;
  /** Bumps on every change of the displayed view. */
  revision(): number;
}

interface Animation {
  readonly kind: 'tween' | 'momentum';
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly start: number;
  readonly duration: number;
  vx: number;
  vy: number;
  last: number;
}

const DEFAULT_PAGE_WIDTH_PT = 612;

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

/** UIScrollView-style rubber band: `(1 − 1 / (d × c / dim + 1)) × dim`. */
export function rubberBand(distance: number, dimension: number, coefficient = RUBBER_BAND): number {
  if (dimension <= 0) {
    return 0;
  }
  return (
    (1 - 1 / ((Math.abs(distance) * coefficient) / dimension + 1)) * dimension * Math.sign(distance)
  );
}

export function createCameraModel(options: CameraOptions = {}): CameraModel {
  const gap = options.gapPt ?? PAGE_GAP_PT;
  const springBackMs = options.springBackMs ?? 300;
  let reduced = options.reducedMotion ?? false;
  let vp: CameraViewport = { width: 0, height: 0, dpr: 1 };
  let extent: ColumnExtent = { maxPageWidth: DEFAULT_PAGE_WIDTH_PT, contentBottom: 0 };
  let zoom = 1;
  let fit = true;
  // Precise (unsnapped, possibly over-scrolled while dragging) top-left world point.
  let px = 0;
  let py = 0;
  let dragging = false;
  /** A contact holds the page (`hold`): nothing moves it back inside the limits on its own. */
  let held = false;
  let anim: Animation | null = null;
  let rev = 0;
  let cached: WorldView | null = null;

  const maxW = (): number =>
    extent.maxPageWidth > 0 ? extent.maxPageWidth : DEFAULT_PAGE_WIDTH_PT;
  const fitZoom = (): number => (vp.width > 0 ? vp.width / (maxW() + 2 * gap) : 1);
  const minZ = (): number => Math.min(fitZoom() * MIN_ZOOM_FIT_FRACTION, MIN_ZOOM_ABSOLUTE);
  const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(minZ(), z));

  function limitsX(z: number): readonly [number, number] {
    const half = maxW() / 2 + gap;
    const vwPt = vp.width / z;
    if (2 * half <= vwPt) {
      const c = -vwPt / 2;
      return [c, c];
    }
    return [-half, half - vwPt];
  }

  function limitsY(z: number): readonly [number, number] {
    const vhPt = vp.height / z;
    return [0, Math.max(0, extent.contentBottom - (1 - BOTTOM_OVERSCROLL_FRACTION) * vhPt)];
  }

  const clampTo = (v: number, [lo, hi]: readonly [number, number]): number =>
    Math.min(hi, Math.max(lo, v));

  function clampPrecise(): void {
    px = clampTo(px, limitsX(zoom));
    py = clampTo(py, limitsY(zoom));
  }

  function changed(): void {
    cached = null;
    rev += 1;
  }

  function displayed(): WorldView {
    if (cached !== null) {
      return cached;
    }
    let x = px;
    let y = py;
    if (dragging && !reduced) {
      const lx = limitsX(zoom);
      const ly = limitsY(zoom);
      const vwPt = vp.width / zoom;
      const vhPt = vp.height / zoom;
      if (x < lx[0]) x = lx[0] + rubberBand(x - lx[0], vwPt);
      else if (x > lx[1]) x = lx[1] + rubberBand(x - lx[1], vwPt);
      if (y < ly[0]) y = ly[0] + rubberBand(y - ly[0], vhPt);
      else if (y > ly[1]) y = ly[1] + rubberBand(y - ly[1], vhPt);
    }
    const s = zoom * vp.dpr;
    if (s > 0) {
      x = Math.round(x * s) / s;
      y = Math.round(y * s) / s;
    }
    cached = Object.freeze({ x, y, zoom });
    return cached;
  }

  function settleDrag(): void {
    if (!dragging) {
      return;
    }
    dragging = false;
    clampPrecise();
  }

  function overLimits(): boolean {
    const lx = limitsX(zoom);
    const ly = limitsY(zoom);
    return px < lx[0] - 1e-9 || px > lx[1] + 1e-9 || py < ly[0] - 1e-9 || py > ly[1] + 1e-9;
  }

  /** Tweens from the current (over-scrolled) position back inside the limits. */
  function springBack(now: number): void {
    anim = {
      kind: 'tween',
      fromX: px,
      fromY: py,
      toX: clampTo(px, limitsX(zoom)),
      toY: clampTo(py, limitsY(zoom)),
      start: now,
      duration: springBackMs,
      vx: 0,
      vy: 0,
      last: now,
    };
  }

  function zoomAround(z: number, anchor: Point | undefined): void {
    const a = anchor ?? { x: vp.width / 2, y: vp.height / 2 };
    const nz = clampZoom(z);
    const wx = px + a.x / zoom;
    const wy = py + a.y / zoom;
    zoom = nz;
    px = wx - a.x / nz;
    py = wy - a.y / nz;
    clampPrecise();
  }

  return {
    view: displayed,
    viewport: () => vp,
    fitWidthZoom: fitZoom,
    minZoom: minZ,
    maxZoom: () => MAX_ZOOM,
    isFitWidth: () => fit,
    reducedMotion: () => reduced,
    setReducedMotion(r: boolean): void {
      reduced = r;
      if (r && anim !== null) {
        anim = null;
        settleDrag();
        clampPrecise();
        changed();
      }
    },

    setViewport(next: CameraViewport): void {
      vp = next;
      if (fit) {
        zoom = clampZoom(fitZoom());
      } else {
        zoom = clampZoom(zoom);
      }
      clampPrecise();
      changed();
    },

    setExtent(next: ColumnExtent): void {
      extent = next;
      if (held) {
        // No rescale under a held page; a new column width only ends fit width.
        fit = fit && Math.abs(zoom - fitZoom()) < 1e-6;
      } else if (fit) {
        zoom = clampZoom(fitZoom());
      } else {
        zoom = clampZoom(zoom);
      }
      if (!dragging && !held && anim === null) {
        clampPrecise();
      }
      changed();
    },

    shift(dx: number, dy: number): void {
      px += dx;
      py += dy;
      changed();
    },

    setZoom(z: number, anchor?: Point): void {
      anim = null;
      settleDrag();
      zoomAround(z, anchor);
      fit = Math.abs(zoom - fitZoom()) < 1e-6;
      changed();
    },

    fitWidth(): void {
      anim = null;
      settleDrag();
      // Keep the top world point; recentre horizontally.
      zoom = clampZoom(fitZoom());
      fit = true;
      clampPrecise();
      changed();
    },

    roomBelow(): number | null {
      const end = extent.contentBottom;
      // Half a px of slack: the camera sits on fractions of a pt.
      if (vp.height <= 0 || end <= 0 || (end - py) * zoom > vp.height + 0.5) return null;
      return Math.max(0, (limitsY(zoom)[1] - py) * zoom);
    },

    panBy(dxPx: number, dyPx: number): void {
      anim = null;
      settleDrag();
      px += dxPx / zoom;
      py += dyPx / zoom;
      clampPrecise();
      changed();
    },

    dragBy(dxPx: number, dyPx: number): void {
      anim = null;
      if (!dragging) {
        dragging = true;
      }
      // Resist further travel while over-scrolled so a release springs back from where it shows.
      px += dxPx / zoom;
      py += dyPx / zoom;
      if (reduced) {
        clampPrecise();
      }
      changed();
    },

    release(vxPxPerMs: number, vyPxPerMs: number, now: number): void {
      if (held && !dragging) return;
      const shown = displayed();
      const wasDragging = dragging;
      dragging = false;
      const over = wasDragging && overLimits();
      if (reduced) {
        clampPrecise();
        anim = null;
        changed();
        return;
      }
      if (over) {
        px = shown.x;
        py = shown.y;
        springBack(now);
        changed();
        return;
      }
      clampPrecise();
      const speed = Math.hypot(vxPxPerMs, vyPxPerMs);
      anim =
        speed > MOMENTUM_STOP_PX_PER_MS
          ? {
              kind: 'momentum',
              fromX: px,
              fromY: py,
              toX: px,
              toY: py,
              start: now,
              duration: Number.POSITIVE_INFINITY,
              vx: vxPxPerMs,
              vy: vyPxPerMs,
              last: now,
            }
          : null;
      changed();
    },

    scrollTo(target, smoothMs: number, now: number): void {
      settleDrag();
      const toX = clampTo(target.x ?? px, limitsX(zoom));
      const toY = clampTo(target.y, limitsY(zoom));
      if (smoothMs <= 0 || reduced) {
        anim = null;
        px = toX;
        py = toY;
        changed();
        return;
      }
      anim = {
        kind: 'tween',
        fromX: px,
        fromY: py,
        toX,
        toY,
        start: now,
        duration: smoothMs,
        vx: 0,
        vy: 0,
        last: now,
      };
    },

    restore(view): void {
      anim = null;
      dragging = false;
      fit = view.fitWidth;
      zoom = clampZoom(fit ? fitZoom() : view.zoom);
      py = view.y;
      px = view.x ?? limitsX(zoom)[0];
      // A relayout under a held page must not pull an over-scrolled view back.
      if (!held) clampPrecise();
      changed();
    },

    stopAnimation(): void {
      if (anim !== null) {
        anim = null;
        clampPrecise();
        changed();
      }
    },

    hold(): void {
      if (dragging) {
        // Keep what shows, rubber band included.
        const shown = displayed();
        dragging = false;
        px = shown.x;
        py = shown.y;
      }
      anim = null;
      held = true;
    },

    unhold(now: number): void {
      if (!held) return;
      held = false;
      if (dragging || anim !== null || !overLimits()) return;
      if (reduced) clampPrecise();
      else springBack(now);
      changed();
    },

    held: () => held,

    animating: () => anim !== null,

    step(now: number): boolean {
      const a = anim;
      if (a === null) {
        return false;
      }
      if (a.kind === 'tween') {
        const t = a.duration <= 0 ? 1 : Math.min(1, (now - a.start) / a.duration);
        const e = easeOutCubic(t);
        px = a.fromX + (a.toX - a.fromX) * e;
        py = a.fromY + (a.toY - a.fromY) * e;
        if (t >= 1) {
          anim = null;
          clampPrecise();
        }
        changed();
        return anim !== null;
      }
      const dt = Math.max(0, now - a.last);
      a.last = now;
      if (dt === 0) {
        return true;
      }
      const decay = MOMENTUM_DECAY ** dt;
      px += (a.vx * dt) / zoom;
      py += (a.vy * dt) / zoom;
      a.vx *= decay;
      a.vy *= decay;
      const lx = limitsX(zoom);
      const ly = limitsY(zoom);
      if (px <= lx[0] || px >= lx[1]) a.vx = 0;
      if (py <= ly[0] || py >= ly[1]) a.vy = 0;
      clampPrecise();
      if (Math.hypot(a.vx, a.vy) < MOMENTUM_STOP_PX_PER_MS) {
        anim = null;
      }
      changed();
      return anim !== null;
    },

    toViewport(world: Point): Point {
      const v = displayed();
      return { x: (world.x - v.x) * v.zoom, y: (world.y - v.y) * v.zoom };
    },

    toWorld(p: Point): Point {
      const v = displayed();
      return { x: v.x + p.x / v.zoom, y: v.y + p.y / v.zoom };
    },

    translatePx(): Point {
      const v = displayed();
      return { x: -v.x * v.zoom, y: -v.y * v.zoom };
    },

    revision: () => rev,
  };
}
