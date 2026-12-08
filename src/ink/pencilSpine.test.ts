/**
 * B1p: a pencil's spine skips the grain. `strokeSpine`, and `strokeBounds` through it, run for
 * every stroke in the spatial index, hit testing, the lasso and the eraser, so the core they
 * read (`spineCore`) must not build grain state whose hole work would be thrown away, and
 * skipping it must not change the spine by a bit. No module mock: the node project shares one
 * module graph across files (`isolate: false`), so a mock of `./pencil` never reaches `core.ts`.
 */
import { describe, expect, it } from 'vitest';
import { createCore, pointRadius } from './core';
import { strokeBounds } from './hit';
import {
  coreConfigFor,
  feedStroke,
  outlineBounds,
  outlineStroke,
  spineCore,
  strokeSpine,
} from './outline';
import { TOOL, type StrokeData } from './types';
import { makeStroke } from '@/test/ink/fixtures';

/** 400 pt of tilted, wavy shading whose pressure ramps, so the grain has holes to place. */
function shading(): StrokeData {
  const x = Array.from({ length: 401 }, (_, i) => 0.37 + i);
  return makeStroke({
    tool: TOOL.pencil,
    style: { width: 16 },
    x,
    y: x.map((v) => 5.11 + 4 * Math.sin(v / 30)),
    t: x.map((_, i) => i * 4),
    pressure: x.map((_, i) => 0.2 + 0.6 * ((i % 50) / 50)),
    altitude: x.map(() => 0.6),
    azimuth: x.map(() => 1),
  });
}

describe('pencil spine (B1p)', () => {
  it('the core strokeSpine reads has no grain; the outline keeps its holes inside strokeBounds', () => {
    const s = shading();
    const lean = spineCore(s);
    expect(lean.grain).toBeNull();
    expect(lean.n).toBe(s.samples.x.length);
    const o = outlineStroke(s);
    expect(o.contours.length).toBeGreaterThan(o.bodyContours ?? 0);
    const ob = outlineBounds(o);
    const sb = strokeBounds(s);
    expect(ob).not.toBeNull();
    if (ob === null) return;
    expect(ob.x).toBeGreaterThanOrEqual(sb.x);
    expect(ob.y).toBeGreaterThanOrEqual(sb.y);
    expect(ob.x + ob.w).toBeLessThanOrEqual(sb.x + sb.w);
    expect(ob.y + ob.h).toBeLessThanOrEqual(sb.y + sb.h);
  });

  it('the spine equals a grained core’s centreline, pressure and half-widths bit for bit', () => {
    const s = shading();
    const core = createCore(coreConfigFor(s, true));
    feedStroke(core, s);
    expect(core.grain?.cells ?? 0).toBeGreaterThan(0);
    const sp = strokeSpine(s);
    const n = s.samples.x.length;
    expect(sp.x).toEqual(core.sx.slice(0, n));
    expect(sp.y).toEqual(core.sy.slice(0, n));
    expect(sp.pressure).toEqual(core.sep.slice(0, n));
    expect(Array.from(sp.halfWidth)).toEqual(
      Array.from({ length: n }, (_, i) => pointRadius(core, core.sk[i] ?? 0)),
    );
  });

  it('a malformed stroke still throws before any core is built', () => {
    const s = shading();
    const bad: StrokeData = { ...s, samples: { ...s.samples, y: s.samples.y.slice(1) } };
    expect(() => spineCore(bad)).toThrow();
    expect(() => strokeSpine(bad)).toThrow();
  });
});
