import { describe, expect, it } from 'vitest';
import type { OverlayApi } from '../types';
import { registerTouchVerdicts, touchVerdict, type TouchVerdict } from './touchVerdicts';

/** A stand-in for one engine's overlay: the registry only uses it as a key. */
function overlay(): OverlayApi {
  return { element: {} as HTMLElement, request: () => undefined };
}

describe('[GEST-1][TXT-1] touch verdicts for layers that read raw pointer events (T14h)', () => {
  it('answers null on an overlay without a source', () => {
    expect(touchVerdict(overlay(), 1)).toBeNull();
  });

  it('asks the source at every call, and its unsubscribe ends the answers', () => {
    const o = overlay();
    const verdicts = new Map<number, TouchVerdict>([[1, 'finger']]);
    const off = registerTouchVerdicts(o, (id) => verdicts.get(id) ?? null);
    expect(touchVerdict(o, 1)).toBe('finger');
    expect(touchVerdict(o, 2)).toBeNull();
    verdicts.set(1, 'relaxed');
    expect(touchVerdict(o, 1)).toBe('relaxed');
    verdicts.set(1, 'palm');
    expect(touchVerdict(o, 1)).toBe('palm');
    off();
    expect(touchVerdict(o, 1)).toBeNull();
  });

  it('keeps sources per engine overlay', () => {
    const a = overlay();
    const b = overlay();
    const off = registerTouchVerdicts(a, () => 'palm');
    expect(touchVerdict(a, 1)).toBe('palm');
    expect(touchVerdict(b, 1)).toBeNull();
    off();
    expect(touchVerdict(a, 1)).toBeNull();
  });

  it('lets a later source replace the earlier one, whose unsubscribe then leaves it alone; unsubscribing twice is safe', () => {
    const o = overlay();
    const offFirst = registerTouchVerdicts(o, () => 'finger');
    const offSecond = registerTouchVerdicts(o, () => 'palm');
    expect(touchVerdict(o, 1)).toBe('palm');
    offFirst();
    expect(touchVerdict(o, 1)).toBe('palm');
    offSecond();
    expect(touchVerdict(o, 1)).toBeNull();
    offSecond();
    const offThird = registerTouchVerdicts(o, () => 'relaxed');
    offSecond();
    expect(touchVerdict(o, 1)).toBe('relaxed');
    offThird();
    expect(touchVerdict(o, 1)).toBeNull();
  });
});
