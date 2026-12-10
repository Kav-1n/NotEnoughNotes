/**
 * Shape tool (SHP-2 creation and styling, B3 item 7).
 *
 * Inherits active pen's code, colour and width (03-tool-options §2.5); recognises on
 * `pointerup` with no pause and commits the fitted stroke in ONE `history.run` (no raw step).
 * If nothing is recognised or `shapeSamples` returns null (B1p ruling 8), commits the raw
 * stroke as ink so no input is lost. Never calls `strokeEnd`.
 */
import {
  SHAPE_KIND,
  TOOL,
  createOutlineBuilder,
  encodeStroke,
  recognizeShape,
  shapeSamples,
  snapAngle,
  type FinishOptions,
  type OutlineBuilder,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import { INPUT_CONFIG } from '../input/config';
import type { CancelReason, Tool, ToolContext, ToolFactory, ToolPointer } from '../types';
import { createHoverPreview } from './hover';
import { audioAtPenDown, splitForStorage } from './pen';
import {
  DEFAULT_HOVER_PREVIEW,
  DEFAULT_TOOL_LOCKS,
  DEFAULT_TOOLS_STATE,
  TOOL_ID_TO_CODE,
} from './prefs';
// region C3
import { arrowKit } from '@/ink';
// endregion C3

export const SHAPE_ID = 'shape';

const DEG_TO_RAD = Math.PI / 180;
const LOCK_ANGLES = Object.freeze([
  0,
  Math.PI / 4,
  Math.PI / 2,
  (3 * Math.PI) / 4,
  Math.PI,
  -Math.PI / 4,
  -Math.PI / 2,
  (-3 * Math.PI) / 4,
]);

interface ShapeContact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  readonly style: StrokeStyle;
  readonly code: ToolCode;
  readonly audioAtDown: { readonly recordingId: string; readonly offsetMs: number } | null;
}

