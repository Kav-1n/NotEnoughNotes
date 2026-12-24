import { describe, expect, it } from 'vitest';
import {
  movePull,
  pullProgress,
  pullReadyAt,
  settlePull,
  startingPull,
  zoomPull,
  PULL_ADD_DISTANCE_PT,
  PULL_DWELL_MS,
  PULL_HYSTERESIS_PT,
  PULL_SIGN_MIN_PT,
  PULL_STILL_PT,
  PULL_ZOOM_TOLERANCE,
  type Pull,
} from './pull';

const LINE = PULL_ADD_DISTANCE_PT;
/** The finger moved `pt` up (towards the end of the note) at `t`. */
const up = (pull: Pull, pt: number, t: number) => movePull(pull, 0, -pt, t);
/** A pull that went `pt` beyond where scrolling stops in one step at t = 0. */
const past = (pt: number, room = 200) => up(startingPull(room, 0), room + pt, 0);
const readyAt = (pull: Pull, t: number) => settlePull(pull, t).ready;

/** A finger moving `rise` pt at an even speed over `ms`, one step each 16 ms or so. */
function swipe(rise: number, ms: number, clamped = false): Pull {
  let pull = startingPull(0, 0, clamped);
  const steps = Math.round(ms / 16);
  for (let i = 1; i <= steps; i += 1) pull = up(pull, rise / steps, (ms * i) / steps);
  return pull;
}

describe('pull to add a page', () => {
  it('counts only the travel beyond where normal scrolling stops', () => {
    const scrolled = up(startingPull(300, 0), 250, 0);
    expect(pullProgress(scrolled)).toBeNull();
    expect(readyAt(scrolled, 5000)).toBe(false);
  });

  it('shows the sign past the minimum, and never "ready" before it is', () => {
    expect(pullProgress(past(PULL_SIGN_MIN_PT - 1))).toBeNull();
    expect(pullProgress(past(PULL_SIGN_MIN_PT))).toBeGreaterThan(0);
    expect(pullProgress(past(LINE / 2))).toBe(0.5);
    expect(pullProgress(past(LINE * 3))).toBe(0.95);
    expect(pullProgress(settlePull(past(LINE * 3), PULL_DWELL_MS))).toBe(1);
  });

  it('is ready only after the dwell, at or past the line', () => {
    expect(pullReadyAt(past(LINE))).toBe(PULL_DWELL_MS);
    expect(readyAt(past(LINE), PULL_DWELL_MS - 1)).toBe(false);
    expect(readyAt(past(LINE), PULL_DWELL_MS)).toBe(true);
    expect(pullReadyAt(past(LINE - 1))).toBe(Number.POSITIVE_INFINITY);
  });

  it.each([
    ['150 pt in 160 ms', 150, 160, 0],
    ['250 pt in 260 ms', 250, 260, 0],
    ['220 pt in 230 ms', 220, 230, 0],
    ['300 pt at 2 pt/ms, still for 70 ms', 300, 150, 70],
    ['300 pt in 100 ms', 300, 100, 0],
    // Past the line for far longer than the dwell, but never slow.
    ['600 pt in 450 ms', 600, 450, 0],
  ])('a swipe of %s is not ready at its lift', (_name, rise, ms, rest) => {
    expect(readyAt(swipe(rise, ms), ms + rest)).toBe(false);
  });

  it('a quick pull held 250 ms and a slow pull are ready', () => {
    expect(readyAt(swipe(300, 150), 400)).toBe(true);
    // 0.18 pt/ms: under `PULL_STILL_PT` in every dwell window.
    const slow = swipe(216, 1200);
    expect((216 / 1200) * PULL_DWELL_MS).toBeLessThan(PULL_STILL_PT);
    expect(readyAt(slow, 1200)).toBe(true);
  });

  it('stays ready through jitter, and drops under the line', () => {
    const ready = settlePull(past(LINE), PULL_DWELL_MS);
    expect(up(ready, -PULL_HYSTERESIS_PT, 300).ready).toBe(true);
    const back = up(ready, -PULL_HYSTERESIS_PT - 1, 300);
    expect(back.ready).toBe(false);
    expect(pullProgress(back)).toBeLessThan(1);
    // Going forward again waits out the dwell again.
    expect(readyAt(up(back, 20, 310), 320)).toBe(false);
  });

  it('a mostly sideways pan never shows or adds', () => {
    const pan = movePull(startingPull(0, 0), 300, -150, 0);
    expect(pullProgress(pan)).toBeNull();
    expect(readyAt(pan, 5000)).toBe(false);
    expect(readyAt(movePull(startingPull(0, 0), 60, -150, 0), 5000)).toBe(true);
  });

  it('with a clamped camera, pulling back from the farthest point cancels', () => {
    const far = settlePull(up(startingPull(0, 0, true), 400, 0), PULL_DWELL_MS);
    expect(far.ready).toBe(true);
    const back = up(far, -220, 300);
    expect(back.ready).toBe(false);
    expect(pullProgress(back)).toBeNull();
    expect(readyAt(back, 5000)).toBe(false);
    // The count resumes from where the view is at the end again.
    expect(readyAt(up(back, 220 + LINE, 400), 700)).toBe(true);
  });

  it('keeps the pull through a small zoom and drops it for good past the tolerance', () => {
    const start = startingPull(0, 0);
    const near = zoomPull(start, 1 + PULL_ZOOM_TOLERANCE * 0.9);
    expect(near).not.toBeNull();
    expect(zoomPull(start, 1 - PULL_ZOOM_TOLERANCE * 0.9)).not.toBeNull();
    // Small steps add up.
    expect(near && zoomPull(near, 1.02)).toBeNull();
    expect(zoomPull(start, 1 - PULL_ZOOM_TOLERANCE * 1.1)).toBeNull();
  });
});
