import { describe, expect, it } from 'vitest';
import {
  movePull,
  pullAdds,
  pullProgress,
  startingPull,
  PULL_ADD_DISTANCE_PT,
  PULL_FLICK_TRAVEL_PT,
  PULL_FLICK_WINDOW_MS,
  PULL_SIGN_MIN_PT,
} from './pull';

/** A pull that went `pt` beyond where scrolling stops at t = 0 (a finger moving up is a negative `dy`). */
const past = (pt: number, room = 200) => movePull(startingPull(room, 0), -(room + pt), 0);
/** A lift long after the last move: the finger held still. */
const HELD = 1000;

describe('pull to add a page', () => {
  it('counts only the travel beyond where normal scrolling stops', () => {
    const scrolled = movePull(startingPull(300, 0), -250, 0);
    expect(pullProgress(scrolled)).toBeNull();
    expect(pullAdds(scrolled, HELD)).toBe(false);
  });

  it('shows the sign past the minimum and fills it up to the add distance', () => {
    expect(pullProgress(past(PULL_SIGN_MIN_PT - 1))).toBeNull();
    expect(pullProgress(past(PULL_SIGN_MIN_PT))).toBeGreaterThan(0);
    expect(pullProgress(past(PULL_ADD_DISTANCE_PT / 2))).toBe(0.5);
    expect(pullProgress(past(PULL_ADD_DISTANCE_PT - 1))).toBe(0.95);
    expect(pullProgress(past(PULL_ADD_DISTANCE_PT * 3))).toBe(1);
  });

  it('adds only at or past the add distance', () => {
    expect(pullAdds(past(PULL_ADD_DISTANCE_PT - 1), HELD)).toBe(false);
    expect(pullAdds(past(PULL_ADD_DISTANCE_PT), HELD)).toBe(true);
  });

  it('cancels when pulled back before the lift', () => {
    const back = movePull(past(PULL_ADD_DISTANCE_PT + 20), 40, 500);
    expect(pullAdds(back, HELD)).toBe(false);
  });

  it('refuses a flick: too much travel just before the lift', () => {
    const flick = past(PULL_FLICK_TRAVEL_PT + 1, 0);
    expect(PULL_FLICK_TRAVEL_PT + 1).toBeLessThan(PULL_ADD_DISTANCE_PT);
    const fast = movePull(startingPull(0, 0), -400, 16);
    expect(pullAdds(fast, 30)).toBe(false);
    // The same travel is fine once the finger has rested for the window.
    expect(pullAdds(fast, 16 + PULL_FLICK_WINDOW_MS)).toBe(true);
    expect(pullAdds(flick, HELD)).toBe(false);
  });

  it('reads two fingers’ events a millisecond apart as the slow move they are', () => {
    let pull = startingPull(0, 0);
    for (let i = 1; i <= 20; i += 1) {
      pull = movePull(pull, -5, i * 50);
      pull = movePull(pull, -5, i * 50 + 1);
    }
    expect(pullAdds(pull, 1010)).toBe(true);
  });
});
