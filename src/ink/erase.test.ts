/**
 * `sliceStroke` and the precise eraser (B1a §4; PRD INK-5; ADR-0003 §2).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  HLC,
  INK_SEED,
  distanceToVertex,
  makeStroke,
  readingsArb,
  style,
} from '@/test/ink/fixtures';
import { createOutlineBuilder } from './builder';
import { decodeStroke, encodeStroke } from './codec';
import { tailWindow } from './core';
import { preciseErase, sliceStroke } from './erase';
import { outlineStroke, strokeSpine } from './outline';
import { AUTO_NIB_TAU_MS, maxFootprintRadius, penProfile } from './pens';
import { MAX_AUDIO_OFFSET_MS } from './stroke';
import type { StrokeData, ToolCode } from './types';

const TWO_PI = 2 * Math.PI;
const angleDiff = (a: number, b: number): number => {
  const d = (((a - b) % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.min(d, TWO_PI - d);
};
const AUDIO = { recordingId: 'AbCdEfGhIjKlMnOp', offsetMs: 1000 };

function length(s: StrokeData): number {
  const { x, y } = s.samples;
  let len = 0;
  for (let i = 1; i < x.length; i++) {
    len += Math.hypot((x[i] ?? 0) - (x[i - 1] ?? 0), (y[i] ?? 0) - (y[i - 1] ?? 0));
  }
  return len;
}

describe('sliceStroke', () => {
  const s = makeStroke({
    tool: 2,
    style: { width: 3, nibAngle: 30 },
    x: [0, 10, 20, 30, 40],
    y: [0, 0, 10, 10, 0],
    t: [0, 8, 16, 24, 32],
    pressure: [0.1, 0.2, 0.3, 0.4, 0.5],
    altitude: [0.5, 0.6, 0.7, 0.8, 0.9],
    azimuth: [6.2, 0.1, 1, 2, 3],
    twist: [0.1, 6.2, 1, 2, 3],
    audio: AUDIO,
    shape: { kind: 1, params: [0, 0, 40, 0] },
  });

  it('[INK-5] interpolates fractional ends and keeps tool, style, createdAt and the audio offset', () => {
    const [a, b, c, d, e] = sliceStroke(s, [
      { from: 0.5, to: 2 },
      { from: 2.25, to: 4 },
      { from: -3, to: 0.2 },
      { from: 3, to: 99 },
      { from: 1, to: 1 },
    ]);
    if (!a || !b || !c || !d || !e) throw new Error('five pieces expected');
    for (const p of [a, b, c, d, e]) {
      expect(p.tool).toBe(2);
      expect(p.style).toBe(s.style);
      expect(p.createdAt).toBe(s.createdAt);
      expect(p.algorithmVersion).toBe(1);
      expect(p.pressureMode).toBe('measured');
      expect(p.shape).toBeUndefined();
      expect(p.samples.t[0]).toBe(0);
    }
    expect(Array.from(a.samples.x)).toEqual([5, 10, 20]);
    expect(Array.from(a.samples.t)).toEqual([0, 4, 12]);
    expect(a.samples.pressure?.[0]).toBeCloseTo(0.15, 12);
    expect(a.samples.altitude?.[0]).toBeCloseTo(0.55, 12);
    // Angles interpolate along the shorter arc, through 0.
    const az = a.samples.azimuth?.[0] ?? NaN;
    expect(angleDiff(az, 6.2 + (0.1 + TWO_PI - 6.2) / 2)).toBeLessThan(1e-12);
    expect(az).toBeGreaterThanOrEqual(0);
    expect(az).toBeLessThan(TWO_PI);
    expect(angleDiff(a.samples.twist?.[0] ?? NaN, 0.1 - (0.1 + TWO_PI - 6.2) / 2)).toBeLessThan(
      1e-12,
    );
    expect(a.audio).toEqual({ recordingId: AUDIO.recordingId, offsetMs: 1004 });

    expect(Array.from(b.samples.x)).toEqual([22.5, 30, 40]);
    expect(Array.from(b.samples.y)).toEqual([10, 10, 0]);
    expect(Array.from(b.samples.t)).toEqual([0, 6, 14]);
    expect(b.audio?.offsetMs).toBe(1018);
    // Clamped to the stroke.
    expect(Array.from(c.samples.x)).toEqual([0, 2]);
    expect(c.audio?.offsetMs).toBe(1000);
    expect(Array.from(d.samples.x)).toEqual([30, 40]);
    expect(Array.from(e.samples.x)).toEqual([10]);
    expect(Array.from(e.samples.t)).toEqual([0]);
    // The input is untouched.
    expect(Array.from(s.samples.x)).toEqual([0, 10, 20, 30, 40]);
  });

  it('rounds the audio advance to whole ms and clamps it', () => {
    const r = makeStroke({ x: [0, 1, 2], y: [0, 0, 0], t: [0, 9, 18], audio: AUDIO });
    expect(sliceStroke(r, [{ from: 0.5, to: 2 }])[0]?.audio?.offsetMs).toBe(1005);
    const late = { ...r, audio: { ...AUDIO, offsetMs: MAX_AUDIO_OFFSET_MS - 2 } };
    expect(sliceStroke(late, [{ from: 1, to: 2 }])[0]?.audio?.offsetMs).toBe(MAX_AUDIO_OFFSET_MS);
    const bare = sliceStroke(makeStroke({ x: [0, 1], y: [0, 0] }), [{ from: 0, to: 1 }])[0];
    expect(bare?.audio).toBeUndefined();
    expect(bare?.samples.pressure).toBeUndefined();
    expect(bare?.samples.azimuth).toBeUndefined();
    expect(bare?.samples.twist).toBeUndefined();
    expect(bare?.pressureMode).toBe('none');
  });

  it('rejects bad ranges', () => {
    expect(() => sliceStroke(s, [{ from: 2, to: 1 }])).toThrow(/from/);
    expect(() => sliceStroke(s, [{ from: Number.NaN, to: 1 }])).toThrow(/finite/);
    expect(() => sliceStroke(s, [{ from: 0, to: Infinity }])).toThrow(/finite/);
    expect(sliceStroke(s, [])).toEqual([]);
  });
});

describe('preciseErase', () => {
  // A fineliner (half-width 1) along y = 0, one sample per pt, 8 ms apart.
  const xs = Array.from({ length: 101 }, (_, i) => i);
  const ink = (
    over: Partial<Parameters<typeof makeStroke>[0]> = {},
    withPressure = true,
  ): StrokeData =>
    makeStroke({
      tool: 3,
      style: { width: 2, stabiliser: 40 },
      x: xs,
      y: xs.map(() => 0),
      ...(withPressure ? { pressure: xs.map(() => 0.5) } : {}),
      audio: AUDIO,
      ...over,
    });

  it('[INK-5] cuts at the exact crossings and keeps tool, style, createdAt and audio offsets', () => {
    const s = ink();
    const pieces = preciseErase(s, [{ x: 50, y: 0 }], 3);
    expect(pieces).not.toBeNull();
    const [left, right] = pieces ?? [];
    if (!left || !right) throw new Error('two pieces expected');
    expect(pieces).toHaveLength(2);
    // Erased where the spine is within radius + half-width (3 + 1) of the eraser.
    expect(left.samples.x[left.samples.x.length - 1]).toBeCloseTo(46, 9);
    expect(right.samples.x[0]).toBeCloseTo(54, 9);
    expect(left.samples.x[0]).toBe(0);
    // Pieces store the filtered spine (stabiliser 40 lags behind the last sample).
    expect(right.samples.x[right.samples.x.length - 1]).toBe(strokeSpine(s).x[100]);
    expect(right.samples.x[right.samples.x.length - 1]).toBeLessThan(100);
    for (const p of [left, right]) {
      expect(p.tool).toBe(3);
      expect(p.style).toEqual({ ...s.style, stabiliser: 0 });
      expect(p.createdAt).toBe(s.createdAt);
      expect(p.pressureMode).toBe('measured');
      expect(p.samples.t[0]).toBe(0);
      expect(Array.from(p.samples.pressure ?? [])).toEqual(
        Array.from(p.samples.x, () => 128 / 255),
      );
    }
    expect(left.audio).toEqual(AUDIO);
    // The cut time is the time where the (lagging) filtered spine reaches x = 54.
    const sx = strokeSpine(s).x;
    let k = 0;
    while ((sx[k + 1] ?? Infinity) < 54) k++;
    const x0 = sx[k] ?? 0;
    const x1 = sx[k + 1] ?? 0;
    const tCut = (k + (54 - x0) / (x1 - x0)) * 8;
    expect(tCut).toBeGreaterThan(54 * 8);
    expect(right.audio?.offsetMs).toBe(AUDIO.offsetMs + Math.round(tCut));
  });

  it('[INK-5] keeps the pressure mode: none stays none, simulated becomes the measured effective pressure', () => {
    const none = preciseErase(ink({ pressureMode: 'none' }, false), [{ x: 50, y: 0 }], 3);
    expect(none?.[0]?.pressureMode).toBe('none');
    expect(none?.[0]?.samples.pressure).toBeUndefined();
    const sim = ink({ pressureMode: 'simulated' }, false);
    const piece = preciseErase(sim, [{ x: 50, y: 0 }], 3)?.[1];
    expect(piece?.pressureMode).toBe('measured');
    const spine = strokeSpine(sim);
    expect(piece?.samples.pressure?.[1]).toBe(spine.pressure[55]);
  });

  it('returns null when untouched and [] when everything is erased', () => {
    const s = ink();
    expect(preciseErase(s, [], 3)).toBeNull();
    expect(preciseErase(s, [{ x: 50, y: 10 }], 3)).toBeNull();
    expect(preciseErase(s, [{ x: 50, y: 4.01 }], 3)).toBeNull();
    expect(preciseErase(s, [{ x: 50, y: 3.99 }], 3)).not.toBeNull();
    expect(
      preciseErase(
        s,
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        1,
      ),
    ).toEqual([]);
    const dot = makeStroke({ x: [5], y: [5], style: { width: 2 } });
    expect(preciseErase(dot, [{ x: 8, y: 5 }], 1.5)).toBeNull();
    expect(preciseErase(dot, [{ x: 7, y: 5 }], 1.5)).toEqual([]);
  });

  it('trims ends and cuts once per crossing of a multi-segment path', () => {
    const s = ink();
    const end = preciseErase(s, [{ x: 100, y: 0 }], 3);
    expect(end).toHaveLength(1);
    expect(end?.[0]?.samples.x[end[0].samples.x.length - 1]).toBeCloseTo(96, 9);
    const zigzag = [
      { x: 20, y: -10 },
      { x: 30, y: 10 },
      { x: 60, y: -10 },
      { x: 70, y: 10 },
    ];
    const pieces = preciseErase(s, zigzag, 0.5) ?? [];
    expect(pieces).toHaveLength(4);
    for (let i = 1; i < pieces.length; i++) {
      expect(pieces[i]?.samples.x[0] ?? 0).toBeGreaterThan(
        pieces[i - 1]?.samples.x[(pieces[i - 1]?.samples.x.length ?? 1) - 1] ?? 0,
      );
    }
  });

  it('[Issue 1] a sliver shorter than the 1/64 pt grid is dropped, not kept at length 0 after the codec', () => {
    // The reviewer's repro: the cut lands 1e-13 pt from the end before snapping.
    const s = makeStroke({
      tool: 3,
      style: { width: 4, stabiliser: 0 },
      x: [0, 10],
      y: [0, 0],
      t: [0, 80],
    });
    expect(preciseErase(s, [{ x: -0.001, y: 0 }], 8)).toEqual([]);
    // Two cuts within 1/64 pt of each other leave no sliver between them.
    const long = ink({ style: { width: 2, stabiliser: 0 } });
    const reach = 2 + (strokeSpine(long).halfWidth[50] ?? 0);
    const second = 40 + 2 * reach + 0.005;
    const two = preciseErase(
      long,
      [
        { x: 40, y: -20 },
        { x: 40, y: 20 },
        { x: second, y: 20 },
        { x: second, y: -20 },
      ],
      2,
    );
    expect(two).toHaveLength(2);
    for (const piece of two ?? []) {
      expect(length(piece)).toBeGreaterThan(0);
    }
  });

  it('[Issue 1] every piece has a non-zero snapped spine and survives the codec round trip unchanged', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ToolCode>(1, 2, 3, 4),
        fc.double({ min: 0.5, max: 16, noNaN: true }),
        fc.integer({ min: 0, max: 40 }),
        readingsArb({ minLength: 2, maxLength: 30 }),
        fc.array(
          fc.record({
            x: fc.double({ min: -20, max: 220, noNaN: true }),
            y: fc.double({ min: -20, max: 220, noNaN: true }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        fc.double({ min: 0.001, max: 12, noNaN: true }),
        (tool, width, stabiliser, readings, path, radius) => {
          const b = createOutlineBuilder({
            tool,
            style: style({ width, stabiliser }),
            pointerType: 'pen',
            twistSeen: false,
          });
          b.push(readings);
          const { stroke } = b.finish({ createdAt: HLC });
          const pieces = preciseErase(stroke, path, radius);
          for (const piece of pieces ?? []) {
            expect(length(piece)).toBeGreaterThan(0);
            const decoded = decodeStroke(encodeStroke(piece));
            expect(decoded.ok).toBe(true);
            if (!decoded.ok) return;
            expect(Array.from(decoded.stroke.samples.x)).toEqual(Array.from(piece.samples.x));
            expect(Array.from(decoded.stroke.samples.y)).toEqual(Array.from(piece.samples.y));
            expect(length(decoded.stroke)).toBeGreaterThan(0);
          }
        },
      ),
      { seed: INK_SEED, numRuns: 300 },
    );
  });

  it('[INK-5] never returns zero-length pieces, and kept ink stays put outside the documented window', () => {
    let checkedVertices = 0;
    fc.assert(
      fc.property(
        fc.constantFrom<ToolCode>(1, 2, 3, 4),
        fc.integer({ min: 0, max: 100 }),
        fc.oneof(
          fc.constant('auto' as const),
          fc.integer({ min: 0, max: 17999 }).map((v) => v / 100),
        ),
        fc.double({ min: 0.5, max: 16, noNaN: true }),
        readingsArb({ minLength: 10, maxLength: 60, angles: true, twist: true }),
        fc.double({ min: 0.1, max: 0.9, noNaN: true }),
        fc.double({ min: 0.5, max: 6, noNaN: true }),
        fc.double({ min: 0, max: Math.PI, noNaN: true }),
        (tool, stabiliser, nibAngle, width, readings, where, radius, heading) => {
          const b = createOutlineBuilder({
            tool,
            style: style({ width, stabiliser, nibAngle }),
            pointerType: 'pen',
            twistSeen: true,
          });
          b.push(readings);
          const { stroke, outline } = b.finish({ createdAt: HLC, audio: AUDIO });
          const sp = strokeSpine(stroke);
          const last = sp.x.length - 1;
          let spTotal = 0;
          for (let i = 1; i <= last; i++) {
            spTotal += Math.hypot(
              (sp.x[i] ?? 0) - (sp.x[i - 1] ?? 0),
              (sp.y[i] ?? 0) - (sp.y[i - 1] ?? 0),
            );
          }
          const k = Math.floor(where * last);
          const cx = sp.x[k] ?? 0;
          const cy = sp.y[k] ?? 0;
          const path = [
            { x: cx - 20 * Math.cos(heading), y: cy - 20 * Math.sin(heading) },
            { x: cx + 20 * Math.cos(heading), y: cy + 20 * Math.sin(heading) },
          ];
          const pieces = preciseErase(stroke, path, radius);
          expect(pieces).not.toBeNull();
          const W = tailWindow(penProfile(tool, Math.fround(width)));
          const R = maxFootprintRadius(stroke);
          let prevOffset = AUDIO.offsetMs;
          for (const piece of pieces ?? []) {
            expect(length(piece)).toBeGreaterThan(0);
            expect(piece.style).toEqual({ ...stroke.style, stabiliser: 0 });
            expect(piece.tool).toBe(tool);
            expect(piece.createdAt).toBe(stroke.createdAt);
            const offset = piece.audio?.offsetMs ?? -1;
            expect(offset).toBeGreaterThanOrEqual(prevOffset);
            prevOffset = offset;

            const ps = strokeSpine(piece);
            const n = ps.x.length;
            // Locate the piece in the original: its sample 1 is an original sample.
            let off = -1;
            for (let i = 0; i <= last && off < 0; i++) {
              if (sp.x[i] === ps.x[1] && sp.y[i] === ps.y[1]) off = i - 1;
            }
            if (n < 3 || off < 0) continue;
            const newStart = !(
              off === -1 ||
              (off === 0 && ps.x[0] === sp.x[0] && ps.y[0] === sp.y[0])
            );
            const newEnd = !(
              off + n - 1 === last &&
              ps.x[n - 1] === sp.x[last] &&
              ps.y[n - 1] === sp.y[last]
            );
            const runs = [0];
            for (let j = 1; j < n; j++) {
              runs.push(
                (runs[j - 1] ?? 0) +
                  Math.hypot(
                    (ps.x[j] ?? 0) - (ps.x[j - 1] ?? 0),
                    (ps.y[j] ?? 0) - (ps.y[j - 1] ?? 0),
                  ),
              );
            }
            const total = runs[n - 1] ?? 0;
            const autoNib = tool === 2 && nibAngle === 'auto';
            // A piece (or an original) shorter than the pen's short range is blended toward the
            // tap's shape as a whole (src/ink/README.md), so all of it is volatile; so is a
            // fountain piece with two distinct points (drawn through upstream's 2 → 5 lerp).
            const shortRange = penProfile(tool, Math.fround(width)).shortRange;
            let distinct = 1;
            for (let j = 1; j < n; j++) {
              if (ps.x[j] !== ps.x[j - 1] || ps.y[j] !== ps.y[j - 1]) distinct++;
            }
            const whole =
              total < shortRange || spTotal < shortRange || (tool === 2 && distinct < 3);
            // The documented window (docs/notes/B1a.md): near a new end, the first two
            // samples after a new start, and the auto nib's smoothing restart (10 τ).
            const unsettled = (j: number): boolean =>
              whole ||
              (newStart &&
                (j < 2 ||
                  (runs[j] ?? 0) < W + 2 * R ||
                  (autoNib && (ps.t[j] ?? 0) < 10 * AUTO_NIB_TAU_MS))) ||
              (newEnd && (j === n - 1 || total - (runs[j] ?? 0) < W + 2 * R));
            for (let j = 1; j < n - 1; j++) {
              // Positions and effective pressure are kept exactly.
              expect(ps.x[j]).toBe(sp.x[off + j]);
              expect(ps.y[j]).toBe(sp.y[off + j]);
              expect(ps.pressure[j]).toBe(sp.pressure[off + j]);
              if (!unsettled(j)) {
                expect(
                  Math.abs((ps.halfWidth[j] ?? 0) - (sp.halfWidth[off + j] ?? 0)),
                ).toBeLessThanOrEqual(1 / 128);
              }
            }
            if (whole) continue;
            const po = outlineStroke(piece).points;
            for (let v = 0; v + 1 < po.length; v += 2) {
              const vx = po[v] ?? 0;
              const vy = po[v + 1] ?? 0;
              let near = false;
              for (let j = 0; j < n && !near; j++) {
                near =
                  unsettled(j) && Math.hypot(vx - (ps.x[j] ?? 0), vy - (ps.y[j] ?? 0)) <= R + 1e-9;
              }
              if (near) continue;
              checkedVertices++;
              expect(distanceToVertex(vx, vy, outline.points)).toBeLessThanOrEqual(1 / 128);
            }
          }
        },
      ),
      { seed: INK_SEED, numRuns: 400 },
    );
    expect(checkedVertices).toBeGreaterThan(500);
  });
});
