import type { JSX } from 'react';
import { NotificationsRegion, ToastPill } from '@/ui/overlays';
import { SafetyBanner, type SafetyBannerVariant } from '@/ui/status/SafetyBanner';
import { StorageFullSheet } from '@/ui/status/StorageFullSheet';
import styles from './StatusHost.module.css';
import { useStatusStore } from './statusStore';
import { dismissToast, useActiveToast } from './toasts';

/**
 * Renders the highest-priority active system banner and the modal `StorageFullSheet`
 * directly from `statusStore`, with zero router dependency (U1 §5, ARCH §8).
 */
export function StatusHost(): JSX.Element {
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

  return (
    <>
      <NotificationsRegion active={variant !== null || activeToast !== null}>
        {variant ? (
          <div className={styles.host} data-testid="nen-status-host">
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
