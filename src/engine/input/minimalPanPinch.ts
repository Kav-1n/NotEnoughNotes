/**
 * The minimal recogniser B1b ships until B12 (B1b item 9): two-finger pan and pinch. A gesture starts when a contact
 * moves more than `panSlopPt` or the finger distance changes more than `pinchSlopPt`; no rotation; on lift a fling
 * faster than `momentumMinVelocityPtPerMs` over the last `momentumWindowMs` hands the camera a momentum velocity,
 * otherwise it is released (the camera springs back over `springBackMs`). One finger is ignored; three or more end the
 * gesture (iPadOS owns three-finger gestures).
 *
 * Zoom is gated (B1b-fix ruling 5.2): it unlocks only once the finger distance is more than `pinchSlopPt` away from
 * its start distance, and it zooms from the distance at that moment (no jump). DOM pointer events move one finger at
 * a time, so between two events of a pure pan one finger lags the other and the distance looks skewed for one step;
 * the unlock therefore needs `PINCH_UNLOCK_STEPS` consecutive moves past the slop. A pure two-finger pan never zooms
 * (so it never changes zoom or fit-width).
 */
import type {
  GestureConfig,
  GestureContact,
  GestureEffect,
  GestureInput,
  GestureRecognizer,
  GestureStep,
} from './gesture';

interface Sample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  /** Finger distance. */
  readonly d: number;
  /** The two tracked contacts. */
  readonly pair: readonly GestureContact[];
}

export interface PanPinchState {
  readonly phase: 'idle' | 'pending' | 'active' | 'ended';
  /** Start positions of the two tracked contacts (pending). */
  readonly start: readonly GestureContact[];
  readonly lastCx: number;
  readonly lastCy: number;
  readonly lastDist: number;
  /** The pinch slop has unlocked: distance changes zoom from here on. */
  readonly zooming: boolean;
  /** Consecutive moves past the pinch slop while zoom is still locked. */
  readonly pinchSteps: number;
  readonly samples: readonly Sample[];
}

/** Consecutive moves past `pinchSlopPt` that unlock zoom (one skewed step between per-finger events never does). */
export const PINCH_UNLOCK_STEPS = 2;

const IDLE: PanPinchState = Object.freeze({
  phase: 'idle',
  start: [],
  lastCx: 0,
  lastCy: 0,
  lastDist: 0,
  zooming: false,
  pinchSteps: 0,
  samples: [],
});

