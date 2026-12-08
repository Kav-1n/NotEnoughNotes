import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type JSX,
  type LazyExoticComponent,
} from 'react';
import { ProgressIndicator } from '@/ui/overlays';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import type { Router } from './router';
import type { Route, ScreenKind } from './routes';

export interface ScreenComponentProps {
  readonly route: Route;
  readonly router: Router;
}

export interface ScreenSkipLink {
  readonly targetId: string;
  readonly labelKey: StringKeyWithoutParams;
}

export interface ScreenRegistration {
  /** Literal `import('...')` loader (ADR-0002 §2, B0-fix 4). */
  readonly load: () => Promise<{ readonly default: ComponentType<ScreenComponentProps> }>;
  readonly skipLink: ScreenSkipLink;
}

interface StoredScreen {
  readonly load: ScreenRegistration['load'];
  readonly skipLink: ScreenSkipLink;
  readonly LazyComponent: LazyExoticComponent<ComponentType<ScreenComponentProps>>;
  /** Set by `preloadScreen`; lets the outlet render synchronously (no Suspense tick). */
  loaded?: ComponentType<ScreenComponentProps>;
}

const screens = new Map<ScreenKind, StoredScreen>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of [...listeners]) {
    fn();
  }
}

export function registerScreen(kind: ScreenKind, registration: ScreenRegistration): () => void {
  const entry: StoredScreen = {
    load: registration.load,
    skipLink: registration.skipLink,
    LazyComponent: lazy(registration.load),
  };
  screens.set(kind, entry);
  emit();
  return () => {
    if (screens.get(kind) === entry) {
      screens.delete(kind);
      emit();
    }
  };
}

/** Loads a registered screen's module ahead of first render so it paints without a fallback flash. */
export async function preloadScreen(kind: ScreenKind): Promise<void> {
  const entry = screens.get(kind);
  if (!entry || entry.loaded) return;
  const mod = await entry.load();
  entry.loaded = mod.default;
}

export function getRegisteredScreen(kind: ScreenKind): StoredScreen | undefined {
  return screens.get(kind);
}

export function listRegisteredScreens(): readonly ScreenKind[] {
  return [...screens.keys()];
}

export function subscribeScreens(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetScreens(): void {
  screens.clear();
  emit();
}

/**
 * Quiet lazy-screen fallback: shows nothing before 400 ms, then a ProgressIndicator (U1 §9).
 */
function DelayedScreenFallback(): JSX.Element | null {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 400);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <main
      id="nen-main"
      tabIndex={-1}
      style={{ display: 'grid', placeItems: 'center', minHeight: '50dvh' }}
    >
      {visible ? <ProgressIndicator label={t('a11y.loading')} /> : null}
    </main>
  );
}

export function RegisteredScreenOutlet({
  kind,
  route,
  router,
}: {
  readonly kind: ScreenKind;
  readonly route: Route;
  readonly router: Router;
}): JSX.Element | null {
  const entry = screens.get(kind);
  if (!entry) {
    return null;
  }
  if (entry.loaded) {
    return createElement(entry.loaded, { route, router });
  }
  const LazyComp = entry.LazyComponent;
  return (
    <Suspense fallback={<DelayedScreenFallback />}>
      <LazyComp route={route} router={router} />
    </Suspense>
  );
}
