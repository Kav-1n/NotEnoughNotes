import type { PlatformBridge } from './types';
import { createWebBridge } from './web';

export type {
  NativeAuthBridge,
  NativeHttpBridge,
  PencilEvent,
  PencilHoverPose,
  PencilPreferredAction,
  PencilSqueezeEvent,
  PencilSqueezePhase,
  PlatformBridge,
  PlatformCaps,
  Unsubscribe,
} from './types';
export { createWebBridge, type WebBridgeWindow } from './web';

/**
 * Creates the active `PlatformBridge` for the current runtime (ADR-0006 §8, PRD APP-2).
 * Returns the web bridge in Stage A; B15 adds the dynamic `platform/capacitor` branch
 * when `window.Capacitor?.isNativePlatform?.()` is true.
 */
export function createPlatformBridge(): Promise<PlatformBridge> {
  // Seam [B15]: if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
  //   const { createCapacitorBridge } = await import('./capacitor');
  //   return createCapacitorBridge();
  // }
  return Promise.resolve(createWebBridge());
}
