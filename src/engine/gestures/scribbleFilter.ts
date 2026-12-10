/**
 * The `'scribble'` stroke-end filter (B12 item 5; ADR-0006 §4, PRD `INK-6`, J8). **Owner: B12.**
 *
 * A finished pen stroke that `isScribbleStroke` accepts and that crosses existing ink erases the strokes
 * `findScribbleEraseTargets` picks, in one `pages.edit` (one `history.run`, so one Undo restores them all). The erased
 * outlines fade out over `scribbleFadeMs` on `ctx.overlay` (at once under reduced motion), a `scribbleErase` gesture
 * event is emitted, and the filter returns `true`, so the pen commits nothing and clears its wet ink.
 *
 * Anything else returns `false` and the stroke commits exactly as written: the setting is off, the stroke is not a
 * scribble, nothing qualifies as a target, or the page refuses the edit. Handwriting is never lost to a guess.
 */
import {
  findScribbleEraseTargets,
  highlighterComposite,
  isScribbleStroke,
  OUTLINE_FILL_RULE,
  outlineStroke,
  resolveInkColor,
  TOOL,
  traceOutline,
  type Outline,
  type PaperMode,
  type PathSink,
  type ScribbleCandidate,
  type ScribbleConfig,
  type StrokeData,
} from '@/ink';
import { scheduleClockTimer } from '@/lib/clock';
import { inflate } from '@/lib/pure/geometry';
import { paperTone } from '../builtin/plainBackground';
import { INPUT_CONFIG } from '../input/config';
import type { StrokeEndCandidate, StrokeFilterFactory, ToolContext } from '../types';
// region C6
import { dashKit, lineStyleOf } from '@/ink';
// endregion C6

/** The id the filter registers under in `services.strokeFilters`. */
export const SCRIBBLE_FILTER_ID = 'scribble';

/** `INPUT_CONFIG.scribble*` as the ink detector's config (equal to ink's `SCRIBBLE_CONFIG`, checked by tests). */
export const SCRIBBLE_FILTER_CONFIG: ScribbleConfig = Object.freeze({
  minReversals: INPUT_CONFIG.scribbleMinReversals.value,
  turnAngleDeg: INPUT_CONFIG.scribbleTurnAngleDeg.value,
  windowMs: INPUT_CONFIG.scribbleWindowMs.value,
  minPathDiagRatio: INPUT_CONFIG.scribbleMinPathDiagRatio.value,
  boxInflatePt: INPUT_CONFIG.scribbleBoxInflatePt.value,
  targetOverlapRatio: INPUT_CONFIG.scribbleTargetOverlapRatio.value,
});

/** The class of the fade layer in `.overlay` (e2e and tests find it by this). */
export const SCRIBBLE_FADE_CLASS = 'scribble-fade';

