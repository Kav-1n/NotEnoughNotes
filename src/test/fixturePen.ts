/**
 * A small pen for tests that compose an engine without a shipped tool (B12 Test Pad tests, J15). B12 imports no B3
 * module (zero imports between B3, B3s and B12), so the Test Pad's tests install this pen through
 * `TestPadDeps.install`, where B13's `GestureTestPad` installs B3's pens (coordinator ruling, msg_20fbf241ba2c). It
 * follows the core tests' fixture pen (`src/engine/core/engine.test.ts`, B1b-fix ruling 1.6): wet ink from the outline
 * builder on every move; on lift, one stroke through the stroke-end filters (the scribble filter), then `pages.edit`.
 * Like B3's draw-and-hold, it reports `holdShape` through `ctx.emitGesture` once a stroke rests for the default snap
 * delay.
 */
import type { ToolFactory, ToolPointer, ToolRegistry } from '@/engine';
import { DEFAULT_TOOL_ID } from '@/engine/core/defaults';
import { createOutlineBuilder, encodeStroke, strokeBounds, TOOL, type OutlineBuilder } from '@/ink';
import { DEFAULT_GESTURES } from '@/model/prefs';

/** The engine's default tool id (the ballpoint's): an engine selects it at mount. */
export const FIXTURE_PEN_ID = DEFAULT_TOOL_ID;

/** Page pt a resting pen may drift and still rest (B3's draw-and-hold allows 4 pt, `snapDriftPt`). */
const REST_DRIFT_PT = 4;

interface Contact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  /** Where and since when (services clock) the pen rests. */
  rest: { readonly x: number; readonly y: number; readonly since: number };
  held: boolean;
}

export const createFixturePen: ToolFactory = (ctx) => {
  const contacts = new Map<number, Contact>();
  const draw = (c: Contact, p: ToolPointer): void => {
    const { color } = ctx.settings.style(FIXTURE_PEN_ID);
    ctx.wet.draw(
      c.pageId,
      c.builder.peek(p.predicted),
      { color, tool: TOOL.ballpoint },
      c.builder.dirtyBounds(),
    );
  };
  /** Reports `holdShape` once per stroke when the pen rested for the default `snap.delayMs`. */
  const rest = (c: Contact, p: ToolPointer): void => {
    const now = ctx.clock.now();
    if (Math.hypot(p.at.x - c.rest.x, p.at.y - c.rest.y) > REST_DRIFT_PT) {
      c.rest = { x: p.at.x, y: p.at.y, since: now };
      return;
    }
    if (c.held || now - c.rest.since < DEFAULT_GESTURES['snap.delayMs']) return;
    c.held = true;
    ctx.emitGesture({ kind: 'holdShape', at: now });
  };
  const drop = (pointerId: number): void => {
    contacts.delete(pointerId);
    if (contacts.size === 0) ctx.wet.clear();
  };
  return {
    onPointerDown(p) {
      const builder = createOutlineBuilder({
        tool: TOOL.ballpoint,
        style: ctx.settings.style(FIXTURE_PEN_ID),
        pointerType: p.pointerType,
        twistSeen: p.twistSeen,
      });
      const c: Contact = {
        pageId: p.pageId,
        builder,
        rest: { x: p.at.x, y: p.at.y, since: ctx.clock.now() },
        held: false,
      };
      contacts.set(p.pointerId, c);
      builder.push(p.samples);
      draw(c, p);
    },
    onPointerMove(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      rest(c, p);
      draw(c, p);
    },
    onPointerUp(p) {
      const c = contacts.get(p.pointerId);
      if (c === undefined) return;
      c.builder.push(p.samples);
      rest(c, p);
      try {
        if (c.builder.sampleCount === 0 || ctx.readOnly()) return;
        const { stroke } = c.builder.finish({ createdAt: ctx.hlc.now() });
        const bounds = strokeBounds(stroke);
        if (ctx.strokeEnd.run({ pageId: c.pageId, toolId: FIXTURE_PEN_ID, data: stroke, bounds }))
          return;
        ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
          page.setStroke(ctx.ids.newId(), encodeStroke(stroke), 'local');
        });
      } finally {
        drop(p.pointerId);
      }
    },
    onPointerCancel(p) {
      drop(p.pointerId);
    },
    cursor: () => ({ css: 'crosshair' }),
    deactivate() {
      contacts.clear();
      ctx.wet.clear();
    },
  };
};

/** Registers the fixture pen on a tool registry (a `TestPadDeps.install`); returns its cleanup. */
export function installFixturePen(registries: {
  readonly tools: Pick<ToolRegistry, 'register'>;
}): () => void {
  return registries.tools.register(FIXTURE_PEN_ID, createFixturePen);
}
