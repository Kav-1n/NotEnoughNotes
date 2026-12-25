/**
 * Pull past the last page to add a page (NEN-PULL-ADD): the pure rule. The recogniser feeds it the finger pan steps
 * of one scroll. The pull becomes **ready** once the finger has been past `PULL_ADD_DISTANCE_PT` and nearly still
 * for `PULL_DWELL_MS`; only the lift of a ready pull adds a page, so a swipe or a glide never does.
 */

/** Finger travel (screen pt) beyond where normal scrolling stops that a ready pull needs. */
export const PULL_ADD_DISTANCE_PT = 120;
/** Travel past the end below which no sign shows, so an ordinary scroll that bumps the end stays quiet. */
export const PULL_SIGN_MIN_PT = 16;
/** How long the finger must stay past the line, moving at most `PULL_STILL_PT`, before the pull is ready. */
export const PULL_DWELL_MS = 200;
export const PULL_STILL_PT = 40;
/** A ready pull stays ready until it is this far back under the line (finger jitter). */
export const PULL_HYSTERESIS_PT = 8;
/** Net vertical travel must be at least this many times the net sideways travel. */
export const PULL_VERTICAL_RATIO = 1.5;
/** Two fingers drift: a zoom that stays within this factor of 1 since the gesture began keeps the pull. */
export const PULL_ZOOM_TOLERANCE = 0.05;

export interface PullSample {
  readonly t: number;
  readonly travel: number;
}

export interface Pull {
  /** Screen pt of travel that only scrolls; the pull counts beyond it. */
  readonly room: number;
  /** Net finger travel since the fingers took the camera, positive towards the end of the note. */
  readonly travel: number;
  /** Net sideways finger travel. */
  readonly side: number;
  /** The product of the zoom factors applied since the gesture began. */
  readonly zoom: number;
  /** The camera clamps at the end (no rubber band), so pulling back moves the view at once. */
  readonly clamped: boolean;
  /** The farthest `travel` so far. */
  readonly farthest: number;
  /** Since when the pull has been past the line without a break; `null` when it is not. */
  readonly pastSince: number | null;
  readonly ready: boolean;
  /** The travel after recent steps, oldest first; the first entry is at or before the dwell window. */
  readonly samples: readonly PullSample[];
}

export function startingPull(room: number, t: number, clamped = false): Pull {
  return {
    room,
    travel: 0,
    side: 0,
    zoom: 1,
    clamped,
    farthest: 0,
    pastSince: null,
    ready: false,
    samples: [{ t, travel: 0 }],
  };
}

/** Travel beyond the room; a mostly sideways pan is never past the end. */
function past(pull: Pull): number {
  return pull.travel >= PULL_VERTICAL_RATIO * Math.abs(pull.side)
    ? pull.travel - pull.room
    : Number.NEGATIVE_INFINITY;
}

/** Whether the travel stayed within `PULL_STILL_PT` over the dwell window that ends at `end`. */
function still(samples: readonly PullSample[], end: number): boolean {
  const from = end - PULL_DWELL_MS;
  let at = samples[0]?.travel ?? 0;
  for (const s of samples) if (s.t <= from) at = s.travel;
  let low = at;
  let high = at;
  for (const s of samples) {
    if (s.t <= from) continue;
    low = Math.min(low, s.travel);
    high = Math.max(high, s.travel);
  }
  return high - low <= PULL_STILL_PT;
}

/** When the pull becomes ready if the finger does not move again; `Infinity` when it will not or already is. */
export function pullReadyAt(pull: Pull): number {
  if (pull.ready || pull.pastSince === null) return Number.POSITIVE_INFINITY;
  const earliest = Math.max(pull.pastSince + PULL_DWELL_MS, pull.samples.at(-1)?.t ?? 0);
  if (still(pull.samples, earliest)) return earliest;
  // The window becomes still as older samples leave it.
  for (const s of pull.samples) {
    const end = s.t + PULL_DWELL_MS;
    if (end > earliest && still(pull.samples, end)) return end;
  }
  return Number.POSITIVE_INFINITY;
}

/** The pull as it stands at `t`. */
export function settlePull(pull: Pull, t: number): Pull {
  return pullReadyAt(pull) <= t ? { ...pull, ready: true } : pull;
}

/** One pan step of the fingers (`dy` negative: finger moved up, the note scrolls on). */
export function movePull(before: Pull, dx: number, dy: number, t: number): Pull {
  const pull = settlePull(before, t);
  const travel = pull.travel - dy;
  const farthest = Math.max(pull.farthest, travel);
  // Clamped camera: pulling back from the farthest point leaves the end at once, so the count starts over there.
  const back = pull.clamped && farthest > pull.room && farthest - travel > PULL_HYSTERESIS_PT;
  const room = back ? farthest : pull.room;
  const samples = [...pull.samples, { t, travel }];
  while ((samples[1]?.t ?? Infinity) <= t - PULL_DWELL_MS) samples.shift();
  const next = { ...pull, room, travel, side: pull.side + dx, farthest, samples };
  const over = past(next);
  const ready = pull.ready && over >= PULL_ADD_DISTANCE_PT - PULL_HYSTERESIS_PT;
  return {
    ...next,
    ready,
    pastSince: over >= PULL_ADD_DISTANCE_PT ? (pull.pastSince ?? t) : null,
  };
}

/** One zoom step: `null` (the pull is gone for good) once the fingers have really pinched. */
export function zoomPull(pull: Pull, factor: number): Pull | null {
  const zoom = pull.zoom * factor;
  return Math.abs(zoom - 1) > PULL_ZOOM_TOLERANCE ? null : { ...pull, zoom };
}

/** 0 to 1 while the sign shows (1 exactly when a lift adds a page), `null` while it is hidden. */
export function pullProgress(pull: Pull): number | null {
  if (pull.ready) return 1;
  const over = past(pull);
  if (over < PULL_SIGN_MIN_PT) return null;
  return Math.min(0.95, Math.floor((over / PULL_ADD_DISTANCE_PT) * 20) / 20);
}
