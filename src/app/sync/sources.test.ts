import { describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { createOnlineSource, createVisibilitySource } from './sources';

describe('createVisibilitySource', () => {
  it('starts from the browser value and follows the bridge, notifying once per change', () => {
    const bridge = createFakeBridge();
    const source = createVisibilitySource(bridge, true);
    const listener = vi.fn();
    source.subscribe(listener);
    expect(source.visible()).toBe(true);

    bridge.emitVisibility('hidden');
    expect(source.visible()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    bridge.emitVisibility('visible');
    expect(source.visible()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
    source.dispose();
  });

  it('ignores a repeated state (pagehide after visibilitychange) and an initial hidden page', () => {
    const listeners: ((state: 'visible' | 'hidden') => void)[] = [];
    const source = createVisibilitySource(
      {
        onVisibility: (cb) => {
          listeners.push(cb);
          return () => undefined;
        },
      },
      false,
    );
    const listener = vi.fn();
    source.subscribe(listener);
    expect(source.visible()).toBe(false);
    for (const emit of listeners) emit('hidden');
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops listening after unsubscribe and dispose', () => {
    const bridge = createFakeBridge();
    const source = createVisibilitySource(bridge, true);
    const kept = vi.fn();
    const dropped = vi.fn();
    source.subscribe(kept);
    const unsubscribe = source.subscribe(dropped);
    unsubscribe();
    bridge.emitVisibility('hidden');
    expect(kept).toHaveBeenCalledTimes(1);
    expect(dropped).not.toHaveBeenCalled();

    source.dispose();
    bridge.emitVisibility('visible');
    expect(kept).toHaveBeenCalledTimes(1);
    expect(source.visible()).toBe(false);
  });
});

describe('createOnlineSource', () => {
  it('follows bridge.onOnline and dedupes repeated values', () => {
    const bridge = createFakeBridge();
    const source = createOnlineSource(bridge, true);
    const listener = vi.fn();
    source.subscribe(listener);

    bridge.emitOnline(true);
    expect(listener).not.toHaveBeenCalled();
    bridge.emitOnline(false);
    expect(source.online()).toBe(false);
    bridge.emitOnline(false);
    expect(listener).toHaveBeenCalledTimes(1);
    bridge.emitOnline(true);
    expect(source.online()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);

    source.dispose();
    bridge.emitOnline(false);
    expect(source.online()).toBe(true);
  });
});
