/**
 * Study Tape tool (`tape`, codec tool 6; INK-7, B3x item 3).
 *
 * - Draws a freehand opaque strip (`alpha = FF`, constant width, flat caps) via B1a/B1p's
 *   `createOutlineBuilder`, wet ink and `pages.edit` (E1).
 * - Never calls `ctx.strokeEnd.run`.
 * - A path shorter than `INPUT_CONFIG.panSlopPt` is a tap: on a strip it toggles reveal state
 *   in one `history.run`; elsewhere it does nothing.
 * - Palm cancel rolls back (E3); lost capture ends the stroke cleanly (E2).
 */
import {
  canRender,
  createOutlineBuilder,
  encodeStroke,
  TOOL,
  type AudioRef,
  type FinishOptions,
  type OutlineBuilder,
  type Point,
  type StrokeStyle,
} from '@/ink';
import { INPUT_CONFIG } from '../input/config';
import { createHoverPreview } from '../tools/hover';
import { audioAtPenDown, splitForStorage } from '../tools/pen';
import type { CancelReason, Tool, ToolContext, ToolFactory, ToolPointer } from '../types';
import { tapeAnnouncerFor } from './extension';
import { toCoveredColor, toggleTapeOnPage } from './toggle';

export const TAPE_ID = 'tape';

/** Tap hit tolerance in page pt when tapping a strip with the tape tool. */
export const TAPE_TAP_TOLERANCE_PT = 8;

interface TapeContact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  readonly style: StrokeStyle;
  readonly audioAtDown: AudioRef | null;
  lastPt: Point;
  pathLength: number;
}

export const createTapeTool: ToolFactory = (ctx: ToolContext): Tool => {
  const contacts = new Map<number, TapeContact>();
  const hover = createHoverPreview(() => {
    ctx.overlay.request();
  });

  function finishOptions(audioAtDown: AudioRef | null): FinishOptions {
    return audioAtDown === null
      ? { createdAt: ctx.hlc.now() }
      : {
          createdAt: ctx.hlc.now(),
          audio: { recordingId: audioAtDown.recordingId, offsetMs: audioAtDown.offsetMs },
        };
  }

  function drop(pointerId: number): void {
    contacts.delete(pointerId);
    if (contacts.size === 0) ctx.wet.clear();
  }

  function addLength(c: TapeContact, p: ToolPointer): void {
    if (p.samples.length > 0) {
      for (const s of p.samples) {
        c.pathLength += Math.hypot(s.x - c.lastPt.x, s.y - c.lastPt.y);
        c.lastPt = { x: s.x, y: s.y };
      }
    } else {
      c.pathLength += Math.hypot(p.at.x - c.lastPt.x, p.at.y - c.lastPt.y);
      c.lastPt = { x: p.at.x, y: p.at.y };
    }
  }

  function drawWet(c: TapeContact, p: ToolPointer): void {
    const outline = c.builder.peek(p.predicted);
    ctx.wet.draw(
      c.pageId,
      outline,
      { color: c.style.color, tool: TOOL.tape },
      c.builder.dirtyBounds(),
    );
  }

  function handleTap(pageId: string, at: Point): void {
    if (ctx.readOnly()) return;
    for (const id of ctx.hit.strokesAt(pageId, at, TAPE_TAP_TOLERANCE_PT)) {
      const stroke = ctx.hit.stroke(pageId, id);
      if (stroke !== null && canRender(stroke) && stroke.tool === TOOL.tape) {
        const res = ctx.pages.edit(
          pageId,
          ctx.strings.tapeToggle ?? 'Reveal or hide tape',
          (page) => toggleTapeOnPage(page, id),
        );
        if (res?.value.toggled) {
          const msg = res.value.revealed
            ? (ctx.strings.tapeRevealed ?? 'Tape revealed')
            : (ctx.strings.tapeHidden ?? 'Tape hidden');
          const announce =
            (ctx as { announce?: (m: string) => void }).announce ?? tapeAnnouncerFor(ctx.engine);
          announce?.(msg);
        }
        return;
      }
    }
  }

  return {
    onPointerDown(p) {
      hover.clear();
      if (contacts.has(p.pointerId) || ctx.readOnly()) return;
      const base = ctx.settings.style(TAPE_ID);
      const style: StrokeStyle = Object.freeze({
        ...base,
        color: toCoveredColor(base.color),
      });
      const builder = createOutlineBuilder({
        tool: TOOL.tape,
        style,
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      const first = p.samples[0];
      const startPt: Point =
        first !== undefined ? { x: first.x, y: first.y } : { x: p.at.x, y: p.at.y };
      const c: TapeContact = {
        pageId: p.pageId,
        builder,
        style,
        audioAtDown: audioAtPenDown(ctx.recordingClock),
        lastPt: startPt,
        pathLength: 0,
      };
      contacts.set(p.pointerId, c);
      builder.push(p.samples);
      addLength(c, p);
      drawWet(c, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      addLength(c, p);
      drawWet(c, p);
    },
    onPointerUp(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      addLength(c, p);
      try {
        if (ctx.readOnly()) return;
        const zoom = ctx.camera.zoom();
        if (c.pathLength * zoom < INPUT_CONFIG.panSlopPt.value) {
          handleTap(c.pageId, p.at);
          return;
        }
        if (c.builder.sampleCount === 0) return;
        const raw = c.builder.finish(finishOptions(c.audioAtDown)).stroke;
        const pieces = splitForStorage(raw);
        const bytes = pieces.map((piece) => encodeStroke(piece));
        ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
          for (const b of bytes) page.setStroke(ctx.ids.newId(), b, 'local');
        });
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
    overlayActive: () => hover.active() && (ctx.settings.hoverPreview?.() ?? true),
    renderOverlay(o) {
      const style = ctx.settings.style(TAPE_ID);
      hover.render(o, ctx.settings.hoverPreview?.() ?? true, {
        kind: 'nib',
        diameterPt: style.width,
        color: toCoveredColor(style.color),
      });
    },
    cursor: () => ({ css: 'crosshair', hoverRadiusPt: ctx.settings.style(TAPE_ID).width / 2 }),
    deactivate() {
      contacts.clear();
      hover.clear();
      ctx.wet.clear();
    },
  };
};
