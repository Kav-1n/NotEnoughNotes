/**
 * The built-in ballpoint (B1b item 11). One `Tool` registered as `ballpoint`: an outline builder per contact
 * (`createOutlineBuilder` with the contact's pointer type and `caps.twistSeen`), wet ink drawn synchronously in every
 * move from `peek(predicted)` into `builder.dirtyBounds()` (predicted samples are never stored or committed), and on
 * lift `finish` → stroke-end filters → one `pages.edit` (`history.run` with meta, `ensureMeta` first on a blank page)
 * writing `encodeStroke` bytes with `setStroke`. The engine draws a local commit onto the ink tiles from the page's
 * change event in the same task, and the tool clears its wet ink right after, so committed ink replaces wet ink in the
 * same frame. A stroke longer than `MAX_SAMPLES` is split with `sliceStroke` into 20,000-sample pieces (the joins
 * render as butt-ended outlines meeting at a shared sample). Read-only (D4) and a busy history write nothing. A stroke
 * links to the recording that runs at pen-down, at that offset (B1b-fix ruling 2).
 */
import {
  MAX_SAMPLES,
  TOOL,
  createOutlineBuilder,
  encodeStroke,
  isValidAudio,
  sliceStroke,
  strokeBounds,
  type AudioRef,
  type FinishOptions,
  type OutlineBuilder,
  type StrokeData,
  type StrokeStyle,
} from '@/ink';
import type {
  CancelReason,
  RecordingClock,
  Tool,
  ToolContext,
  ToolFactory,
  ToolPointer,
} from '../types';

export const BALLPOINT_ID = 'ballpoint';

/** Obsidian `ink.pen.obsidian` (tokens.md §2.2), 2 pt (03-tool-options §2.1), stabiliser 0. */
export const BALLPOINT_DEFAULT_STYLE: StrokeStyle = Object.freeze({
  color: '#191820FF',
  width: 2,
  stabiliser: 0,
  dashed: false,
  nibAngle: 'auto',
});

/** Splits a stroke into pieces of at most `MAX_SAMPLES` samples that share their boundary sample. */
export function splitForStorage(stroke: StrokeData, max = MAX_SAMPLES): StrokeData[] {
  const n = stroke.samples.x.length;
  if (n <= max) return [stroke];
  const ranges: { from: number; to: number }[] = [];
  // Consecutive pieces share one sample so the line stays continuous.
  for (let from = 0; from < n - 1; from += max - 1) {
    ranges.push({ from, to: Math.min(n - 1, from + max - 1) });
  }
  return sliceStroke(stroke, ranges);
}

interface Contact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  readonly style: StrokeStyle;
  /** The recording position at pen-down (B1b-fix ruling 2): the stroke links to it even if recording stops first. */
  readonly audio: AudioRef | null;
}

/**
 * Samples the recording clock once, at pen-down: `null` while nothing records. The offset is rounded to whole ms; a
 * reference the codec would refuse is dropped, so it can never cost the stroke.
 */
export function audioAtPenDown(clock: RecordingClock | undefined): AudioRef | null {
  const current = clock?.current() ?? null;
  if (current === null) return null;
  const audio = {
    recordingId: current.recordingId,
    offsetMs: Math.max(0, Math.round(current.offsetMs)),
  };
  return isValidAudio(audio) ? audio : null;
}

export const createBallpoint: ToolFactory = (ctx: ToolContext): Tool => {
  const contacts = new Map<number, Contact>();
  const paint = (style: StrokeStyle) => ({ color: style.color, tool: TOOL.ballpoint });

  function draw(c: Contact, p: ToolPointer): void {
    const outline = c.builder.peek(p.predicted);
    ctx.wet.draw(c.pageId, outline, paint(c.style), c.builder.dirtyBounds());
  }

  function drop(pointerId: number): void {
    contacts.delete(pointerId);
    if (contacts.size === 0) ctx.wet.clear();
  }

  function commit(c: Contact): void {
    if (c.builder.sampleCount === 0 || ctx.readOnly()) return;
    const options: FinishOptions =
      c.audio === null
        ? { createdAt: ctx.hlc.now() }
        : { createdAt: ctx.hlc.now(), audio: c.audio };
    const { stroke } = c.builder.finish(options);
    const consumed = ctx.strokeEnd.run({
      pageId: c.pageId,
      toolId: BALLPOINT_ID,
      data: stroke,
      bounds: strokeBounds(stroke),
    });
    if (consumed) return;
    const pieces = splitForStorage(stroke);
    const bytes = pieces.map((piece) => encodeStroke(piece));
    ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
      for (const b of bytes) page.setStroke(ctx.ids.newId(), b, 'local');
    });
  }

  return {
    onPointerDown(p) {
      if (contacts.has(p.pointerId)) return;
      const style = ctx.settings.style(BALLPOINT_ID);
      const builder = createOutlineBuilder({
        tool: TOOL.ballpoint,
        style,
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      const c: Contact = {
        pageId: p.pageId,
        builder,
        style,
        // Sampled once: a recording that starts mid-stroke does not link the stroke.
        audio: audioAtPenDown(ctx.recordingClock),
      };
      contacts.set(p.pointerId, c);
      builder.push(p.samples);
      draw(c, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      draw(c, p);
    },
    onPointerUp(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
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
    cursor: () => ({ css: 'crosshair' }),
    deactivate() {
      contacts.clear();
      ctx.wet.clear();
    },
  };
};
