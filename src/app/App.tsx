import { useEffect, useRef, useSyncExternalStore, type JSX } from 'react';
import type { PlatformBridge } from '@/platform';
import type { DeviceInfo, LocalStore } from '@/storage'; // B2w
import { LiveRegion } from '@/ui/a11y';
import { getFocusableElements, OverlayHost } from '@/ui/overlays';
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
  readonly store?: LocalStore; // B2w
  readonly device?: DeviceInfo; // B2w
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
  const settingsLayerRef = useRef<HTMLDivElement>(null);
  const settingsInvokerRef = useRef<HTMLElement | null>(null);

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
  const settingsOpen = route.kind === 'settings' && registered;
  const activeBaseRoute = settingsOpen ? baseRoute : route;
  const baseScreenKey = screenKindForRoute(activeBaseRoute);

  // F2: move focus into Settings when opened and restore focus to the invoker on close
  useEffect(() => {
    if (!settingsOpen) return;

    const invoker = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    settingsInvokerRef.current = invoker;

    const focusIntoSettings = (): void => {
      const layer = settingsLayerRef.current;
      if (!layer) return;
      if (layer.contains(document.activeElement) && document.activeElement !== layer) {
        return;
      }
      const first = getFocusableElements(layer)[0];
      if (first) {
        first.focus();
      } else {
        layer.focus();
      }
    };

    focusIntoSettings();

    let observer: MutationObserver | null = null;
    const layer = settingsLayerRef.current;
    if (layer && typeof MutationObserver === 'function') {
      observer = new MutationObserver(() => {
        focusIntoSettings();
      });
      observer.observe(layer, { childList: true, subtree: true });
    }

    return () => {
      observer?.disconnect();
      const target = settingsInvokerRef.current;
      settingsInvokerRef.current = null;
      if (target?.isConnected) {
        target.focus();
      }
    };
  }, [settingsOpen]);

  const renderScreen = (targetRoute: Route): JSX.Element => {
    const kind = screenKindForRoute(targetRoute);
    if (getRegisteredScreen(kind)) {
      return <RegisteredScreenOutlet kind={kind} route={targetRoute} router={router} />;
    }
    return <EmptyLibrary compact={isCompact} />;
  };

  return (
    <div className={styles.shell}>
      <SkipLink targetId={skipLink.targetId} label={t(skipLink.labelKey)} />
      <div
        key={baseScreenKey}
        data-base-outlet="true"
        className={settingsOpen ? styles.inertBase : styles.baseOutlet}
        aria-hidden={settingsOpen ? true : undefined}
        inert={settingsOpen}
      >
        {renderScreen(activeBaseRoute)}
      </div>
      {settingsOpen ? (
        <div
          ref={settingsLayerRef}
          tabIndex={-1}
          className={isSettingsSheet ? styles.settingsOverlaySheet : styles.settingsOverlayStack}
          data-settings-presentation={isSettingsSheet ? 'sheet' : 'stack'}
        >
          {renderScreen(route)}
        </div>
      ) : null}
      <OverlayHost>
        <StatusHost />
        <Slot name="app.overlay" />
      </OverlayHost>
      <LiveRegion />
    </div>
  );
}
