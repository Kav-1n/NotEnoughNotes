// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '@/test/data/fakeClock';
import { TIP_PULSE, createTipPulse } from './tipPulse';

interface FakeAnimation {
  readonly keyframes: Keyframe[];
  readonly options: KeyframeAnimationOptions;
  readonly finish: () => void;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function installFakeAnimate(): FakeAnimation[] {
  const made: FakeAnimation[] = [];
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value(keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      let finish = (): void => undefined;
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const animation = { keyframes, options, finish, cancel: vi.fn(), finished };
      made.push(animation);
      return animation;
    },
  });
  return made;
}

function setup(reduced = false) {
  const host = document.createElement('div');
  document.body.append(host);
  const clock = createFakeClock();
  let reducedMotion = reduced;
  const pulse = createTipPulse({ host, clock, reducedMotion: () => reducedMotion });
  return {
    host,
    clock,
    pulse,
    rings: () => Array.from(host.querySelectorAll<HTMLElement>(`.${TIP_PULSE.className}`)),
    setReduced(v: boolean) {
      reducedMotion = v;
    },
  };
}

afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
  document.body.replaceChildren();
});

describe('HF3 tip pulse', () => {
  it('shows one lavender ring centred on the tip, inert and hidden from assistive tech', () => {
    const { pulse, rings } = setup();
    pulse.show({ x: 120.5, y: 64.25 });
    const [ring] = rings();
    expect(rings()).toHaveLength(1);
    if (ring === undefined) throw new Error('missing ring');
    expect(ring.style.left).toBe('120.5px');
    expect(ring.style.top).toBe('64.25px');
    expect(ring.style.transform).toBe('translate(-50%, -50%)');
    expect(ring.style.position).toBe('absolute');
    expect(ring.style.pointerEvents).toBe('none');
    expect(ring.getAttribute('aria-hidden')).toBe('true');
    expect(ring.style.border).toContain('var(--border-accent, #9373d1)');
    expect(ring.style.borderRadius).toBe('50%');
    expect(ring.textContent).toBe('');
    expect(pulse.count).toBe(1);
  });

  it('without the Web Animations API, removes the ring after durationMs by the clock', () => {
    const { pulse, clock, rings } = setup();
    pulse.show({ x: 10, y: 10 });
    clock.advance(TIP_PULSE.durationMs - 1);
    expect(rings()).toHaveLength(1);
    clock.advance(1);
    expect(rings()).toHaveLength(0);
    expect(pulse.count).toBe(0);
    expect(clock.pendingTimers()).toBe(0);
  });

  it('grows and fades with the Web Animations API and is removed when the animation finishes', async () => {
    const made = installFakeAnimate();
    const { pulse, rings } = setup();
    pulse.show({ x: 50, y: 60 });
    expect(made).toHaveLength(1);
    const [animation] = made;
    if (animation === undefined) throw new Error('missing animation');
    expect(animation.options.duration).toBe(TIP_PULSE.durationMs);
    expect(TIP_PULSE.durationMs).toBeGreaterThanOrEqual(250);
    expect(TIP_PULSE.durationMs).toBeLessThanOrEqual(300);
    const first = animation.keyframes[0];
    const last = animation.keyframes.at(-1);
    expect(first?.width).toBe(`${String(TIP_PULSE.startDiameterPx)}px`);
    expect(last?.width).toBe(`${String(TIP_PULSE.endDiameterPx)}px`);
    expect(last?.height).toBe(`${String(TIP_PULSE.endDiameterPx)}px`);
    expect(last?.opacity).toBe(0);
    // Half way it has grown out from under the nib and is still strong, so it is seen around the Pencil.
    const mid = animation.keyframes.find((frame) => frame.offset === 0.5);
    expect(Number.parseFloat(String(mid?.width))).toBeGreaterThanOrEqual(40);
    expect(Number(mid?.opacity)).toBeGreaterThanOrEqual(0.7);
    expect(animation.options.easing).toBe('linear');
    expect(rings()[0]?.dataset.motion).toBe('full');
    // The resting style is invisible, so a late removal never leaves a ring on screen.
    expect(rings()[0]?.style.opacity).toBe('0');
    animation.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(rings()).toHaveLength(0);
  });

  it('under reduced motion keeps a fixed size and only fades', () => {
    const made = installFakeAnimate();
    const { pulse, rings } = setup(true);
    pulse.show({ x: 50, y: 60 });
    const [animation] = made;
    if (animation === undefined) throw new Error('missing animation');
    for (const frame of animation.keyframes) {
      expect(Object.keys(frame).filter((k) => k !== 'offset')).toEqual(['opacity']);
    }
    expect(animation.keyframes.at(-1)?.opacity).toBe(0);
    expect(Math.max(...animation.keyframes.map((f) => Number(f.opacity)))).toBe(
      TIP_PULSE.peakOpacity,
    );
    const [ring] = rings();
    expect(ring?.dataset.motion).toBe('reduced');
    expect(ring?.style.width).toBe(`${String(TIP_PULSE.reducedDiameterPx)}px`);
  });

  it('one ring per show; destroy removes every ring and later shows do nothing', () => {
    const made = installFakeAnimate();
    const { pulse, rings } = setup();
    pulse.show({ x: 1, y: 1 });
    pulse.show({ x: 2, y: 2 });
    expect(rings()).toHaveLength(2);
    pulse.destroy();
    expect(rings()).toHaveLength(0);
    expect(made.every((a) => a.cancel.mock.calls.length === 1)).toBe(true);
    pulse.show({ x: 3, y: 3 });
    expect(rings()).toHaveLength(0);
  });

  it('ignores a tip that is not finite', () => {
    const { pulse, rings } = setup();
    pulse.show({ x: Number.NaN, y: 1 });
    pulse.show({ x: 1, y: Number.POSITIVE_INFINITY });
    expect(rings()).toHaveLength(0);
  });
});