export interface ScribbleFilterDeps {
  /** `prefs.get('gestures')['scribbleErase.enabled']`, read at every stroke end. */
  enabled(): boolean;
  /** The history label of an erase (`'scribble erase'`: Undo announces "Undid scribble erase"). */
  label(): string;
  /** Fade length in ms (default `INPUT_CONFIG.scribbleFadeMs`). */
  readonly fadeMs?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** An SVG path `d` built through ink's `traceOutline` (the same contours the tiles fill). */
function pathData(outline: Outline): string {
  const parts: string[] = [];
  const n = (v: number): string => String(Math.round(v * 100) / 100);
  const sink: PathSink = {
    moveTo(x, y) {
      parts.push(`M${n(x)} ${n(y)}`);
    },
    lineTo(x, y) {
      parts.push(`L${n(x)} ${n(y)}`);
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      parts.push(`Q${n(cpx)} ${n(cpy)} ${n(x)} ${n(y)}`);
    },
    closePath() {
      parts.push('Z');
    },
  };
  traceOutline(outline, sink);
  return parts.join('');
}

/** The stored light-paper colour as the page shows it (the engine's own rule for `unknown` papers: light). */
function shownColor(stroke: StrokeData, tone: PaperMode): { color: string; opacity: number } {
  if (stroke.tool === TOOL.highlighter) {
    return {
      color: resolveInkColor(stroke.style.color, tone, 'highlighter'),
      opacity: highlighterComposite(tone).alpha,
    };
  }
  return { color: resolveInkColor(stroke.style.color, tone, 'pen'), opacity: 1 };
}

/**
 * Draws the erased outlines on `ctx.overlay` in page pt under one camera transform and removes them after `fadeMs`
 * (on `ctx.clock`'s timer). Returns the removal (also run early by `destroy`), or `null` when nothing was drawn.
 */
function fadeOut(
  ctx: ToolContext,
  pageId: string,
  strokes: readonly StrokeData[],
  fadeMs: number,
  done: (remove: () => void) => void,
): (() => void) | null {
  if (fadeMs <= 0 || ctx.camera.reducedMotion) return null;
  const origin = ctx.camera.toClient(pageId, { x: 0, y: 0 });
  const unit = ctx.camera.toClient(pageId, { x: 1, y: 0 });
  if (origin === null || unit === null) return null;
  const host = ctx.overlay.element;
  const doc = host.ownerDocument;
  const rect = host.getBoundingClientRect();
  const zoom = unit.x - origin.x;
  const record = ctx.pages.record(pageId);
  const tone: PaperMode = record !== null && paperTone(record.paper) === 'dark' ? 'dark' : 'light';
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', SCRIBBLE_FADE_CLASS);
  svg.setAttribute('aria-hidden', 'true');
  Object.assign(svg.style, {
    position: 'absolute',
    left: '0',
    top: '0',
    width: '100%',
    height: '100%',
    overflow: 'visible',
    pointerEvents: 'none',
  });
  const group = doc.createElementNS(SVG_NS, 'g');
  group.setAttribute(
    'transform',
    `matrix(${String(zoom)} 0 0 ${String(zoom)} ${String(origin.x - rect.left)} ${String(origin.y - rect.top)})`,
  );
  let drawn = 0;
  for (const stroke of strokes) {
    let d = '';
    try {
      d = pathData(outlineStroke(stroke));
      // region C6
      // A dashed or dotted stroke fades as it was shown (C6 item 8): solid until the dash kit loads (C6 split).
      const kit = lineStyleOf(stroke) === 'solid' ? null : dashKit();
      if (kit !== null) d = pathData(kit.styledOutline(stroke));
      // endregion C6
    } catch {
      // A stroke ink cannot outline was never shown either: nothing to fade.
    }
    if (d === '') continue;
    const { color, opacity } = shownColor(stroke, tone);
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', color);
    path.setAttribute('fill-rule', OUTLINE_FILL_RULE);
    if (opacity < 1) path.setAttribute('fill-opacity', String(opacity));
    group.append(path);
    drawn++;
  }
  if (drawn === 0) return null;
  svg.append(group);
  host.append(svg);
  // The Web Animations API where present (Safari 13.1+); the removal timer is the deadline either way.
  if (typeof svg.animate === 'function') {
    svg.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: fadeMs,
      easing: 'ease-out',
      fill: 'forwards',
    });
  }
  let cancel: (() => void) | null = null;
  const remove = (): void => {
    cancel?.();
    cancel = null;
    svg.remove();
  };
  cancel = scheduleClockTimer(ctx.clock, fadeMs, () => {
    cancel = null;
    remove();
    done(remove);
  });
  return remove;
}

/** The `'scribble'` stroke-end filter factory (registered by the B12 block of `src/app/editor/installs.ts`). */
export function createScribbleFilter(deps: ScribbleFilterDeps): StrokeFilterFactory {
  const fadeMs = deps.fadeMs ?? INPUT_CONFIG.scribbleFadeMs.value;
  return (ctx: ToolContext) => {
    const fades = new Set<() => void>();

    function candidatesNear(c: StrokeEndCandidate): ScribbleCandidate[] {
      const box = inflate(c.bounds, SCRIBBLE_FILTER_CONFIG.boxInflatePt);
      const out: ScribbleCandidate[] = [];
      for (const id of ctx.hit.strokesInRect(c.pageId, box)) {
        const stroke = ctx.hit.stroke(c.pageId, id);
        if (stroke !== null) out.push({ id, stroke });
      }
      return out;
    }

    return {
      onStrokeEnd(c) {
        if (ctx.readOnly() || !deps.enabled()) return false;
        if (!isScribbleStroke(c.data, SCRIBBLE_FILTER_CONFIG)) return false;
        const candidates = candidatesNear(c);
        if (candidates.length === 0) return false;
        const targets = new Set(
          findScribbleEraseTargets(
            { stroke: c.data, outline: outlineStroke(c.data), bounds: c.bounds },
            candidates,
            SCRIBBLE_FILTER_CONFIG,
          ),
        );
        if (targets.size === 0) return false;
        const done = ctx.pages.edit(c.pageId, deps.label(), (page) => {
          for (const id of targets) page.deleteStroke(id);
        });
        if (done === null) return false;
        try {
          const remove = fadeOut(
            ctx,
            c.pageId,
            candidates.filter((cand) => targets.has(cand.id)).map((cand) => cand.stroke),
            fadeMs,
            (finished) => {
              fades.delete(finished);
            },
          );
          if (remove !== null) fades.add(remove);
        } catch (error) {
          // The erase is committed; a fade that cannot draw must not turn it into a "not consumed" stroke.
          console.error('[scribble] fade failed', error);
        }
        ctx.emitGesture({
          kind: 'scribbleErase',
          at: ctx.clock.now(),
          detail: { count: targets.size },
        });
        return true;
      },
      destroy() {
        for (const remove of [...fades]) remove();
        fades.clear();
      },
    };
  };
}
