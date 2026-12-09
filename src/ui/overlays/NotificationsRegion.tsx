import {
  useCallback,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type JSX,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { t } from '@/ui/strings';

interface NotificationsStoreSnapshot {
  readonly hostCount: number;
  readonly consumerCount: number;
  readonly target: HTMLElement | null;
}

const listeners = new Set<() => void>();
let snapshot: NotificationsStoreSnapshot = {
  hostCount: 0,
  consumerCount: 0,
  target: null,
};

function updateStore(patch: Partial<NotificationsStoreSnapshot>): void {
  const next: NotificationsStoreSnapshot = {
    hostCount: patch.hostCount ?? snapshot.hostCount,
    consumerCount: patch.consumerCount ?? snapshot.consumerCount,
    target: patch.target !== undefined ? patch.target : snapshot.target,
  };
  if (
    next.hostCount === snapshot.hostCount &&
    next.consumerCount === snapshot.consumerCount &&
    next.target === snapshot.target
  ) {
    return;
  }
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): NotificationsStoreSnapshot {
  return snapshot;
}

/** Resets the shared Notifications landmark store between unit tests. */
export function resetNotificationsRegion(): void {
  listeners.clear();
  snapshot = { hostCount: 0, consumerCount: 0, target: null };
}

export interface NotificationsRegionProps {
  /** True while the host itself has at least one visible notification (banner or toast). */
  readonly active: boolean;
  readonly children?: ReactNode;
}

/**
 * Single app-wide "Notifications" landmark (`<section aria-label="Notifications">`).
 * Renders only while either the host (`active`) or at least one `NotificationsPortal` consumer
 * is mounted, so VoiceOver never sees an empty landmark. Unstyled so `position: fixed` banners,
 * toasts, and portaled pill stacks keep their exact viewport geometry.
 */
export function NotificationsRegion({
  active,
  children,
}: NotificationsRegionProps): JSX.Element | null {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const sectionRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    updateStore({ hostCount: snapshot.hostCount + 1 });
    return () => {
      const nextHostCount = Math.max(0, snapshot.hostCount - 1);
      updateStore({
        hostCount: nextHostCount,
        ...(sectionRef.current !== null && snapshot.target === sectionRef.current
          ? { target: null }
          : {}),
      });
    };
  }, []);

  const setSectionRef = useCallback((node: HTMLElement | null) => {
    if (node !== null) {
      sectionRef.current = node;
      updateStore({ target: node });
    } else {
      const prev = sectionRef.current;
      sectionRef.current = null;
      if (prev !== null && snapshot.target === prev) {
        updateStore({ target: null });
      }
    }
  }, []);

  if (!active && snap.consumerCount === 0) {
    return null;
  }

  return (
    <section aria-label={t('a11y.notifications')}>
      {children}
      <div ref={setSectionRef} />
    </section>
  );
}

export interface NotificationsPortalProps {
  readonly children: ReactNode;
}

/**
 * Portals feature-owned notification pills (e.g. PDF import or backup pills) into the single
 * app-wide `NotificationsRegion` so they never create a duplicate "Notifications" landmark.
 * Mount this component only while it has at least one pill to display.
 * Falls back to a standalone `<section aria-label="Notifications">` only when no
 * `NotificationsRegion` host is mounted (such as isolated unit tests).
 */
export function NotificationsPortal({ children }: NotificationsPortalProps): JSX.Element | null {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useLayoutEffect(() => {
    updateStore({ consumerCount: snapshot.consumerCount + 1 });
    return () => {
      updateStore({ consumerCount: Math.max(0, snapshot.consumerCount - 1) });
    };
  }, []);

  if (snap.target !== null) {
    return createPortal(children, snap.target);
  }
  if (snap.hostCount > 0) {
    return null;
  }
  return <section aria-label={t('a11y.notifications')}>{children}</section>;
}
