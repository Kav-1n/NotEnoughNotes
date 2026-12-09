/**
 * Tip pulse (HF3; ADR-0006 §4 and §8 as amended by HF3): where the platform has no haptics (`capabilities.haptics`
 * false, the web app), a draw-and-hold snap shows a small lavender ring at the Pencil tip that grows and fades, so the
 * hand learns that the stroke was replaced. It lives in the screen-space `.overlay` element above the canvases
 * (`pointer-events: none`, `aria-hidden`), so it is never ink: it is not in tiles, exports, thumbnails or the undo
 * history, and it causes no tile render. One element per snap, removed when its animation ends.
 *
 * Under reduced motion (`prefers-reduced-motion` or the camera's reduced-motion state) the ring keeps a fixed size and
 * only fades in and out: on the web it is the only sign that a snap happened, and a change of opacity is not motion
 * (WCAG 2.3.3; Apple's Reduce Motion guidance replaces movement with dissolves).
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import type { Point } from '@/lib/pure/geometry';

export const TIP_PULSE = Object.freeze({
  /** Whole pulse, ms: long enough to see past the Pencil's barrel, short enough to be gone before the next word. */
  durationMs: 280,
  /** Ring diameter at the start, CSS px: just outside a 2 pt nib at zoom 1, so it starts at the tip. */
  startDiameterPx: 16,
  /** Ring diameter at the end, CSS px (about 10 mm on a 264 ppi iPad): it clears the Pencil's 9 mm barrel. */
  endDiameterPx: 52,
  /** Fixed ring diameter under reduced motion, CSS px. */
  reducedDiameterPx: 36,
  /** Ring width, CSS px (5 device px on a 2× iPad). */
  ringPx: 2.5,
  /** Opacity while the ring is at full strength. */
  peakOpacity: 0.95,
  /**
   * Full-motion curve, joined linearly: `at` is the fraction of the duration, `grow` the fraction of the way from the
   * start to the end diameter, `strength` the fraction of `peakOpacity`. The ring grows fast and then slows (ease-out)
   * and keeps its full strength while it grows out from under the nib, so it is seen around the Pencil; it fades over
   * the second half (at 140 ms it is about 44 px across at 0.76 opacity).
   */
  curve: Object.freeze([
    { at: 0, grow: 0, strength: 1 },
    { at: 0.25, grow: 0.5, strength: 1 },
    { at: 0.5, grow: 0.78, strength: 0.8 },
    { at: 0.75, grow: 0.93, strength: 0.42 },
    { at: 1, grow: 1, strength: 0 },
  ] as const),
  /** Reduced-motion curve (opacity only, fixed size): a quick fade in, a hold, and a fade out. */
  reducedCurve: Object.freeze([
    { at: 0, strength: 0 },
    { at: 0.2, strength: 1 },
    { at: 0.55, strength: 1 },
    { at: 1, strength: 0 },
  ] as const),
  /**
   * The ring is the accent (`--border-accent`: lavender-500 `#9373D1` in the light theme, lavender-300 `#BCA5F2` in
   * the dark theme). A 1 px ink-coloured hairline on both sides keeps the light lavender visible on white and cream
   * paper; on dark paper the lavender itself carries the contrast.
   */
  color: 'var(--border-accent, #9373d1)',
  hairline: 'rgba(25, 24, 32, 0.32)',
  /** Class of the pulse element (tests and e2e look for it). */
  className: 'nen-tip-pulse',
});

export interface TipPulseDeps {
  /** The screen-space overlay element; pulses are positioned in its CSS px (viewport coordinates). */
  readonly host: HTMLElement;
  /** Removes the pulse where the Web Animations API is missing (jsdom). */
  readonly clock: Clock;
  readonly reducedMotion: () => boolean;
}

export interface TipPulse {
  /** Shows one pulse centred on `at` (viewport CSS px). */
  show(at: Point): void;
  /** Pulses currently on screen. */
  readonly count: number;
  /** Removes every pulse; `show` does nothing afterwards. */
  destroy(): void;
}

interface LivePulse {
  readonly el: HTMLElement;
  cancel: TimerCancel | null;
  animation: Animation | null;
}

const px = (n: number): string => `${String(Math.round(n * 100) / 100)}px`;

export function createTipPulse(deps: TipPulseDeps): TipPulse {
  const live = new Set<LivePulse>();
  let destroyed = false;

  function remove(pulse: LivePulse): void {
    if (!live.delete(pulse)) return;
    pulse.cancel?.();
    pulse.cancel = null;
    pulse.el.remove();
  }

  function show(at: Point): void {
    if (destroyed || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return;
    const reduced = deps.reducedMotion();
    const t = TIP_PULSE;
    const el = deps.host.ownerDocument.createElement('div');
    el.className = t.className;
    el.setAttribute('aria-hidden', 'true');
    el.dataset.motion = reduced ? 'reduced' : 'full';
    const size = reduced ? t.reducedDiameterPx : t.startDiameterPx;
    Object.assign(el.style, {
      position: 'absolute',
      left: px(at.x),
      top: px(at.y),
      width: px(size),
      height: px(size),
      boxSizing: 'border-box',
      transform: 'translate(-50%, -50%)',
      borderRadius: '50%',
      border: `${px(t.ringPx)} solid ${t.color}`,
      boxShadow: `0 0 0 1px ${t.hairline}, inset 0 0 0 1px ${t.hairline}`,
      pointerEvents: 'none',
      // The resting style is invisible: if removal is late (a hidden tab), nothing shows after the animation.
      opacity: '0',
    });
    const pulse: LivePulse = { el, cancel: null, animation: null };
    live.add(pulse);
    deps.host.append(el);

    if (typeof el.animate !== 'function') {
      // No Web Animations API: a static ring for the same time.
      el.style.opacity = String(t.peakOpacity);
      pulse.cancel = scheduleClockTimer(deps.clock, t.durationMs, () => {
        remove(pulse);
      });
      return;
    }
    const keyframes: Keyframe[] = reduced
      ? t.reducedCurve.map((k) => ({ offset: k.at, opacity: t.peakOpacity * k.strength }))
      : t.curve.map((k) => {
          const diameter = px(t.startDiameterPx + k.grow * (t.endDiameterPx - t.startDiameterPx));
          return {
            offset: k.at,
            width: diameter,
            height: diameter,
            opacity: t.peakOpacity * k.strength,
          };
        });
    // The curves carry the easing, so the timing itself is linear.
    const animation = el.animate(keyframes, {
      duration: t.durationMs,
      easing: 'linear',
      fill: 'none',
    });
    pulse.animation = animation;
    const done = (): void => {
      remove(pulse);
    };
    animation.finished.then(done, done);
  }

  return {
    show,
    get count() {
      return live.size;
    },
    destroy() {
      destroyed = true;
      for (const pulse of [...live]) {
        pulse.animation?.cancel();
        remove(pulse);
      }
    },
  };
}
