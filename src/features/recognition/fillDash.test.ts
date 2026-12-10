/**
 * C6 item 14, B10: recognition reads the strokes it decodes from page bytes through `isWritingStroke` (worker.ts,
 * convert.ts: pens and pencil without a shape fit). A dashed or dotted freehand stroke stays a writing stroke, and a
 * filled shape keeps its fit through the codec, so it stays out with or without its line style. Spec item 14 names
 * src/engine/selection/fillDash.test.ts, but engine tests cannot import '@/features'; that file pins the input (the
 * Line style op keeps the tool and leaves freehand ink without a fit) and this one the rule.
 */
import { describe, expect, it } from 'vitest';
import {
  decodeStroke,
  encodeStroke,
  isDashable,
  shapeSamples,
  SHAPE_KIND,
  TOOL,
  withFill,
  withLineStyle,
  type LineStyle,
  type ShapeFit,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { makeStroke } from '@/test/ink/fixtures';
import { isWritingStroke } from './segment';

/** The stroke as the recognition worker reads it: decoded from its stored bytes. */
function stored(s: StrokeData): StrokeData {
  const r = decodeStroke(encodeStroke(s));
  if (!r.ok) throw new Error('stroke did not round-trip');
  return r.stroke;
}

function freehand(tool: ToolCode, look: LineStyle): StrokeData {
  const s = makeStroke({
    tool,
    style: { width: 2 },
    x: [100, 112, 124, 136, 148],
    y: [200, 190, 205, 192, 201],
    pressure: [0.4, 0.5, 0.6, 0.5, 0.4],
  });
  return { ...s, style: withLineStyle(s.style, look) };
}

function filledShape(tool: ToolCode, look: LineStyle, fit: ShapeFit): StrokeData {
  const raw = makeStroke({
    tool,
    style: { width: 2 },
    x: [fit.params[0] ?? 0, fit.params[2] ?? 0],
    y: [fit.params[1] ?? 0, fit.params[3] ?? 0],
    pressure: [0.5, 0.5],
  });
  const s = shapeSamples(fit, raw);
  if (s === null) throw new Error('no shape samples');
  return { ...s, style: withLineStyle(withFill(s.style, true), look) };
}

const LOOKS: readonly LineStyle[] = ['solid', 'dashed', 'dotted'];

describe('[C6 item 14, B10] recognition keeps dashed writing and excludes filled shapes', () => {
  it('a dashed or dotted ballpoint or fineliner freehand stroke is still a writing stroke', () => {
    for (const tool of [TOOL.ballpoint, TOOL.fineliner]) {
      for (const look of LOOKS) {
        const s = stored(freehand(tool, look));
        expect(s.shape, `${String(tool)} ${look}`).toBeUndefined();
        expect(isWritingStroke(s), `${String(tool)} ${look}`).toBe(true);
      }
    }
  });

  it('a filled closed shape keeps its fit through the codec and is never a writing stroke', () => {
    const fits: readonly ShapeFit[] = [
      { kind: SHAPE_KIND.rectangle, params: [150, 120, 80, 50, 0] },
      { kind: SHAPE_KIND.triangle, params: [260, 100, 340, 100, 300, 180] },
      { kind: SHAPE_KIND.ellipse, params: [140, 300, 45, 28, 0] },
    ];
    for (const fit of fits) {
      for (const tool of [TOOL.ballpoint, TOOL.fountain, TOOL.fineliner, TOOL.pencil]) {
        // Only the ballpoint and fineliner dash (`isDashable`); the fountain pen and pencil fill solid.
        for (const look of isDashable(tool) ? LOOKS : (['solid'] as const)) {
          const s = stored(filledShape(tool, look, fit));
          const name = `kind ${String(fit.kind)}, tool ${String(tool)}, ${look}`;
          expect(s.style.filled, name).toBe(true);
          expect(s.shape?.kind, name).toBe(fit.kind);
          expect(isWritingStroke(s), name).toBe(false);
        }
      }
    }
  });
});
