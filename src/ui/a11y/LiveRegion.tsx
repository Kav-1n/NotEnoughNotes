import { useCallback, useSyncExternalStore, type JSX } from 'react';
import { announce, getLiveRegionSnapshot, subscribeLiveRegion } from './liveRegionBus';
import styles from './LiveRegion.module.css';

/**
 * Hook returning the stable `announce(message)` function for polite screen-reader notifications.
 */
export function useAnnounce(): (message: string) => void {
  return useCallback((message: string) => {
    announce(message);
  }, []);
}

/**
 * Renders the app's single polite live region (`role="status"`, `aria-live="polite"`).
 * Mounted once at the App shell root (ADR-0006 §9).
 */
export function LiveRegion(): JSX.Element {
  const snapshot = useSyncExternalStore(
    subscribeLiveRegion,
    getLiveRegionSnapshot,
    getLiveRegionSnapshot,
  );
  // Toggle an invisible trailing zero-width non-joiner on odd sequence numbers so consecutive
  // identical announcements (e.g., two Undo steps) still register as a DOM text mutation for VoiceOver.
  const text = snapshot.message
    ? snapshot.seq % 2 === 1
      ? `${snapshot.message}\u200B`
      : snapshot.message
    : '';

  return (
    <div
      data-testid="nen-live-region"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={styles.srOnly}
    >
      {text}
    </div>
  );
}
