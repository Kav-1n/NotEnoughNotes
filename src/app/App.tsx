import { useEffect, useRef, useSyncExternalStore, type JSX } from 'react';
import type { PlatformBridge } from '@/platform';
import { LiveRegion } from '@/ui/a11y';
import { OverlayHost } from '@/ui/overlays';
import { SkipLink } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import styles from './App.module.css';
import type { Composition } from './compose';
import { useWidthClass } from './layout';
import type { pwaStatus } from './pwaEvents';
import {
  EmptyLibrary,
  getRegisteredScreen,
  RegisteredScreenOutlet,
  screenKindForRoute,
  subscribeScreens,
  type Route,
} from './router';
import { Slot } from './slots';
import { StatusHost } from './status';

export interface AppBoot {
  readonly bridge: PlatformBridge;
  readonly pwa: typeof pwaStatus;
  readonly onFirstRender?: () => void;
  // Seam [B2w]: readonly store?: LocalStore; readonly device?: DeviceIdentity;
  // Seam [B11w]: readonly sync?: ...;
}

export interface AppProps {
  readonly boot: AppBoot;
  readonly composition: Composition;
}

function resolveSkipLink(route: Route): {
  readonly targetId: string;
  readonly labelKey: StringKeyWithoutParams;
} {
  const kind = screenKindForRoute(route);
  const reg = getRegisteredScreen(kind);
  if (reg) {
    return reg.skipLink;
  }
  if (kind === 'editor') {
    return { targetId: 'nen-main', labelKey: 'a11y.skipToPage' };
  }
  return { targetId: 'nen-main', labelKey: 'a11y.skipToNotebooks' };
}

function isRouteRegistered(route: Route): boolean {
  const kind = screenKindForRoute(route);
  return getRegisteredScreen(kind) !== undefined;
}

function isRootEmptyLibraryRoute(route: Route): boolean {
  return route.kind === 'library' && route.folderId === undefined && route.query === undefined;
}

/**
 * Root App shell (`src/app/App.tsx`, ADR-0006 §7/§9, U1 §10, Coordinator Amendments 2026-12-07).
 * - Never calls `compose()`; receives resolved `composition` and `boot` props (StrictMode-safe).
 * - Renders: SkipLink -> screen outlet -> OverlayHost(StatusHost + `<Slot name="app.overlay" />`) -> LiveRegion.
 * - Fires `boot.onFirstRender` exactly once after the first commit.
 */
export function App({ boot, composition }: AppProps): JSX.Element {
  const { router } = composition;
  const widthClass = useWidthClass();
  const firstRenderFiredRef = useRef(false);

  const route = useSyncExternalStore(
    (cb) => router.subscribe(cb),
    () => router.current(),
    () => router.current(),
  );
  const baseRoute = useSyncExternalStore(
    (cb) => router.subscribe(cb),
    () => router.base(),
    () => router.base(),
  );

  // Re-render when screens are registered/unregistered dynamically
  useSyncExternalStore(
    subscribeScreens,
    () => composition.screens.list().length,
    () => composition.screens.list().length,
  );

  // Fire onFirstRender once after first commit (main.tsx resolves __nen.ready; B2w requests storage persistence)
  useEffect(() => {
    if (firstRenderFiredRef.current) return;
    firstRenderFiredRef.current = true;
    boot.onFirstRender?.();
  }, [boot]);

  // Until B9, B1b, and B13 register their screens, unregistered non-root routes land on `#/` (replace)
  const registered = isRouteRegistered(route);
  useEffect(() => {
    if (!registered && !isRootEmptyLibraryRoute(route)) {
      router.navigate({ kind: 'library' }, { replace: true });
    }
  }, [registered, route, router]);

  const skipLink = resolveSkipLink(route);
  const isCompact = widthClass === 'compact';
  const isSettingsSheet = widthClass !== 'compact' && widthClass !== 'medium';

  const renderScreen = (targetRoute: Route): JSX.Element => {
    const kind = screenKindForRoute(targetRoute);
    if (getRegisteredScreen(kind)) {
      return <RegisteredScreenOutlet kind={kind} route={targetRoute} router={router} />;
    }
    return <EmptyLibrary compact={isCompact} />;
  };

  let outlet: JSX.Element;
  if (route.kind === 'settings' && registered) {
    outlet = (
      <>
        <div className={styles.inertBase} aria-hidden="true" inert>
          {renderScreen(baseRoute)}
        </div>
        <div
          className={isSettingsSheet ? styles.settingsOverlaySheet : styles.settingsOverlayStack}
          data-settings-presentation={isSettingsSheet ? 'sheet' : 'stack'}
        >
          {renderScreen(route)}
        </div>
      </>
    );
  } else {
    outlet = renderScreen(route);
  }

  return (
    <div className={styles.shell}>
      <SkipLink targetId={skipLink.targetId} label={t(skipLink.labelKey)} />
      {outlet}
      <OverlayHost>
        <StatusHost />
        <Slot name="app.overlay" />
      </OverlayHost>
      <LiveRegion />
    </div>
  );
}
