import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnyAction } from '@/engine/actions';
import type { Engine, GestureEvent, GestureSnapshot } from '@/engine';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import { getActiveToast, getToastQueueLength, resetToasts } from '../../status/toasts';
import {
  FINGER_DRAW_TIP_ID,
  fingerDrawTipEligible,
  registerTipDispatcher,
  resetTipDispatchers,
  watchFingerDrawTip,
  type FingerDrawTip,
  type FingerDrawTipServices,
} from './fingerDrawTip';

type Handle = Awaited<ReturnType<typeof createTestServices>>;
let handle: Handle | null = null;

afterEach(async () => {
  resetTipDispatchers();
  resetToasts();
  await handle?.dispose();
  handle = null;
});

async function start(): Promise<Handle> {
  handle = await createTestServices();
  return handle;
}

/** The engine's `'gesture'` topic, as `subscribeGestureEvents` reads it. */
function gestureTopic(): {
  readonly engine: Pick<Engine, 'subscribe' | 'getSnapshot'>;
  readonly emit: (kind: string, detail?: GestureEvent['detail']) => void;
  readonly listeners: () => number;
} {
  let snap: GestureSnapshot = { seq: 0, last: null };
  const listeners = new Set<() => void>();
  const engine = {
    getSnapshot: () => snap,
    subscribe: (_topic: string, cb: () => void) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
  return {
    engine: engine as unknown as Pick<Engine, 'subscribe' | 'getSnapshot'>,
    emit(kind, detail) {
      const seq = snap.seq + 1;
      snap = { seq, last: { kind, at: seq, ...(detail === undefined ? {} : { detail }) } };
      for (const cb of [...listeners]) cb();
    },
    listeners: () => listeners.size,
  };
}

const INK_DRAG = { inkTool: true } as const;

function focusToggle(checked: () => boolean): AnyAction {
  return {
    id: 'view.focusToggle',
    title: 'Focus',
    group: 'view',
    enabled: () => true,
    checked,
    run: () => undefined,
  };
}

describe('[GEST-1] watchFingerDrawTip (J14, ONB-2 fallback)', () => {
  it('offers "Draw with finger" once, after the first completed 1-finger drag with an ink tool', async () => {
    const { services } = await start();
    const { engine, emit } = gestureTopic();
    expect(fingerDrawTipEligible(services.device)).toBe(true);
    const off = watchFingerDrawTip({ engine, services });

    emit('drag1');
    emit('drag1', { inkTool: false });
    emit('scroll1', INK_DRAG);
    emit('undo2');
    expect(getActiveToast()).toBeNull();

    emit('drag1', INK_DRAG);
    const toast = getActiveToast();
    expect(toast?.message).toBe(t('onboarding.tipFingerDraw'));
    expect(toast?.action?.label).toBe(t('settings.oneFingerDraw'));
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(true);
    expect(fingerDrawTipEligible(services.device)).toBe(false);

    // Shown once per device: a later ink drag offers nothing more.
    emit('drag1', INK_DRAG);
    expect(getToastQueueLength()).toBe(1);

    // Accepting turns 1-finger draw on.
    toast?.action?.onAction();
    expect(services.device.get('oneFingerMode')).toBe('draw');
    off();
  });

  it.each([
    ['a device that has seen an Apple Pencil', 'penSeen', true],
    ['a device that already draws with one finger', 'oneFingerMode', 'draw'],
    ['a device that was shown the tip', 'palm.fingerDrawTipShown', true],
  ] as const)('never offers it to %s', async (_label, key, value) => {
    const { services } = await start();
    await services.device.set(key, value);
    expect(fingerDrawTipEligible(services.device)).toBe(false);
    const dispatch = vi.fn();
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });
    emit('drag1', INK_DRAG);
    expect(getActiveToast()).toBeNull();
    registerTipDispatcher(dispatch);
    emit('drag1', INK_DRAG);
    expect(dispatch).not.toHaveBeenCalled();
    off();
  });

  it('waits while the app is busy, without using up the tip, and offers it once idle', async () => {
    const h = await start();
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services: h.services });
    // The qualifying drag has only just lifted, so the real gate is not idle yet (IDLE_QUIET_MS).
    h.idle.setIdle(false);
    emit('drag1', INK_DRAG);
    emit('drag1', INK_DRAG);
    await Promise.resolve();
    expect(getActiveToast()).toBeNull();
    expect(h.services.device.get('palm.fingerDrawTipShown')).toBe(false);

    h.idle.setIdle(true);
    await vi.waitFor(() => {
      expect(getActiveToast()?.message).toBe(t('onboarding.tipFingerDraw'));
    });
    // Two drags while busy still show it once.
    expect(getToastQueueLength()).toBe(1);
    expect(h.services.device.get('palm.fingerDrawTipShown')).toBe(true);
    off();
  });

  it('checks Focus mode again once idle, and drops the wait when unsubscribed', async () => {
    const h = await start();
    const { engine, emit } = gestureTopic();
    let focused = false;
    h.services.actions.register(focusToggle(() => focused));
    const off = watchFingerDrawTip({ engine, services: h.services });
    h.idle.setIdle(false);
    emit('drag1', INK_DRAG);
    focused = true;
    h.idle.setIdle(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(getActiveToast()).toBeNull();
    expect(h.services.device.get('palm.fingerDrawTipShown')).toBe(false);

    // Unmounting while waiting: becoming idle afterwards shows nothing.
    focused = false;
    h.idle.setIdle(false);
    emit('drag1', INK_DRAG);
    off();
    h.idle.setIdle(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(getActiveToast()).toBeNull();
    expect(h.services.device.get('palm.fingerDrawTipShown')).toBe(false);
  });

  it('waits in Focus mode, and treats a Focus state that cannot be read as on', async () => {
    const { services } = await start();
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });

    let focused = true;
    const unregister = services.actions.register(focusToggle(() => focused));
    emit('drag1', INK_DRAG);
    expect(getActiveToast()).toBeNull();
    unregister();

    const broken = services.actions.register(
      focusToggle(() => {
        throw new Error('focus state unavailable');
      }),
    );
    emit('drag1', INK_DRAG);
    expect(getActiveToast()).toBeNull();
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(false);
    broken();

    focused = false;
    services.actions.register(focusToggle(() => focused));
    emit('drag1', INK_DRAG);
    expect(getActiveToast()?.message).toBe(t('onboarding.tipFingerDraw'));
    off();
  });

  it('hands the tip to the latest dispatcher, which applies its own rules and marks it shown', async () => {
    const h = await start();
    const { services } = h;
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });
    const first = vi.fn<(tip: FingerDrawTip) => void>();
    const second = vi.fn<(tip: FingerDrawTip) => void>();
    const offFirst = registerTipDispatcher(first);
    const offSecond = registerTipDispatcher(second);

    // B12's idle and Focus rules belong to the fallback; a dispatcher (B13's scheduler) applies its own.
    h.idle.setIdle(false);
    emit('drag1', INK_DRAG);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    const tip = second.mock.calls[0]?.[0];
    expect(tip).toMatchObject({
      id: FINGER_DRAW_TIP_ID,
      key: 'onboarding.tipFingerDraw',
      action: { key: 'settings.oneFingerDraw' },
    });
    expect(getActiveToast()).toBeNull();
    // Not shown until the dispatcher says so: the next ink drag offers it again.
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(false);
    emit('drag1', INK_DRAG);
    expect(second).toHaveBeenCalledTimes(2);

    // Unregistering restores the one before it.
    offSecond();
    offSecond();
    emit('drag1', INK_DRAG);
    expect(first).toHaveBeenCalledTimes(1);

    first.mock.calls[0]?.[0].markShown();
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(true);
    emit('drag1', INK_DRAG);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    offFirst();
    off();
  });

  it('falls back to the toast once every dispatcher has unregistered', async () => {
    const { services } = await start();
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });
    const dispatch = vi.fn();
    const unregister = registerTipDispatcher(dispatch);
    unregister();
    emit('drag1', INK_DRAG);
    expect(dispatch).not.toHaveBeenCalled();
    expect(getActiveToast()?.message).toBe(t('onboarding.tipFingerDraw'));
    off();
  });

  it("accepting from a dispatcher's tip turns 1-finger draw on and marks the tip shown", async () => {
    const { services } = await start();
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });
    const dispatch = vi.fn<(tip: FingerDrawTip) => void>();
    registerTipDispatcher(dispatch);
    emit('drag1', INK_DRAG);
    dispatch.mock.calls[0]?.[0].action.run();
    expect(services.device.get('oneFingerMode')).toBe('draw');
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(true);
    off();
  });

  it('reports a device setting that fails to save', async () => {
    const { services } = await start();
    const failure = new Error('quota exceeded');
    const device = new Proxy(services.device, {
      get(target, property, receiver): unknown {
        if (property === 'set') return () => Promise.reject(failure);
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing: FingerDrawTipServices = {
      device,
      idle: services.idle,
      actions: services.actions,
    };
    const { engine, emit } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services: failing });
    const dispatch = vi.fn<(tip: FingerDrawTip) => void>();
    registerTipDispatcher(dispatch);
    emit('drag1', INK_DRAG);
    const tip = dispatch.mock.calls[0]?.[0];

    tip?.markShown();
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[editor] finger-draw tip setting failed', failure);
    });
    errors.mockClear();
    tip?.action.run();
    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledWith('[editor] finger-draw tip setting failed', failure);
    });
    off();
  });

  it('stops watching when unsubscribed', async () => {
    const { services } = await start();
    const { engine, emit, listeners } = gestureTopic();
    const off = watchFingerDrawTip({ engine, services });
    expect(listeners()).toBe(1);
    off();
    expect(listeners()).toBe(0);
    emit('drag1', INK_DRAG);
    expect(getActiveToast()).toBeNull();
    expect(services.device.get('palm.fingerDrawTipShown')).toBe(false);
  });
});
