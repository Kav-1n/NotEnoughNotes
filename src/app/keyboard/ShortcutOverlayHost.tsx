/**
 * `app.overlay` slot fill for the `Gestures & shortcuts` overlay (B12 item 6): renders the lazily loaded dialog only
 * while `shortcutOverlayState` is open, so the Library and editor bundles never carry it.
 */
import { lazy, Suspense, type JSX } from 'react';
import { useShortcutOverlayState } from './shortcutOverlayState';

const ShortcutOverlay = lazy(() => import('./ShortcutOverlay'));

export function ShortcutOverlayHost(): JSX.Element | null {
  const { open } = useShortcutOverlayState();
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <ShortcutOverlay />
    </Suspense>
  );
}