export const createShapeTool: ToolFactory = (ctx: ToolContext): Tool => {
  const contacts = new Map<number, ShapeContact>();
  const hover = createHoverPreview(() => {
    ctx.overlay.request();
  });

  function activePenCode(): ToolCode {
    const penType = ctx.settings.activePenType?.() ?? 'ballpoint';
    return TOOL_ID_TO_CODE[penType] ?? TOOL.ballpoint;
  }

  function activePenStyle(): StrokeStyle {
    return ctx.settings.activePenStyle?.() ?? ctx.settings.style(SHAPE_ID);
  }

  function finishOptions(
    audioAtDown: { readonly recordingId: string; readonly offsetMs: number } | null,
  ): FinishOptions {
    return audioAtDown === null
      ? { createdAt: ctx.hlc.now() }
      : {
          createdAt: ctx.hlc.now(),
          audio: { recordingId: audioAtDown.recordingId, offsetMs: audioAtDown.offsetMs },
        };
  }

  function drawWet(c: ShapeContact, p: ToolPointer): void {
    const outline = c.builder.peek(p.predicted);
    ctx.wet.draw(
      c.pageId,
      outline,
      { color: c.style.color, tool: c.code },
      c.builder.dirtyBounds(),
    );
  }

  function drop(pointerId: number): void {
    contacts.delete(pointerId);
    if (contacts.size === 0) ctx.wet.clear();
  }

  function commit(c: ShapeContact): void {
    if (c.builder.sampleCount === 0 || ctx.readOnly()) return;
    const { stroke: raw } = c.builder.finish(finishOptions(c.audioAtDown));
    let fit = recognizeShape(raw.samples);
    // region C3
    // C3 item 5: a stroke drawn as an arrow commits as one, heads sized from its width; a
    // one-segment shaft follows the shape angle lock. Off (as before C3) until the kit loads.
    const kit = arrowKit();
    const arrowFit = kit === null ? null : kit.detectArrow(raw.samples, raw.style.width);
    if (kit !== null && arrowFit !== null) {
      fit =
        (ctx.settings.snapshot().shapeAngleLock ?? DEFAULT_TOOLS_STATE.shapeAngleLock)
          ? kit.lockArrowShaft(
              arrowFit,
              LOCK_ANGLES,
              INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD,
              raw.style.width,
            )
          : arrowFit;
    }
    // endregion C3
    if (
      fit !== null &&
      fit.kind === SHAPE_KIND.line &&
      (ctx.settings.snapshot().shapeAngleLock ?? DEFAULT_TOOLS_STATE.shapeAngleLock)
    ) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = fit.params;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > 0) {
        const tolRad = INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD;
        const snappedAngle = snapAngle(Math.atan2(y1 - y0, x1 - x0), LOCK_ANGLES, tolRad);
        fit = {
          kind: SHAPE_KIND.line,
          params: Object.freeze(
            [x0, y0, x0 + Math.cos(snappedAngle) * len, y0 + Math.sin(snappedAngle) * len].map(
              Math.fround,
            ),
          ),
        };
      }
    }
    const fitted = fit !== null ? shapeSamples(fit, raw) : null;
    // region C6
    // Auto-fill (C6 item 4): a closed fit drawn with a fillable pen is stored filled. This is `canFill` inlined
    // (shape.ts imports nothing new); `src/engine/tools/fillDash.test.ts` pins the two together.
    const kind = fitted?.shape?.kind ?? 0;
    const tool = fitted?.tool;
    const autoFill =
      fitted !== null &&
      (ctx.settings.snapshot().shapeAutoFill ?? false) &&
      kind >= SHAPE_KIND.triangle &&
      kind <= SHAPE_KIND.polygon &&
      (tool === TOOL.ballpoint ||
        tool === TOOL.fountain ||
        tool === TOOL.fineliner ||
        tool === TOOL.pencil);
    const toStore =
      fitted === null
        ? raw
        : autoFill
          ? { ...fitted, style: { ...fitted.style, filled: true as const } }
          : fitted;
    // endregion C6
    const pieces = splitForStorage(toStore);
    const bytes = pieces.map((piece) => encodeStroke(piece));
    const label = fitted !== null ? ctx.strings.shapeLabel : ctx.strings.strokeLabel;
    ctx.pages.edit(c.pageId, label, (page) => {
      for (const b of bytes) page.setStroke(ctx.ids.newId(), b, 'local');
    });
  }

  return {
    onPointerDown(p) {
      hover.clear();
      if (contacts.has(p.pointerId)) return;
      const style = activePenStyle();
      const code = activePenCode();
      const builder = createOutlineBuilder({
        tool: code,
        style,
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      const c: ShapeContact = {
        pageId: p.pageId,
        builder,
        style,
        code,
        audioAtDown: audioAtPenDown(ctx.recordingClock),
      };
      contacts.set(p.pointerId, c);
      builder.push(p.samples);
      drawWet(c, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      drawWet(c, p);
    },
    onPointerUp(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      const hadSamples = c.builder.sampleCount > 0;
      try {
        commit(c);
      } finally {
        drop(p.pointerId);
      }
      if (hadSamples && !ctx.readOnly()) {
        const locked = ctx.settings.isToolLocked?.(SHAPE_ID) ?? DEFAULT_TOOL_LOCKS.shape;
        if (!locked) {
          ctx.settings.returnToPrevious?.();
        }
      }
    },
    onPointerCancel(p, _reason: CancelReason) {
      if (!contacts.has(p.pointerId)) return;
      drop(p.pointerId);
    },
    onHover(p) {
      if (contacts.size > 0) {
        hover.clear();
        return;
      }
      hover.update(p);
    },
    overlayActive: () => hover.active() && (ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW),
    renderOverlay(o) {
      const style = activePenStyle();
      hover.render(o, ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW, {
        kind: 'nib',
        diameterPt: style.width,
        color: style.color,
      });
    },
    cursor: () => ({ css: 'crosshair', hoverRadiusPt: activePenStyle().width / 2 }),
    deactivate() {
      contacts.clear();
      hover.clear();
      ctx.wet.clear();
    },
  };
};
