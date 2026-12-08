/**
 * Transient laser pointer tool (APP-4, B14p Deliverable 1).
 *
 * Draws a theme-independent red dot and fading trail strictly on the screen-space
 * overlay canvas (`renderOverlay`). Never writes to the document, history, wet ink,
 * tile invalidation, or tool settings.
 *
 * Laser colours are copied from `INK_TOKENS.laser` (never imported, so `INK_TOKENS`
 * stays tree-shaken out of the library entry chunk); `laserTool.test.ts` asserts
 * exact parity with `INK_TOKENS.laser` (same pattern as `src/ink/color.ts`).
 */
import type {
  CursorSpec,
  OverlayContext,
  Tool,
  ToolContext,
  ToolFactory,
  ToolPointer,
} from '@/engine';
import { monotonicNow, scheduleClockTimer, type TimerCancel } from '@/lib/clock';

export const LASER_ID = 'laser';
export const LASER_TRAIL_MS = 900;
export const LASER_REDUCED_MOTION_LINGER_MS = 400;

/** Copied from `docs/design/tokens.json` `ink.laser`; pinned in `laserTool.test.ts`. */
export const LASER_COLORS = Object.freeze({
  core: '#F02D22',
  glow: 'rgba(240, 45, 34, 0.35)',
});

// Sizes in CSS px, independent of zoom (B14p Deliverable 1: ~14 px glow, ~6 px core).
export const LASER_GLOW_RADIUS_PX = 7;
export const LASER_CORE_RADIUS_PX = 3;

