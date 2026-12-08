import { Suspense, type JSX } from 'react';
import { lazyOrNothing } from './lazyPart';
import { useVersionsRuntime } from './state';

const LazyContent = lazyOrNothing(() =>
  import('./BackupUi').then((module) => module.VersionsAndBackupSettingsContent),
);

/**
 * Settings → Versions and backup (B11v Deliverable 4): the library backup card, plus the Version history row while
 * B11w's sync card does not show its own button. `SyncSettingsSection` mounts it in every state (coordinator ruling),
 * so it shows without a client id and without signing in. Tiny on purpose: the content is a lazy chunk, so the
 * Settings chunk carries none of its strings or CSS. Renders nothing until step 6 installs B11v.
 */
export function VersionsAndBackupSettingsSection(): JSX.Element | null {
  const runtime = useVersionsRuntime();
  if (runtime === null) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <LazyContent runtime={runtime} />
    </Suspense>
  );
}
