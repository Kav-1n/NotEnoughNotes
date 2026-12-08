import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OverlayApi } from '../types';
import { isTapOwned, registerTapOwner } from './tapOwners';

/** A stand-in for one engine's overlay: the registry only uses it as a key. */
function overlay(): OverlayApi {
  return { element: {} as HTMLElement, request: () => undefined };
}

describe('[GEST-1][TXT-1] tap owners (B5-fix ruling 3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('owns no tap on an overlay without owners', () => {
    expect(isTapOwned(overlay())).toBe(false);
  });

  it('asks the owner at every call, and its unsubscribe ends the ownership', () => {
    const o = overlay();
    let armed = false;
    const off = registerTapOwner(o, () => armed);
    expect(isTapOwned(o)).toBe(false);
    armed = true;
    expect(isTapOwned(o)).toBe(true);
    off();
    expect(isTapOwned(o)).toBe(false);
  });

  it('owns the tap when any one of several owners answers true', () => {
    const o = overlay();
    const never = vi.fn(() => false);
    let armed = true;
    const offA = registerTapOwner(o, never);
    const offB = registerTapOwner(o, () => armed);
    expect(isTapOwned(o)).toBe(true);
    armed = false;
    expect(isTapOwned(o)).toBe(false);
    expect(never).toHaveBeenCalled();
    offA();
    offB();
  });

  it('keeps owners per engine overlay', () => {
    const a = overlay();
    const b = overlay();
    const off = registerTapOwner(a, () => true);
    expect(isTapOwned(a)).toBe(true);
    expect(isTapOwned(b)).toBe(false);
    off();
    expect(isTapOwned(a)).toBe(false);
  });

  it('logs a throwing owner, counts it as false and still asks the others', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const o = overlay();
    const boom = new Error('boom');
    const offA = registerTapOwner(o, () => {
      throw boom;
    });
    expect(isTapOwned(o)).toBe(false);
    expect(error).toHaveBeenCalledWith('[engine] tap owner failed', boom);
    const offB = registerTapOwner(o, () => true);
    expect(isTapOwned(o)).toBe(true);
    offA();
    offB();
  });

  it('is safe to unsubscribe twice, and the same function registered twice counts as two owners', () => {
    const o = overlay();
    const owns = (): boolean => true;
    const offA = registerTapOwner(o, owns);
    const offB = registerTapOwner(o, owns);
    offA();
    offA();
    expect(isTapOwned(o)).toBe(true);
    offB();
    expect(isTapOwned(o)).toBe(false);
    offB();
    const offC = registerTapOwner(o, owns);
    expect(isTapOwned(o)).toBe(true);
    offC();
  });

  it('finishes the walk when an owner unsubscribes itself while it is asked', () => {
    const o = overlay();
    const offs: (() => void)[] = [];
    offs.push(
      registerTapOwner(o, () => {
        offs[0]?.();
        return false;
      }),
    );
    offs.push(registerTapOwner(o, () => true));
    expect(isTapOwned(o)).toBe(true);
    // The first owner is gone; the second still answers.
    expect(isTapOwned(o)).toBe(true);
    offs[1]?.();
    expect(isTapOwned(o)).toBe(false);
  });
});
