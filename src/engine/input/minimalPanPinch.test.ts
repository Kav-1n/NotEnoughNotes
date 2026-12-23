import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolveInputConfig } from './config';
import type { GestureContact, GestureEffect, GestureInput } from './gesture';
import { minimalPanPinch, PINCH_UNLOCK_STEPS, type PanPinchState } from './minimalPanPinch';

const CONFIG = resolveInputConfig();

function c(id: number, x: number, y: number, t = 0): GestureContact {
  return { id, x, y, t };
}

function run(inputs: GestureInput[]): { state: PanPinchState; effects: GestureEffect[] } {
  let state = minimalPanPinch.initial();
  const effects: GestureEffect[] = [];
  for (const input of inputs) {
    const r = minimalPanPinch.step(state, input, CONFIG);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

const twoDown: GestureInput[] = [
  { kind: 'down', id: 1, t: 0, contacts: [c(1, 100, 100)] },
  { kind: 'down', id: 2, t: 5, contacts: [c(1, 100, 100), c(2, 200, 100)] },
];

describe('minimalPanPinch', () => {
  it('ignores one finger', () => {
    const r = run([
      { kind: 'down', id: 1, t: 0, contacts: [c(1, 100, 100)] },
      { kind: 'move', t: 10, contacts: [c(1, 100, 300)] },
      { kind: 'up', id: 1, t: 20, contacts: [] },
    ]);
    expect(r.effects).toEqual([]);
  });

  it('starts only past the 8 pt slop and does not jump by the slop distance', () => {
    const r = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 107), c(2, 200, 107)] },
    ]);
    expect(r.effects).toEqual([]);
    const s = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 110), c(2, 200, 110)] },
      { kind: 'move', t: 20, contacts: [c(1, 100, 120), c(2, 200, 120)] },
    ]);
    expect(s.effects).toEqual([
      { kind: 'claimCamera', ids: [1, 2] },
      { kind: 'pan', dx: 0, dy: 10 },
    ]);
  });

  it('pinches around the previous centroid without rotation', () => {
    const r = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 90, 100), c(2, 210, 100)] },
      { kind: 'move', t: 20, contacts: [c(1, 30, 100), c(2, 270, 100)] },
      { kind: 'move', t: 30, contacts: [c(1, -90, 100), c(2, 390, 100)] },
    ]);
    expect(r.effects[0]).toEqual({ kind: 'claimCamera', ids: [1, 2] });
    // The second move past the slop unlocks zoom from its distance (240), so the third zooms 240 → 480.
    expect(r.effects.filter((e) => e.kind === 'zoom')).toEqual([
      { kind: 'zoom', factor: 2, cx: 150, cy: 100 },
    ]);
    // Rotating the pair around its centroid at equal distance yields no zoom and no pan.
    const rot = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 110), c(2, 200, 110)] },
      { kind: 'move', t: 20, contacts: [c(1, 150, 60), c(2, 150, 160)] },
    ]);
    expect(rot.effects.filter((e) => e.kind === 'zoom' || e.kind === 'pan')).toEqual([]);
  });

  /** One finger moves per event, as DOM pointer events deliver a two-finger drag. */
  function interleaved(
    steps: readonly (readonly [number, number])[],
    gap = 100,
    horizontal = true,
  ) {
    const inputs: GestureInput[] = [
      { kind: 'down', id: 1, t: 0, contacts: [c(1, 100, 100)] },
      {
        kind: 'down',
        id: 2,
        t: 1,
        contacts: [c(1, 100, 100), horizontal ? c(2, 100 + gap, 100) : c(2, 100, 100 + gap)],
      },
    ];
    let a = { x: 100, y: 100 };
    let b = horizontal ? { x: 100 + gap, y: 100 } : { x: 100, y: 100 + gap };
    let t = 2;
    for (const [dx, dy] of steps) {
      a = { x: a.x + dx, y: a.y + dy };
      inputs.push({ kind: 'move', t: (t += 8), contacts: [c(1, a.x, a.y), c(2, b.x, b.y)] });
      b = { x: b.x + dx, y: b.y + dy };
      inputs.push({ kind: 'move', t: (t += 1), contacts: [c(1, a.x, a.y), c(2, b.x, b.y)] });
    }
    return run(inputs);
  }

  it('never zooms on the interleaved per-finger moves of a pure pan (P1b), whatever the finger axis', () => {
    // The re-review probe: 100 px apart side by side, 8 steps of 31.25 px down. One lagging finger skews the
    // distance to hypot(100, 31.25) for a step; that is inside the slop and never zooms.
    const down = interleaved(Array.from({ length: 8 }, () => [0, 31.25] as const));
    expect(down.effects.filter((e) => e.kind === 'zoom')).toEqual([]);
    expect(down.effects[0]).toEqual({ kind: 'claimCamera', ids: [1, 2] });
    const pans = down.effects.filter((e) => e.kind === 'pan');
    expect(pans.every((e) => e.dx === 0 && e.dy > 0)).toBe(true);
    expect(pans.reduce((sum, e) => sum + e.dy, 0)).toBeCloseTo(250 - 31.25 / 2, 9);
    // Along the finger axis the lagging finger skews the distance by a whole step (31.25 > 8) for one event.
    const sideways = interleaved(Array.from({ length: 8 }, () => [31.25, 0] as const));
    expect(sideways.effects.filter((e) => e.kind === 'zoom')).toEqual([]);
    const stacked = interleaved(
      Array.from({ length: 8 }, () => [0, -40] as const),
      120,
      false,
    );
    expect(stacked.effects.filter((e) => e.kind === 'zoom')).toEqual([]);
  });

  it('never zooms on any interleaved pure translation (property)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.double({ min: -60, max: 60, noNaN: true }),
            fc.double({ min: -60, max: 60, noNaN: true }),
          ),
          { minLength: 1, maxLength: 24 },
        ),
        fc.integer({ min: 20, max: 300 }),
        fc.boolean(),
        (steps, gap, horizontal) => {
          const r = interleaved(steps, gap, horizontal);
          expect(r.effects.filter((e) => e.kind === 'zoom')).toEqual([]);
        },
      ),
    );
  });

  it('unlocks zoom on interleaved per-finger pinch moves and zooms from the unlock distance', () => {
    const inputs: GestureInput[] = [...twoDown];
    let a = 100;
    let b = 200;
    let t = 5;
    for (let i = 0; i < 6; i += 1) {
      a -= 10;
      inputs.push({ kind: 'move', t: (t += 8), contacts: [c(1, a, 100), c(2, b, 100)] });
      b += 10;
      inputs.push({ kind: 'move', t: (t += 1), contacts: [c(1, a, 100), c(2, b, 100)] });
    }
    const r = run(inputs);
    const zooms = r.effects.filter((e) => e.kind === 'zoom');
    expect(zooms.length).toBeGreaterThan(0);
    expect(r.state.zooming).toBe(true);
    // Distances 110 (activates; first past the slop), 120 (second: unlocks), then zooms 120 → 220.
    const product = zooms.reduce((p, e) => p * e.factor, 1);
    expect(product).toBeCloseTo(220 / 120, 9);
    expect(PINCH_UNLOCK_STEPS).toBe(2);
  });

  it('flings with momentum above 0.05 pt/ms over the last 80 ms, else releases', () => {
    const fast = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 110), c(2, 200, 110)] },
      { kind: 'move', t: 30, contacts: [c(1, 100, 130), c(2, 200, 130)] },
      { kind: 'up', id: 1, t: 40, contacts: [c(2, 200, 130)] },
    ]);
    expect(fast.effects.at(-1)).toEqual({ kind: 'momentum', vx: 0, vy: 1 });
    expect(fast.state.phase).toBe('ended');
    const slow = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 110), c(2, 200, 110)] },
      { kind: 'move', t: 300, contacts: [c(1, 100, 111), c(2, 200, 111)] },
      { kind: 'up', id: 1, t: 310, contacts: [c(2, 200, 111)] },
    ]);
    expect(slow.effects.at(-1)).toEqual({ kind: 'release' });
  });

  it('never flings out of a pinch with one finger planted, when the other lifts first', () => {
    const r = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 100), c(2, 220, 100)] },
      { kind: 'move', t: 20, contacts: [c(1, 100, 100), c(2, 240, 100)] },
      { kind: 'move', t: 30, contacts: [c(1, 100, 100), c(2, 260, 100)] },
      { kind: 'move', t: 40, contacts: [c(1, 100, 100), c(2, 280, 100)] },
      { kind: 'up', id: 2, t: 45, contacts: [c(1, 100, 100)] },
    ]);
    expect(r.state.phase).toBe('ended');
    expect(r.effects.at(-1)).toEqual({ kind: 'release' });
  });

  it('never flings when one finger is planted and the other moves across it', () => {
    const moves: GestureInput[] = [1, 2, 3, 4, 5, 6].map((i) => ({
      kind: 'move',
      t: i * 10,
      contacts: [c(1, 100, 100), c(2, 200, 100 + i * 5)],
    }));
    const r = run([...twoDown, ...moves, { kind: 'up', id: 2, t: 65, contacts: [c(1, 100, 100)] }]);
    expect(r.effects.some((e) => e.kind === 'pan')).toBe(true);
    expect(r.effects.at(-1)).toEqual({ kind: 'release' });
  });

  it('still flings a two-finger flick that arrives one finger at a time', () => {
    const moves: GestureInput[] = [1, 2, 3, 4, 5, 6].flatMap((i): GestureInput[] => [
      { kind: 'move', t: i * 16, contacts: [c(1, 100, 100 + i * 15), c(2, 200, 85 + i * 15)] },
      { kind: 'move', t: i * 16 + 1, contacts: [c(1, 100, 100 + i * 15), c(2, 200, 100 + i * 15)] },
    ]);
    const r = run([
      ...twoDown,
      ...moves,
      { kind: 'up', id: 2, t: 100, contacts: [c(1, 100, 190)] },
    ]);
    expect(r.effects.at(-1)).toMatchObject({ kind: 'momentum' });
  });

  it.each([
    [40, 40],
    [100, 80],
    [100, 150],
  ])('glides after a pinch of %i pt a finger ends in a %i pt flick', (spread, flick) => {
    // Apart along x, then both right together: finger 1 comes back towards where it started.
    const apart: GestureInput[] = [1, 2, 3, 4].map((i) => ({
      kind: 'move',
      t: i * 100,
      contacts: [c(1, 100 - (i * spread) / 4, 100), c(2, 200 + (i * spread) / 4, 100)],
    }));
    const across: GestureInput[] = [1, 2, 3, 4].map((i) => ({
      kind: 'move',
      t: 500 + i * 16,
      contacts: [
        c(1, 100 - spread + (i * flick) / 4, 100),
        c(2, 200 + spread + (i * flick) / 4, 100),
      ],
    }));
    const r = run([
      ...twoDown,
      ...apart,
      ...across,
      { kind: 'up', id: 2, t: 570, contacts: [c(1, 100 - spread + flick, 100)] },
    ]);
    expect(r.effects.at(-1)).toMatchObject({ kind: 'momentum' });
  });

  it('ends on pen down, on a third finger and on cancel, and ignores leftovers until all fingers lift', () => {
    const pen = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 120), c(2, 200, 120)] },
      { kind: 'penDown', t: 15 },
      { kind: 'move', t: 20, contacts: [c(1, 100, 160), c(2, 200, 160)] },
    ]);
    expect(pen.effects.at(-1)).toEqual({ kind: 'release' });
    const three = run([
      ...twoDown,
      { kind: 'down', id: 3, t: 8, contacts: [c(1, 100, 100), c(2, 200, 100), c(3, 300, 100)] },
      { kind: 'move', t: 20, contacts: [c(1, 100, 160), c(2, 200, 160), c(3, 300, 160)] },
    ]);
    expect(three.effects).toEqual([]);
    const cancel = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 120), c(2, 200, 120)] },
      { kind: 'cancel', id: 2, t: 12, contacts: [c(1, 100, 120)] },
      { kind: 'up', id: 1, t: 14, contacts: [] },
    ]);
    expect(cancel.effects.filter((e) => e.kind === 'release')).toHaveLength(1);
    expect(cancel.state.phase).toBe('idle');
  });

  it('is pure: the same inputs give the same effects (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: -50, max: 50 }), fc.integer({ min: -50, max: 50 })), {
          maxLength: 20,
        }),
        (moves) => {
          const inputs: GestureInput[] = [
            ...twoDown,
            ...moves.map(([dx, dy], i): GestureInput => ({
              kind: 'move',
              t: 10 + i * 8,
              contacts: [c(1, 100 + dx, 100 + dy), c(2, 200 - dx, 100 + dy)],
            })),
          ];
          expect(run(inputs)).toEqual(run(inputs));
        },
      ),
    );
  });
});
