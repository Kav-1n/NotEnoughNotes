import type { LibraryAccessor } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { DocStore } from '@/storage';
import { statusStore, type StatusHandlers } from '../status';
import { resolveExportTarget } from './exportNotebook';
import type { AppSession } from './session';
import type { StorageActionsController } from './storageActions';
import type { AppStorageProblem } from './types';

/**
 * Provisional free-space ratio threshold below which the non-modal "iPad storage is almost full"
 * banner is shown (`B2w.md` §3; Q1 or V1 may tune).
 */
export const ALMOST_FULL_FREE_RATIO = 0.1;

export interface StatusFeedsDeps {
  readonly docStore: DocStore;
  readonly library: LibraryAccessor;
  readonly session: AppSession;
  readonly storageActions: StorageActionsController;
  readonly bridge: PlatformBridge;
  readonly exportNotebook: () => Promise<void>;
  readonly status?: typeof statusStore;
}

export interface StatusFeedsHandle {
  handleProblem(problem: AppStorageProblem): void;
  checkStorageQuota(): Promise<void>;
  dispose(): void;
}

/**
 * Connects `DocStore`, `LocalStore` problems, `PlatformBridge.storageEstimate()`,
 * `storageActions`, and dynamic notebook-export availability to `statusStore` (ARCH §8, B2w §3).
 */
export function wireStatusFeeds(deps: StatusFeedsDeps): StatusFeedsHandle {
  const store = deps.status ?? statusStore;
  let disposed = false;
  const isDisposed = (): boolean => disposed;

  const syncManagedHandlers = (): void => {
    if (disposed) return;

    const canExport =
      resolveExportTarget({
        session: deps.session,
        library: deps.library,
      }) !== null;
    const emptyTrashFn = deps.storageActions.get('emptyTrash');
    const removeModelFn = deps.storageActions.get('removeModel');

    store.setState((prev) => {
      const next: {
        -readonly [K in keyof StatusHandlers]?: StatusHandlers[K];
      } = { ...prev.handlers };

      next.onRetrySave = () => {
        void deps.docStore.flush();
      };

      if (canExport) {
        next.onExportNotebook = () => {
          void deps.exportNotebook();
        };
      } else {
        delete next.onExportNotebook;
      }

      if (emptyTrashFn !== undefined) {
        next.onEmptyTrash = () => {
          const current = deps.storageActions.get('emptyTrash');
          if (current) {
            void current();
          }
        };
      } else {
        delete next.onEmptyTrash;
      }

      if (removeModelFn !== undefined) {
        next.onRemoveModel = () => {
          const current = deps.storageActions.get('removeModel');
          if (current) {
            void current();
          }
        };
      } else {
        delete next.onRemoveModel;
      }

      return { handlers: next };
    });
  };

  // Sync save status immediately and on every DocStore status transition (B2 applies the 2 s delay).
  store.getState().setSave(deps.docStore.status());
  const unsubDocStatus = deps.docStore.subscribe(() => {
    if (disposed) return;
    store.getState().setSave(deps.docStore.status());
  });

  // Dynamically gate `handlers.onExportNotebook` on `session` and `lib` changes (Coordinator ruling #1).
  syncManagedHandlers();
  const unsubSession = deps.session.subscribe(syncManagedHandlers);
  const unsubLibrary = deps.library.observe(syncManagedHandlers);
  const unsubStorageActions = deps.storageActions.subscribe(syncManagedHandlers);

  const checkStorageQuota = async (): Promise<void> => {
    if (isDisposed()) return;
    try {
      const estimate = await deps.bridge.storageEstimate();
      if (isDisposed()) return;

      if (
        estimate === null ||
        !Number.isFinite(estimate.quota) ||
        estimate.quota <= 0 ||
        !Number.isFinite(estimate.usage)
      ) {
        store.getState().setStorageAlmostFull(null);
        return;
      }

      const freeBytes = Math.max(0, estimate.quota - estimate.usage);
      if (freeBytes / estimate.quota < ALMOST_FULL_FREE_RATIO) {
        store.getState().setStorageAlmostFull({ freeBytes });
      } else {
        store.getState().setStorageAlmostFull(null);
      }
    } catch {
      // Expected storage faults never call console.error (B2w §3).
      if (!isDisposed()) {
        store.getState().setStorageAlmostFull(null);
      }
    }
  };

  const handleProblem = (problem: AppStorageProblem): void => {
    if (disposed) return;
    switch (problem.code) {
      case 'storage.full':
        syncManagedHandlers();
        store.getState().setStorageFull(true);
        break;
      default:
        // Other codes (e.g. corruptDoc, readOnlyWrite, seedFailed, broadcastInvalid, writeFailed)
        // have no UI in B2w; B9 and B11w map theirs, and E2E records all problems.
        break;
    }
  };

  return {
    handleProblem,
    checkStorageQuota,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubDocStatus();
      unsubSession();
      unsubLibrary();
      unsubStorageActions();
    },
  };
}
