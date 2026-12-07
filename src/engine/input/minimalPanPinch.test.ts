import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { resolveInputConfig } from './config';
import type { GestureContact, GestureEffect, GestureInput } from './gesture';
import { minimalPanPinch, type PanPinchState } from './minimalPanPinch';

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
    ]);
    expect(r.effects[0]).toEqual({ kind: 'claimCamera', ids: [1, 2] });
    expect(r.effects[1]).toEqual({ kind: 'zoom', factor: 2, cx: 150, cy: 100 });
    // Rotating the pair around its centroid at equal distance yields no zoom and no pan.
    const rot = run([
      ...twoDown,
      { kind: 'move', t: 10, contacts: [c(1, 100, 110), c(2, 200, 110)] },
      { kind: 'move', t: 20, contacts: [c(1, 150, 60), c(2, 150, 160)] },
    ]);
    expect(rot.effects.filter((e) => e.kind === 'zoom' || e.kind === 'pan')).toEqual([]);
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
