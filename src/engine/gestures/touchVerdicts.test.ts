import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OverlayApi } from '../types';
import { registerTouchVerdicts, touchVerdict, type TouchVerdict } from './touchVerdicts';

/** A stand-in for one engine's overlay: the registry only uses it as a key. */
function overlay(): OverlayApi {
  return { element: {} as HTMLElement, request: () => undefined };
}

describe('[GEST-1][TXT-1] touch verdicts for layers that read raw pointer events (T14h)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers null on an overlay without sources', () => {
    expect(touchVerdict(overlay(), 1)).toBeNull();
  });

  it('asks the source at every call, and its unsubscribe ends the answers', () => {
    const o = overlay();
    const verdicts = new Map<number, TouchVerdict>([[1, 'finger']]);
    const off = registerTouchVerdicts(o, (id) => verdicts.get(id) ?? null);
    expect(touchVerdict(o, 1)).toBe('finger');
    expect(touchVerdict(o, 2)).toBeNull();
    verdicts.set(1, 'palm');
    expect(touchVerdict(o, 1)).toBe('palm');
    off();
    expect(touchVerdict(o, 1)).toBeNull();
  });

  it('answers the strongest verdict of several sources: palm, then relaxed, then finger', () => {
    const o = overlay();
    const a = new Map<number, TouchVerdict>([
      [1, 'finger'],
      [2, 'relaxed'],
      [3, 'palm'],
    ]);
    const b = new Map<number, TouchVerdict>([
      [1, 'relaxed'],
      [2, 'finger'],
      [4, 'finger'],
    ]);
    const offA = registerTouchVerdicts(o, (id) => a.get(id) ?? null);
    const offB = registerTouchVerdicts(o, (id) => b.get(id) ?? null);
    expect(touchVerdict(o, 1)).toBe('relaxed');
    expect(touchVerdict(o, 2)).toBe('relaxed');
    expect(touchVerdict(o, 3)).toBe('palm');
    expect(touchVerdict(o, 4)).toBe('finger');
    expect(touchVerdict(o, 5)).toBeNull();
    offA();
    offB();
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

  it('logs a throwing source, counts it as null and still asks the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const o = overlay();
    const boom = new Error('boom');
    const offA = registerTouchVerdicts(o, () => {
      throw boom;
    });
    expect(touchVerdict(o, 1)).toBeNull();
    expect(error).toHaveBeenCalledWith('[engine] touch verdict failed', boom);
    const offB = registerTouchVerdicts(o, () => 'finger');
    expect(touchVerdict(o, 1)).toBe('finger');
    offA();
    offB();
  });

  it('is safe to unsubscribe twice, and the same function registered twice counts as two sources', () => {
    const o = overlay();
    const palm = (): TouchVerdict => 'palm';
    const offA = registerTouchVerdicts(o, palm);
    const offB = registerTouchVerdicts(o, palm);
    offA();
    offA();
    expect(touchVerdict(o, 1)).toBe('palm');
    offB();
    expect(touchVerdict(o, 1)).toBeNull();
    offB();
    const offC = registerTouchVerdicts(o, palm);
    expect(touchVerdict(o, 1)).toBe('palm');
    offC();
  });
});
