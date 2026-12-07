import { StrictMode, useEffect, useRef, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import '@/design/tokens.css';
import '@/design/fonts.css';
import '@/design/global.css';
import styles from './Harness.module.css';
import { mountHarness } from './engine';
import { installStorageHooks } from './storage';

declare const __NEN_APP_VERSION__: string;

const appVersion = typeof __NEN_APP_VERSION__ === 'string' ? __NEN_APP_VERSION__ : '0.1.0';

const recordedEvents: NenRecordedPointerSample[] = [];
let markHarnessReady: (() => void) | null = null;
let failHarness: ((reason: unknown) => void) | null = null;
const harnessReadyPromise = new Promise<void>((resolve, reject) => {
  markHarnessReady = resolve;
  failHarness = reject;
});

window.__nen = {
  ready: harnessReadyPromise,
  build: {
    version: appVersion,
    mode: import.meta.env.MODE,
  },
  harness: {
    events: recordedEvents,
    clearEvents: () => {
      recordedEvents.length = 0;
    },
  },
};
installStorageHooks(window.__nen);

function serializePointerEvent(event: PointerEvent): NenRecordedPointerSample {
  const coalesced =
    typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
  const predicted =
    typeof event.getPredictedEvents === 'function' ? event.getPredictedEvents() : [];

  // R4a §1: Safari 18.2+ exposes float altitudeAngle / azimuthAngle on PointerEvent.
  const ext = event as PointerEvent & {
    readonly altitudeAngle?: unknown;
    readonly azimuthAngle?: unknown;
  };
  const altitudeAngle = typeof ext.altitudeAngle === 'number' ? ext.altitudeAngle : undefined;
  const azimuthAngle = typeof ext.azimuthAngle === 'number' ? ext.azimuthAngle : undefined;

  return {
    type: event.type,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    isPrimary: event.isPrimary,
    isTrusted: event.isTrusted,
    clientX: event.clientX,
    clientY: event.clientY,
    pressure: event.pressure,
    tiltX: event.tiltX,
    tiltY: event.tiltY,
    twist: event.twist,
    ...(altitudeAngle !== undefined ? { altitudeAngle } : {}),
    ...(azimuthAngle !== undefined ? { azimuthAngle } : {}),
    width: event.width,
    height: event.height,
    buttons: event.buttons,
    timeStamp: event.timeStamp,
    coalescedCount: coalesced.length,
    predictedCount: predicted.length,
  };
}

const POINTER_EVENT_TYPES = [
  'pointerover',
  'pointerenter',
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'pointerout',
  'pointerleave',
] as const;

function HarnessSurface(): JSX.Element {
  const surfaceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = surfaceRef.current;
    if (!el) return undefined;

    const onPointer = (event: Event): void => {
      if (event instanceof PointerEvent) {
        if (
          event.target === el &&
          event.type === 'pointerdown' &&
          typeof el.setPointerCapture === 'function'
        ) {
          try {
            el.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic PointerEvents do not have active browser pointer capture; ignore safely.
          }
        }
        recordedEvents.push(serializePointerEvent(event));
      }
    };

    const preventNativeTouch = (event: TouchEvent): void => {
      event.preventDefault();
    };

    for (const type of POINTER_EVENT_TYPES) {
      el.addEventListener(type, onPointer);
    }
    el.addEventListener('touchstart', preventNativeTouch, { passive: false });

    const controller = new AbortController();
    const hooks = window.__nen?.harness;
    if (hooks !== undefined) {
      void mountHarness(el, hooks, controller.signal).then(
        () => {
          if (!controller.signal.aborted) markHarnessReady?.();
        },
        (error: unknown) => {
          if (!controller.signal.aborted) failHarness?.(error);
        },
      );
    }

    return () => {
      controller.abort();
      for (const type of POINTER_EVENT_TYPES) {
        el.removeEventListener(type, onPointer);
      }
      el.removeEventListener('touchstart', preventNativeTouch);
    };
  }, []);

  return (
    <div
      ref={surfaceRef}
      className={styles.surface}
      data-testid="ink-harness-surface"
      role="application"
      aria-label="Ink engine pointer test surface"
    />
  );
}

const container = document.getElementById('harness-root');
if (!container) {
  throw new Error('Missing #harness-root container in harness.html.');
}

createRoot(container).render(
  <StrictMode>
    <HarnessSurface />
  </StrictMode>,
);
