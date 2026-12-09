/**
 * Chisel highlighter tool (INK-3, ADR-0002 §7, B3 item 4; B3-fix rulings 1, 2, 7, 18).
 *
 * Codec tool 4, drawn behind ink by B1b's compositor. Hold for `snap.delayMs` (read via the
 * engine-private `gesturePrefs` channel) snaps to a straight line (locked to 0°/90° within
 * `INPUT_CONFIG.angleLockToleranceDeg`) when `highlighterStraight` is on (independent of
 * `snap.enabled`). Two-run history on snap; never calls `strokeEnd`.
 */
import {
  MAX_SAMPLES,
  TOOL,
  createOutlineBuilder,
  encodeStroke,
  outlineStroke,
  shapeSamples,
  type AudioRef,
  type FinishOptions,
  type OutlineBuilder,
  type StrokeData,
  type StrokeStyle,
} from '@/ink';
import type { CancelReason, Tool, ToolContext, ToolFactory, ToolPointer } from '../types';
import { createDrawHold, type DrawHoldController } from './drawHold';
import { readGesturePrefs } from './gesturePrefs';
import { createHoverPreview } from './hover';
import { audioAtPenDown, splitForStorage } from './pen';
import { DEFAULT_HOVER_PREVIEW, DEFAULT_TOOLS_STATE } from './prefs';

export const HIGHLIGHTER_ID = 'highlighter';

interface HighlighterContact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  readonly style: StrokeStyle;
  readonly pointsX: number[];
  readonly pointsY: number[];
  readonly hold: DrawHoldController;
  readonly audioAtDown: AudioRef | null;
  rawStroke: StrokeData | null;
  wetMorphStroke: StrokeData | null;
}

