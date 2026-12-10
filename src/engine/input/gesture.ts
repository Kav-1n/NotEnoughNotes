/**
 * Recogniser and palm-shield seams (ADR-0006 §2–§3; B1b item 9). The router feeds touch contacts to a pure
 * `GestureRecognizer` and applies its effects; B1b ships `minimalPanPinch`, B12 replaces it (and adds the palm shield)
 * through `installGestures`. These types stay when B12 lands.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { Point } from '@/lib/pure/geometry';
import type { InputConfigName } from './config';

/** Resolved input thresholds (device overrides already clamped). */
export type GestureConfig = Readonly<Record<InputConfigName, number>>;

/** One active touch, in client CSS px (1 CSS px = 1 screen pt on iPad). */
export interface GestureContact {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

export type GestureInput =
  /** A touch went down; `contacts` lists every active touch including it. */
  | {
      readonly kind: 'down';
      readonly id: number;
      readonly t: number;
      readonly contacts: readonly GestureContact[];
    }
  | { readonly kind: 'move'; readonly t: number; readonly contacts: readonly GestureContact[] }
  /** A touch lifted; `contacts` lists the touches still down. */
  | {
      readonly kind: 'up';
      readonly id: number;
      readonly t: number;
      readonly contacts: readonly GestureContact[];
    }
  | {
      readonly kind: 'cancel';
      readonly id: number;
      readonly t: number;
      readonly contacts: readonly GestureContact[];
    }
  /** The pen went down: touch gestures end (ADR-0006 §1). */
  | { readonly kind: 'penDown'; readonly t: number };

export type GestureEffect =
  /** Hand the contact to the active tool (draw mode, B12). */
  | { readonly kind: 'claimTool'; readonly id: number }
  /** The contacts drive the camera from now on. */
  | { readonly kind: 'claimCamera'; readonly ids: readonly number[] }
  /** Moves the content with the fingers by client px. */
  | { readonly kind: 'pan'; readonly dx: number; readonly dy: number }
  /** Zooms by `factor` around the client point (`cx`, `cy`). */
  | { readonly kind: 'zoom'; readonly factor: number; readonly cx: number; readonly cy: number }
  /** The camera is released with a fling velocity (client px per ms, content direction). */
  | { readonly kind: 'momentum'; readonly vx: number; readonly vy: number }
  /** The camera is released without a fling (rubber band springs back). */
  | { readonly kind: 'release' }
  /** Runs an action with `source: 'gesture'` at a client point. */
  | { readonly kind: 'invoke'; readonly actionId: string; readonly point: Point }
  /** A 1-finger tap landed on a canvas control at the client point: the router presses it (HF7). */
  | { readonly kind: 'press'; readonly point: Point }
  // region B12 (timer and installer effects)
  /** Asks for one `tick` at `at` (router clock ms); a later `timer` replaces it and a non-finite `at` cancels it. */
  | { readonly kind: 'timer'; readonly at: number }
  /** Runs installer work (actions, announcements, camera snaps) in effect order; never touches router state. */
  | { readonly kind: 'call'; readonly run: () => void };
// endregion B12

export interface GestureStep<S> {
  readonly state: S;
  readonly effects: readonly GestureEffect[];
}

/** A pure recogniser: `(state, input, config) → (state, effects)`. */
export interface GestureRecognizer<S = unknown> {
  initial(): S;
  step(state: S, input: GestureInput, config: GestureConfig): GestureStep<S>;
  // region B12 (timer tick)
  /** Runs once at the time of the last `timer` effect, with the touches still down. */
  tick?(
    state: S,
    t: number,
    contacts: readonly GestureContact[],
    config: GestureConfig,
  ): GestureStep<S>;
  // endregion B12
}

/** One contact event as the palm shield sees it, before routing. */
export interface PalmContactEvent {
  readonly kind: 'down' | 'move' | 'up' | 'cancel' | 'hover';
  readonly pointerId: number;
  readonly pointerType: 'pen' | 'touch' | 'mouse';
  readonly client: Point;
  readonly t: number;
  /** Contact size in CSS px (`PointerEvent.width`/`height`). */
  readonly width: number;
  readonly height: number;
  readonly pressure: number;
}

/** `hold` keeps a touch pending (≤ `grazingMs`) until the shield calls `release` or `reject`. */
export type PalmVerdict = 'pass' | 'hold' | 'reject';

/** What the router gives the shield. */
export interface PalmHooks {
  /** Lets a held touch through, replaying its buffered events in timestamp order. */
  release(pointerId: number): void;
  /** Drops a held touch. */
  reject(pointerId: number): void;
  /** Turns a live touch into a palm: its claim is cancelled with reason `palm`. */
  reclassifyAsPalm(pointerId: number): void;
  /** Undoes camera pan and zoom driven by touches that began at or after `sinceT` (ADR-0006 §2 rule 4). */
  rollbackCamera(sinceT: number): void;
  // region B12 (merged release)
  /** Lets several held touches through at once, replaying their buffered events merged in one timestamp order. */
  releaseAll?(pointerIds: readonly number[]): void;
  /**
   * The system cancelled a held touch (B12-fix ruling 2): its buffered events are dropped and never replayed, its token
   * is released and the contact forgotten. Not a palm. The shield falls back to `reject` when this is missing.
   */
  discard?(pointerId: number): void;
  /** `true` while `pointerId` is routed to a tool or pointer interceptor claim (HF4d). */
  isClaimed?(pointerId: number): boolean;
  // endregion B12
}

/** The palm shield hook (J4). `installGestures` (B12) creates it; without one every touch passes. */
export interface PalmShield {
  see(event: PalmContactEvent): PalmVerdict;
  connect(hooks: PalmHooks): Unsubscribe;
  // region B12 (lifecycle reset and Safari-tab edge guard)
  /** Every contact ended without its events (window blur, hidden page, destroy): forget them. */
  reset?(): void;
  /** A touch starting at client `x` lands in the Safari-tab edge band: its `touchstart` is prevented (rule 7). */
  edgeGuarded?(clientX: number): boolean;
  /** Touch `pointerId` survived only under relaxed (outside-pen-window) limits: scroll/pan/pinch only (HF4d). */
  isRelaxed?(pointerId: number): boolean;
  /** A relaxed touch would have been claimed by an interceptor/tool: treat it as a `'size'` palm (HF4d). */
  rejectRelaxed?(pointerId: number): void;
  // endregion B12
}
