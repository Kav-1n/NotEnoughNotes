import { Suspense, type JSX } from 'react';
import { lazyOrNothing } from './lazyPart';
import { closeVersionsOverlay, useVersionsOverlay, useVersionsRuntime } from './state';

const LazyHistorySheet = lazyOrNothing(() =>
  import('./VersionHistorySheet').then((module) => module.VersionHistorySheet),
);
const LazyBackupSheet = lazyOrNothing(() =>
  import('./BackupUi').then((module) => module.BackupSheet),
);

/**
 * B11v's `app.overlay` fill: the version history sheet or the backup sheet, each a lazy chunk loaded on first open.
 * Renders nothing until step 6 installs B11v, or while neither is open.
 */
export function VersionsOverlay(): JSX.Element | null {
  const runtime = useVersionsRuntime();
  const overlay = useVersionsOverlay();
  if (runtime === null || overlay === null) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      {overlay.kind === 'history' ? (
        <LazyHistorySheet runtime={runtime} request={overlay} onClose={closeVersionsOverlay} />
      ) : (
        <LazyBackupSheet runtime={runtime} onClose={closeVersionsOverlay} />
      )}
    </Suspense>
  );
}