export const createHighlighter: ToolFactory = (ctx: ToolContext): Tool => {
  const contacts = new Map<number, HighlighterContact>();
  const hover = createHoverPreview(() => {
    ctx.overlay.request();
  });
  const paint = (style: StrokeStyle) => ({ color: style.color, tool: TOOL.highlighter });

  function finishOptions(audioAtDown: AudioRef | null): FinishOptions {
    return audioAtDown === null
      ? { createdAt: ctx.hlc.now() }
      : {
          createdAt: ctx.hlc.now(),
          audio: { recordingId: audioAtDown.recordingId, offsetMs: audioAtDown.offsetMs },
        };
  }

  function drawWet(c: HighlighterContact, p: ToolPointer): void {
    if (c.hold.snapped) {
      const wetStroke = c.wetMorphStroke ?? c.hold.snappedStroke;
      if (wetStroke !== null) {
        ctx.wet.draw(c.pageId, outlineStroke(wetStroke), paint(c.style), null);
      }
      return;
    }
    const outline = c.builder.peek(p.predicted);
    ctx.wet.draw(c.pageId, outline, paint(c.style), c.builder.dirtyBounds());
  }

  function drop(pointerId: number): void {
    const c = contacts.get(pointerId);
    if (c !== undefined) {
      c.hold.cancel();
      contacts.delete(pointerId);
    }
    if (contacts.size === 0) ctx.wet.clear();
  }

  function commit(c: HighlighterContact): void {
    if ((c.rawStroke === null && c.builder.sampleCount === 0) || ctx.readOnly()) return;
    const raw = c.rawStroke ?? c.builder.finish(finishOptions(c.audioAtDown)).stroke;
    c.rawStroke = raw;

    if (c.hold.snapped && c.hold.fit !== null) {
      const snapped = shapeSamples(c.hold.fit, raw);
      const rawPieces = splitForStorage(raw);
      if (snapped === null || rawPieces.length > 1) {
        const rawBytes = rawPieces.map((piece) => encodeStroke(piece));
        ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
          for (const b of rawBytes) page.setStroke(ctx.ids.newId(), b, 'local');
        });
        return;
      }
      const strokeId = ctx.ids.newId();
      const rawBytes = encodeStroke(raw);
      const shapeBytes = encodeStroke(snapped);
      const first = ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
        page.setStroke(strokeId, rawBytes, 'local');
      });
      if (first !== null) {
        ctx.pages.edit(c.pageId, ctx.strings.shapeLabel, (page) => {
          page.setStroke(strokeId, shapeBytes, 'local');
        });
      }
      return;
    }

    // Highlighter never calls strokeEnd (item 4).
    const pieces = splitForStorage(raw);
    const bytes = pieces.map((piece) => encodeStroke(piece));
    ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
      for (const b of bytes) page.setStroke(ctx.ids.newId(), b, 'local');
    });
  }

  return {
    onPointerDown(p) {
      hover.clear();
      if (contacts.has(p.pointerId)) return;
      const style = ctx.settings.style(HIGHLIGHTER_ID);
      const builder = createOutlineBuilder({
        tool: TOOL.highlighter,
        style,
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      const pointsX: number[] = [];
      const pointsY: number[] = [];
      const snapStraight =
        ctx.settings.snapshot().highlighterStraight ?? DEFAULT_TOOLS_STATE.highlighterStraight;
      const snapDelayMs = readGesturePrefs(ctx.settings)['snap.delayMs'];
      const audioAtDown = audioAtPenDown(ctx.recordingClock);
      let cachedRaw: StrokeData | null = null;
      const hold = createDrawHold({
        mode: 'straight',
        clock: ctx.clock,
        enabled: snapStraight,
        delayMs: snapDelayMs,
        angleLock: true,
        reducedMotion: ctx.camera.reducedMotion,
        canSnap: () => builder.sampleCount <= MAX_SAMPLES,
        screenScale: () => ctx.camera.zoom(),
        getPoints: () => ({ x: pointsX, y: pointsY }),
        getRawStroke: () => {
          if (cachedRaw === null) {
            cachedRaw = builder.finish(finishOptions(audioAtDown)).stroke;
            c.rawStroke = cachedRaw;
          }
          return cachedRaw;
        },
        onSnap: (_fit, wetStroke, atTime) => {
          c.wetMorphStroke = wetStroke;
          ctx.wet.draw(p.pageId, outlineStroke(wetStroke), paint(style), null);
          const lastX = pointsX[pointsX.length - 1] ?? p.at.x;
          const lastY = pointsY[pointsY.length - 1] ?? p.at.y;
          ctx.haptic('alignment', { x: lastX, y: lastY }, p.pageId);
          ctx.emitGesture({ kind: 'holdShape', at: atTime });
        },
        onAdjust: (_fit, wetStroke) => {
          c.wetMorphStroke = wetStroke;
          ctx.wet.draw(p.pageId, outlineStroke(wetStroke), paint(style), null);
        },
      });

      const c: HighlighterContact = {
        pageId: p.pageId,
        builder,
        style,
        pointsX,
        pointsY,
        hold,
        audioAtDown,
        rawStroke: null,
        wetMorphStroke: null,
      };
      contacts.set(p.pointerId, c);
      builder.push(p.samples);
      for (const s of p.samples) {
        pointsX.push(s.x);
        pointsY.push(s.y);
      }
      hold.onPoint(p.at, p.t);
      drawWet(c, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      if (!c.hold.snapped) {
        c.builder.push(p.samples);
        for (const s of p.samples) {
          c.pointsX.push(s.x);
          c.pointsY.push(s.y);
        }
      }
      c.hold.onPoint(p.at, p.t);
      drawWet(c, p);
    },
    onPointerUp(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      if (!c.hold.snapped) {
        c.builder.push(p.samples);
      }
      try {
        commit(c);
      } finally {
        drop(p.pointerId);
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
      const style = ctx.settings.style(HIGHLIGHTER_ID);
      hover.render(o, ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW, {
        kind: 'nib',
        diameterPt: style.width,
        color: style.color,
      });
    },
    cursor: () => ({
      css: 'crosshair',
      hoverRadiusPt: ctx.settings.style(HIGHLIGHTER_ID).width / 2,
    }),
    deactivate() {
      for (const c of contacts.values()) c.hold.cancel();
      contacts.clear();
      hover.clear();
      ctx.wet.clear();
    },
  };
};
