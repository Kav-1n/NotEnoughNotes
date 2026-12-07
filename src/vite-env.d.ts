/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vanillajs" />

interface NenRecordedPointerSample {
  readonly type: string;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly isPrimary: boolean;
  readonly isTrusted: boolean;
  readonly clientX: number;
  readonly clientY: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly altitudeAngle?: number;
  readonly azimuthAngle?: number;
  readonly width: number;
  readonly height: number;
  readonly buttons: number;
  readonly timeStamp: number;
  readonly coalescedCount: number;
  readonly predictedCount: number;
}

interface NenHarnessHooks {
  readonly events: NenRecordedPointerSample[];
  clearEvents: () => void;
}

/**
 * Global E2E test hooks interface (`window.__nen`).
 * Later tasks augment this interface via `declare global { interface NenTestHooks { ... } }`
 * in their own E2E-only files and never edit `src/vite-env.d.ts` after U1.
 */
interface NenTestHooks {
  readonly ready: Promise<void>;
  readonly build: {
    readonly version: string;
    readonly mode: string;
  };
  harness?: NenHarnessHooks;
}

interface Window {
  __nen?: NenTestHooks;
}
