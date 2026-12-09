import { useLayoutEffect, useRef, type JSX } from 'react';
import { NotificationsRegion, ToastPill } from '@/ui/overlays';
import { SafetyBanner, type SafetyBannerVariant } from '@/ui/status/SafetyBanner';
import { StorageFullSheet } from '@/ui/status/StorageFullSheet';
import styles from './StatusHost.module.css';
import { useStatusStore } from './statusStore';
import { dismissToast, useActiveToast } from './toasts';

const STATUS_HEIGHT_VAR = '--nen-status-height';

function publishStatusHeight(rawPx: number): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  if (Number.isFinite(rawPx) && rawPx > 0) {
    root.setProperty(STATUS_HEIGHT_VAR, `${String(Math.ceil(rawPx))}px`);
  } else {
    root.removeProperty(STATUS_HEIGHT_VAR);
  }
}

/**
 * Renders the highest-priority active system banner and the modal `StorageFullSheet`
 * directly from `statusStore`, with zero router dependency (U1 §5, ARCH §8).
 */
export function StatusHost(): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const save = useStatusStore((s) => s.save);
  const storageFull = useStatusStore((s) => s.storageFull);
  const storageAlmostFull = useStatusStore((s) => s.storageAlmostFull);
  const bannerQueue = useStatusStore((s) => s.bannerQueue);
  const handlers = useStatusStore((s) => s.handlers);
  const setStorageFull = useStatusStore((s) => s.setStorageFull);
  const setStorageAlmostFull = useStatusStore((s) => s.setStorageAlmostFull);
  const setUpdateReady = useStatusStore((s) => s.setUpdateReady);
  const activeToast = useActiveToast();

  const activeKind = save === 'error' ? 'cantSave' : (bannerQueue[0] ?? null);

  let variant: SafetyBannerVariant | null = null;
  if (activeKind === 'cantSave') {
    variant = {
      kind: 'cantSave',
      ...(handlers.onExportNotebook ? { onExportNotebook: handlers.onExportNotebook } : {}),
      ...(handlers.onRetrySave ? { onRetry: handlers.onRetrySave } : {}),
    };
  } else if (activeKind === 'anotherTab') {
    variant = {
      kind: 'anotherTab',
      onReload: () => {
        if (handlers.onReload) {
          handlers.onReload();
        } else {
          window.location.reload();
        }
      },
    };
  } else if (activeKind === 'storageAlmostFull' && storageAlmostFull) {
    variant = {
      kind: 'storageAlmostFull',
      freeBytes: storageAlmostFull.freeBytes,
      ...(handlers.onManageStorage ? { onManageStorage: handlers.onManageStorage } : {}),
      onDismiss: () => {
        setStorageAlmostFull(null);
      },
    };
  } else if (activeKind === 'updateReady') {
    variant = {
      kind: 'updateReady',
      onReload: () => {
        if (handlers.onReload) {
          handlers.onReload();
        } else {
          window.location.reload();
        }
      },
      onLater: () => {
        setUpdateReady(false);
      },
    };
  }

  const hasBanner = variant !== null;

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!hasBanner || !el) {
      publishStatusHeight(0);
      return;
    }

    const measure = (entries?: readonly ResizeObserverEntry[]): void => {
      const entry = entries?.[0];
      const boxHeight = entry?.borderBoxSize[0]?.blockSize;
      const height =
        typeof boxHeight === 'number' && boxHeight > 0
          ? boxHeight
          : el.getBoundingClientRect().height;
      publishStatusHeight(height);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        publishStatusHeight(0);
      };
    }

    const observer = new ResizeObserver((entries) => {
      measure(entries);
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      publishStatusHeight(0);
    };
  }, [hasBanner]);

  return (
    <>
      <NotificationsRegion active={variant !== null || activeToast !== null}>
        {variant ? (
          <div ref={hostRef} className={styles.host} data-testid="nen-status-host">
            <SafetyBanner variant={variant} />
          </div>
        ) : null}
        {activeToast ? (
          <ToastPill
            key={activeToast.id}
            open
            message={activeToast.message}
            tone={activeToast.tone}
            {...(activeToast.icon !== undefined ? { icon: activeToast.icon } : {})}
            {...(activeToast.durationMs !== undefined
              ? { durationMs: activeToast.durationMs }
              : {})}
            {...(activeToast.action !== undefined ? { action: activeToast.action } : {})}
            onDismiss={() => {
              dismissToast(activeToast.id);
            }}
          />
        ) : null}
      </NotificationsRegion>
      <StorageFullSheet
        open={storageFull}
        onClose={() => {
          setStorageFull(false);
        }}
        {...(handlers.onEmptyTrash ? { onEmptyTrash: handlers.onEmptyTrash } : {})}
        {...(handlers.onRemoveModel ? { onRemoveModel: handlers.onRemoveModel } : {})}
        {...(handlers.onExportNotebook ? { onExportNotebook: handlers.onExportNotebook } : {})}
      />
    </>
  );
}