interface TrailPoint {
  readonly pageId: string;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

interface PagePoint {
  readonly pageId: string;
  readonly x: number;
  readonly y: number;
}

interface LingerDot extends PagePoint {
  readonly until: number;
}

export const createLaserTool: ToolFactory = (ctx: ToolContext): Tool => {
  let activePointerId: number | null = null;
  let downPoint: PagePoint | null = null;
  let hoverPoint: PagePoint | null = null;
  let lingerDot: LingerDot | null = null;
  let cancelLingerTimer: TimerCancel | null = null;
  const trail: TrailPoint[] = [];

  const now = (): number => monotonicNow(ctx.clock);

  const clearLingerTimer = (): void => {
    if (cancelLingerTimer !== null) {
      cancelLingerTimer();
      cancelLingerTimer = null;
    }
  };

  const pruneTrail = (t: number): void => {
    let drop = 0;
    while (drop < trail.length) {
      const pt = trail[drop];
      if (pt === undefined || t - pt.t < LASER_TRAIL_MS) break;
      drop++;
    }
    if (drop > 0) {
      trail.splice(0, drop);
    }
  };

  const pushSamples = (p: ToolPointer, t: number): void => {
    const reduced = ctx.camera.reducedMotion;
    if (p.samples.length > 0) {
      const last = p.samples[p.samples.length - 1];
      if (last !== undefined) {
        downPoint = { pageId: p.pageId, x: last.x, y: last.y };
      }
      if (!reduced) {
        const count = p.samples.length;
        const first = p.samples[0];
        const rawSpan = first !== undefined && last !== undefined ? last.t - first.t : 0;
        const prevT = trail.length > 0 ? (trail[trail.length - 1]?.t ?? t) : t;
        for (let i = 0; i < count; i++) {
          const s = p.samples[i];
          if (s === undefined) continue;
          let sampleT = t;
          if (count > 1) {
            if (rawSpan > 0 && last !== undefined) {
              sampleT = t - Math.max(0, last.t - s.t);
            } else {
              const span = Math.min(16, Math.max(0, t - prevT));
              sampleT = t - span * (1 - i / (count - 1));
            }
          }
          trail.push({ pageId: p.pageId, x: s.x, y: s.y, t: sampleT });
        }
      }
    } else {
      downPoint = { pageId: p.pageId, x: p.at.x, y: p.at.y };
      if (!reduced) {
        trail.push({ pageId: p.pageId, x: p.at.x, y: p.at.y, t });
      }
    }
  };

  const clearAll = (): void => {
    activePointerId = null;
    downPoint = null;
    hoverPoint = null;
    lingerDot = null;
    clearLingerTimer();
    trail.length = 0;
    ctx.overlay.request();
  };

  const drawDot = (o: OverlayContext, pt: PagePoint, alpha: number): void => {
    if (alpha <= 0) return;
    const pos = o.toOverlay(pt.pageId, { x: pt.x, y: pt.y });
    if (pos === null) return;
    const { ctx: c } = o;

    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = LASER_COLORS.glow;
    c.beginPath();
    c.arc(pos.x, pos.y, LASER_GLOW_RADIUS_PX, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = LASER_COLORS.core;
    c.beginPath();
    c.arc(pos.x, pos.y, LASER_CORE_RADIUS_PX, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };

  return {
    onPointerDown(p: ToolPointer): void {
      if (activePointerId !== null) return;
      hoverPoint = null;
      lingerDot = null;
      clearLingerTimer();
      activePointerId = p.pointerId;
      pushSamples(p, now());
      ctx.overlay.request();
    },

    onPointerMove(p: ToolPointer): void {
      if (activePointerId !== p.pointerId) return;
      pushSamples(p, now());
      ctx.overlay.request();
    },

    onPointerUp(p: ToolPointer): void {
      if (activePointerId !== p.pointerId) return;
      const t = now();
      pushSamples(p, t);
      const lastPoint = downPoint;
      activePointerId = null;
      downPoint = null;

      if (ctx.camera.reducedMotion && lastPoint !== null) {
        clearLingerTimer();
        lingerDot = {
          pageId: lastPoint.pageId,
          x: lastPoint.x,
          y: lastPoint.y,
          until: t + LASER_REDUCED_MOTION_LINGER_MS,
        };
        cancelLingerTimer = scheduleClockTimer(ctx.clock, LASER_REDUCED_MOTION_LINGER_MS, () => {
          cancelLingerTimer = null;
          lingerDot = null;
          ctx.overlay.request();
        });
      }

      ctx.overlay.request();
    },

    onPointerCancel(): void {
      clearAll();
    },

    onHover(p: ToolPointer | null): void {
      if (p === null) {
        if (hoverPoint !== null) {
          hoverPoint = null;
          ctx.overlay.request();
        }
        return;
      }
      if (activePointerId !== null) return;
      hoverPoint = { pageId: p.pageId, x: p.at.x, y: p.at.y };
      ctx.overlay.request();
    },

    cursor(): CursorSpec {
      return hoverPoint !== null && activePointerId === null
        ? { css: 'none' }
        : { css: 'crosshair' };
    },

    overlayActive(): boolean {
      const t = now();
      pruneTrail(t);
      if (lingerDot !== null && t >= lingerDot.until) {
        lingerDot = null;
      }
      return downPoint !== null || trail.length > 0 || lingerDot !== null || hoverPoint !== null;
    },

    renderOverlay(o: OverlayContext): void {
      const t = now();
      const reduced = ctx.camera.reducedMotion;
      pruneTrail(t);
      if (lingerDot !== null && t >= lingerDot.until) {
        lingerDot = null;
      }

      // 1. Tapered trail (omitted under reduced motion): translucent glow as one continuous path
      //    per contiguous page run, plus opaque core tapered by width only (B14p ruling 9).
      if (!reduced && trail.length >= 2) {
        const { ctx: c } = o;
        c.save();
        c.lineCap = 'round';
        c.lineJoin = 'round';

        // Single continuous translucent glow stroke per contiguous visible page run.
        c.strokeStyle = LASER_COLORS.glow;
        c.lineWidth = LASER_GLOW_RADIUS_PX * 1.4;
        c.globalAlpha = 1;
        let runPageId: string | null = null;
        let runCount = 0;
        const flushGlowRun = (): void => {
          if (runCount >= 2) c.stroke();
          runCount = 0;
          runPageId = null;
        };
        for (const pt of trail) {
          const mapped = o.toOverlay(pt.pageId, { x: pt.x, y: pt.y });
          if (mapped === null) {
            flushGlowRun();
            continue;
          }
          if (runPageId !== pt.pageId || runCount === 0) {
            flushGlowRun();
            c.beginPath();
            c.moveTo(mapped.x, mapped.y);
            runPageId = pt.pageId;
            runCount = 1;
          } else {
            c.lineTo(mapped.x, mapped.y);
            runCount++;
          }
        }
        flushGlowRun();

        // Opaque core tapered by width only (zero translucent cap overlap).
        c.strokeStyle = LASER_COLORS.core;
        c.globalAlpha = 1;
        for (let i = 1; i < trail.length; i++) {
          const prev = trail[i - 1];
          const curr = trail[i];
          if (prev === undefined || curr === undefined) continue;
          if (prev.pageId !== curr.pageId) continue;
          const a = o.toOverlay(prev.pageId, { x: prev.x, y: prev.y });
          const b = o.toOverlay(curr.pageId, { x: curr.x, y: curr.y });
          if (a === null || b === null) continue;
          const life = Math.max(0, Math.min(1, 1 - (t - curr.t) / LASER_TRAIL_MS));
          if (life <= 0) continue;
          c.lineWidth = Math.max(0.75, LASER_CORE_RADIUS_PX * 2 * life);
          c.beginPath();
          c.moveTo(a.x, a.y);
          c.lineTo(b.x, b.y);
          c.stroke();
        }
        c.restore();
      }

      // 2. Leading dot: contact-down dot, reduced-motion linger dot, or hover dot (with trail
      //    fading behind it per B14p ruling 10); otherwise fading dot at newest trail sample.
      if (downPoint !== null) {
        drawDot(o, downPoint, 1);
      } else if (lingerDot !== null) {
        drawDot(o, lingerDot, 1);
      } else if (hoverPoint !== null) {
        drawDot(o, hoverPoint, 1);
      } else if (!reduced && trail.length > 0) {
        const newest = trail[trail.length - 1];
        if (newest !== undefined) {
          const life = Math.max(0, Math.min(1, 1 - (t - newest.t) / LASER_TRAIL_MS));
          drawDot(o, newest, life);
        }
      }

      // 3. Request another frame only while trail points are still aging out.
      if (!reduced && trail.length > 0) {
        ctx.overlay.request();
      }
    },

    deactivate(): void {
      clearAll();
    },
  };
};
