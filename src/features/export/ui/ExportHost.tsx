import { lazy, Suspense, useSyncExternalStore, type JSX } from 'react';
import { isExportHostActive, subscribeExportHostActive } from '../runtime';

const ExportHostUi = lazy(async () => ({
  default: (await import('./ExportHostUi')).ExportHostUi,
}));

/**
 * The `b7.exportHost` `'app.overlay'` fill (B7 items 1, 10 and 11). It is in the library entry, so it renders nothing
 * and loads nothing until the first export request or PDF backups run; then its lazy UI (the export sheet, the backups
 * pill) stays mounted for the rest of the session.
 */
export function ExportHost(): JSX.Element | null {
  const active = useSyncExternalStore(
    subscribeExportHostActive,
    isExportHostActive,
    isExportHostActive,
  );
  if (!active) return null;
  return (
    <Suspense fallback={null}>
      <ExportHostUi />
    </Suspense>
  );
}
