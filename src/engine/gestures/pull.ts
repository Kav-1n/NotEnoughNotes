/**
 * Pull past the last page to add a page (NEN-PULL-ADD): the pure rule. The recogniser feeds it the finger pan steps
 * of one scroll; only the lift of a finger that is still past `PULL_ADD_DISTANCE_PT` adds a page, so a glide never
 * does.
 */

/** Finger travel (screen pt) beyond where normal scrolling stops at which a lift adds a page. */
export const PULL_ADD_DISTANCE_PT = 120;
/** Travel past the end below which no sign shows, so an ordinary scroll that bumps the end stays quiet. */
export const PULL_SIGN_MIN_PT = 16;
/**
 * A lift after more than `PULL_FLICK_TRAVEL_PT` of scrolling on within the last `PULL_FLICK_WINDOW_MS` is a flick,
 * not a deliberate pull. A fixed window, so two fingers' events a millisecond apart never read as a fast move.
 */
export const PULL_FLICK_WINDOW_MS = 100;
export const PULL_FLICK_TRAVEL_PT = 100;

export interface PullSample {
  readonly t: number;
  readonly travel: number;
}

export interface Pull {
  /** Screen pt the camera could still scroll down when the fingers took it. */
  readonly room: number;
  /** Net finger travel since then, positive towards the end of the note. */
  readonly travel: number;
  /** The travel after recent steps, oldest first; the first entry is at or before the flick window. */
  readonly samples: readonly PullSample[];
}

export function startingPull(room: number, t: number): Pull {
  return { room, travel: 0, samples: [{ t, travel: 0 }] };
}

/** `dy` is the finger movement of one pan step (negative: finger moved up, the note scrolls on). */
export function movePull(pull: Pull, dy: number, t: number): Pull {
  const travel = pull.travel - dy;
  const samples = [...pull.samples, { t, travel }];
  while ((samples[1]?.t ?? Infinity) <= t - PULL_FLICK_WINDOW_MS) samples.shift();
  return { room: pull.room, travel, samples };
}

/** 0 to 1 while the sign shows (1: letting go adds a page), `null` while it is hidden. */
export function pullProgress(pull: Pull): number | null {
  const past = pull.travel - pull.room;
  if (past < PULL_SIGN_MIN_PT) return null;
  return Math.min(1, Math.floor((past / PULL_ADD_DISTANCE_PT) * 20) / 20);
}

/** Whether a lift at `t` adds a page. */
export function pullAdds(pull: Pull, t: number): boolean {
  if (pull.travel - pull.room < PULL_ADD_DISTANCE_PT) return false;
  let before = pull.samples[0]?.travel ?? 0;
  for (const s of pull.samples) if (s.t <= t - PULL_FLICK_WINDOW_MS) before = s.travel;
  return pull.travel - before <= PULL_FLICK_TRAVEL_PT;
}
