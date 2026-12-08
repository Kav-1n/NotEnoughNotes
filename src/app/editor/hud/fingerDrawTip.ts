/**
 * The finger-draw tip (B12 item 2, J14; PRD `ONB-2`; `ia.md` §8 `onboarding.tipFingerDraw`). After the first
 * completed 1-finger drag with an ink tool active, while no Apple Pencil has been seen, 1-finger draw is off and the
 * tip was never shown, the user is offered "Draw with finger". B13's `ONB-2` scheduler takes the tip over by
 * registering a dispatcher (`installOnboarding` passes its `show`); until then B12's fallback shows a U1 toast, only
 * while the app is idle and the editor is not in Focus mode. The qualifying drag has only just lifted, so the idle
 * gate is still quiet-waiting (`IDLE_QUIET_MS`): the fallback waits for idle, then checks every rule again. Accepting
 * sets `oneFingerMode = 'draw'`; showing sets `palm.fingerDrawTipShown`, so the tip appears once per device.
 */
import type { Engine } from '@/engine';
import { subscribeGestureEvents } from '@/engine/gestures/events';
import type { AppServices } from '../../services';
import { showToast } from '../../status/toasts';

export const FINGER_DRAW_TIP_ID = 'tipFingerDraw';

export interface FingerDrawTip {
  readonly id: typeof FINGER_DRAW_TIP_ID;
  /** The tip's copy (`ia.md` §8). */
  readonly key: 'onboarding.tipFingerDraw';
  /** "Draw with finger": turns 1-finger draw on. */
  readonly action: { readonly key: 'settings.oneFingerDraw'; readonly run: () => void };
  /** Call once the tip is on screen: B12 then never offers it again on this device. */
  markShown(): void;
}

/** B13's `ONB-2` scheduler `show`: it applies its own idle, Focus mode, recording and one-tip-per-session rules. */
export type TipDispatcher = (tip: FingerDrawTip) => void;

const dispatchers: TipDispatcher[] = [];

/** The latest registration wins; unregistering restores the one before it, then B12's fallback toast. */
export function registerTipDispatcher(dispatch: TipDispatcher): () => void {
  dispatchers.push(dispatch);
  return () => {
    const index = dispatchers.lastIndexOf(dispatch);
    if (index >= 0) dispatchers.splice(index, 1);
  };
}

export type FingerDrawTipServices = Pick<AppServices, 'device' | 'idle' | 'actions'>;

export interface FingerDrawTipOptions {
  readonly engine: Pick<Engine, 'subscribe' | 'getSnapshot'>;
  readonly services: FingerDrawTipServices;
}

function report(error: unknown): void {
  console.error('[editor] finger-draw tip setting failed', error);
}

/** Whether the device still qualifies for the tip (J14). */
export function fingerDrawTipEligible(device: FingerDrawTipServices['device']): boolean {
  return (
    !device.get('penSeen') &&
    device.get('oneFingerMode') !== 'draw' &&
    !device.get('palm.fingerDrawTipShown')
  );
}

function focusModeOn(actions: FingerDrawTipServices['actions']): boolean {
  const focus = actions.get('view.focusToggle');
  if (focus?.checked === undefined) return false;
  try {
    return focus.checked({ screen: 'editor', source: 'gesture' });
  } catch {
    return true;
  }
}

/** Watches one editor engine's completed 1-finger drags; returns the unsubscribe. */
export function watchFingerDrawTip({ engine, services }: FingerDrawTipOptions): () => void {
  const { device, idle, actions } = services;
  let shown = false;
  let waiting = false;
  const stop = new AbortController();
  const tip: FingerDrawTip = {
    id: FINGER_DRAW_TIP_ID,
    key: 'onboarding.tipFingerDraw',
    action: {
      key: 'settings.oneFingerDraw',
      run: () => {
        void Promise.all([
          device.set('oneFingerMode', 'draw'),
          device.set('palm.fingerDrawTipShown', true),
        ]).catch(report);
      },
    },
    markShown: () => {
      shown = true;
      if (!device.get('palm.fingerDrawTipShown'))
        void device.set('palm.fingerDrawTipShown', true).catch(report);
    },
  };
  const offer = (): void => {
    if (shown || stop.signal.aborted || !fingerDrawTipEligible(device)) return;
    const dispatch = dispatchers.at(-1);
    if (dispatch !== undefined) {
      dispatch(tip);
      return;
    }
    if (focusModeOn(actions)) return;
    if (idle.isIdle()) {
      tip.markShown();
      showToast({ key: tip.key, action: tip.action });
      return;
    }
    // One wait at a time; a later drag while waiting adds nothing. Unmounting aborts it.
    if (waiting) return;
    waiting = true;
    idle.whenIdle(stop.signal).then(
      () => {
        waiting = false;
        offer();
      },
      () => {
        waiting = false;
      },
    );
  };
  const off = subscribeGestureEvents(engine, (event) => {
    if (event.kind === 'drag1' && event.detail?.inkTool === true) offer();
  });
  return () => {
    stop.abort();
    off();
  };
}

/** Tests. */
export function resetTipDispatchers(): void {
  dispatchers.length = 0;
}