function centroid(c: readonly GestureContact[]): { x: number; y: number } {
  const a = c[0];
  const b = c[1];
  if (a === undefined || b === undefined) return { x: a?.x ?? 0, y: a?.y ?? 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(c: readonly GestureContact[]): number {
  const a = c[0];
  const b = c[1];
  if (a === undefined || b === undefined) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The two tracked contacts in their start order. */
function tracked(
  start: readonly GestureContact[],
  contacts: readonly GestureContact[],
): GestureContact[] {
  const out: GestureContact[] = [];
  for (const s of start) {
    const c = contacts.find((k) => k.id === s.id);
    if (c !== undefined) out.push(c);
  }
  return out;
}

/** One finger has barely left where it started, next to how far the other went. */
function planted(start: readonly GestureContact[], contacts: readonly GestureContact[]): boolean {
  const [a = 0, b = 0] = tracked(start, contacts).map((k, i) => {
    const from = start[i] ?? k;
    return Math.hypot(k.x - from.x, k.y - from.y);
  });
  return Math.min(a, b) * 4 < Math.max(a, b);
}

function release(state: PanPinchState, t: number, config: GestureConfig): GestureEffect[] {
  if (state.phase !== 'active') return [];
  const window = config.momentumWindowMs;
  const recent = state.samples.filter((s) => t - s.t <= window);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (first !== undefined && last !== undefined && last.t > first.t) {
    const dt = last.t - first.t;
    const vx = (last.x - first.x) / dt;
    const vy = (last.y - first.y) / dt;
    // A pinch with one finger planted drags the centroid at half the other's speed: that is no pan to fling.
    const pinching = Math.abs(last.d - first.d) > Math.hypot(last.x - first.x, last.y - first.y);
    // Nor is one moving across the planted finger, where the distance barely changes.
    const flung = Math.hypot(vx, vy) > config.momentumMinVelocityPtPerMs;
    // Both since the start and over these samples: after a pinch a flick's travel can cancel one finger's, and one
    // event a finger can leave a single step of each in the window.
    const still = planted(state.start, last.pair) && planted(first.pair, last.pair);
    if (flung && !still && !(state.zooming && pinching)) {
      return [{ kind: 'momentum', vx, vy }];
    }
  }
  return [{ kind: 'release' }];
}

function step(
  state: PanPinchState,
  input: GestureInput,
  config: GestureConfig,
): GestureStep<PanPinchState> {
  switch (input.kind) {
    case 'penDown': {
      if (state.phase === 'active')
        return { state: { ...IDLE, phase: 'ended' }, effects: [{ kind: 'release' }] };
      return { state: state.phase === 'idle' ? state : { ...IDLE, phase: 'ended' }, effects: [] };
    }
    case 'down': {
      const n = input.contacts.length;
      if (state.phase === 'ended') return { state, effects: [] };
      if (n === 2 && state.phase === 'idle') {
        const c = centroid(input.contacts);
        return {
          state: {
            phase: 'pending',
            start: input.contacts.slice(0, 2),
            lastCx: c.x,
            lastCy: c.y,
            lastDist: distance(input.contacts),
            zooming: false,
            pinchSteps: 0,
            samples: [],
          },
          effects: [],
        };
      }
      if (n > 2) {
        // Three or more fingers belong to iPadOS: end whatever was running and wait for all fingers up.
        return { state: { ...IDLE, phase: 'ended' }, effects: release(state, input.t, config) };
      }
      return { state, effects: [] };
    }
    case 'move': {
      if (state.phase !== 'pending' && state.phase !== 'active') return { state, effects: [] };
      const pair = tracked(state.start, input.contacts);
      if (pair.length < 2) return { state, effects: [] };
      const c = centroid(pair);
      const d = distance(pair);
      const pinched = Math.abs(d - distance(state.start)) > config.pinchSlopPt;
      if (state.phase === 'pending') {
        const moved = pair.some((p, i) => {
          const s = state.start[i];
          return s !== undefined && Math.hypot(p.x - s.x, p.y - s.y) > config.panSlopPt;
        });
        if (!moved && !pinched) return { state, effects: [] };
        // Start from here: no jump by the slop distance.
        return {
          state: {
            ...state,
            phase: 'active',
            lastCx: c.x,
            lastCy: c.y,
            lastDist: d,
            zooming: false,
            pinchSteps: pinched ? 1 : 0,
            samples: [{ t: input.t, x: c.x, y: c.y, d, pair }],
          },
          effects: [{ kind: 'claimCamera', ids: state.start.map((s) => s.id) }],
        };
      }
      const effects: GestureEffect[] = [];
      // Zoom follows the distance only once unlocked; the step that unlocks zooms from `d` on (no jump).
      const pinchSteps = state.zooming ? state.pinchSteps : pinched ? state.pinchSteps + 1 : 0;
      const zooming = state.zooming || pinchSteps >= PINCH_UNLOCK_STEPS;
      if (state.zooming && state.lastDist > 0 && d > 0 && d !== state.lastDist) {
        effects.push({
          kind: 'zoom',
          factor: d / state.lastDist,
          cx: state.lastCx,
          cy: state.lastCy,
        });
      }
      const dx = c.x - state.lastCx;
      const dy = c.y - state.lastCy;
      if (dx !== 0 || dy !== 0) effects.push({ kind: 'pan', dx, dy });
      const samples = [...state.samples, { t: input.t, x: c.x, y: c.y, d, pair }].filter(
        (s) => input.t - s.t <= config.momentumWindowMs,
      );
      return {
        state: { ...state, lastCx: c.x, lastCy: c.y, lastDist: d, zooming, pinchSteps, samples },
        effects,
      };
    }
    case 'up':
    case 'cancel': {
      const effects =
        input.kind === 'up'
          ? release(state, input.t, config)
          : state.phase === 'active'
            ? [{ kind: 'release' } as const]
            : [];
      if (input.contacts.length === 0) return { state: IDLE, effects };
      if (state.phase === 'idle') return { state, effects: [] };
      const stillTracked = tracked(state.start, input.contacts).length === 2;
      if (stillTracked && state.phase !== 'ended') return { state, effects: [] };
      return { state: { ...IDLE, phase: 'ended' }, effects };
    }
  }
}

export const minimalPanPinch: GestureRecognizer<PanPinchState> = {
  initial: () => IDLE,
  step,
};
