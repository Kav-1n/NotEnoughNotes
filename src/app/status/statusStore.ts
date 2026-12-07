import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { SaveState, SyncIndicatorState } from '@/ui/status';

export type QueuedBannerKind = 'anotherTab' | 'storageAlmostFull' | 'updateReady';
export type ActiveBannerKind = 'cantSave' | QueuedBannerKind | null;

export interface StatusHandlers {
  readonly onExportNotebook?: () => void;
  readonly onRetrySave?: () => void;
  readonly onReload?: () => void;
  readonly onManageStorage?: () => void;
  readonly onEmptyTrash?: () => void;
  readonly onRemoveModel?: () => void;
}

export interface StatusState {
  /** Save status fed by B2w from `DocStore.status()`. B2 already applies the 2 s error escalation. */
  readonly save: SaveState;
  /** Google Drive sync state fed only by B11w (default `'off'`). Used for the compact More badge. */
  readonly syncState: SyncIndicatorState;
  readonly storageFull: boolean;
  readonly anotherTab: boolean;
  readonly storageAlmostFull: { readonly freeBytes: number } | null;
  readonly updateReady: boolean;
  /** Arrival-order queue of non-Can't-save banners. Can't save always preempts. */
  readonly bannerQueue: readonly QueuedBannerKind[];
  readonly handlers: StatusHandlers;

  readonly setSave: (state: SaveState) => void;
  readonly setSyncState: (state: SyncIndicatorState) => void;
  readonly setStorageFull: (full: boolean) => void;
  readonly setAnotherTab: (updated: boolean) => void;
  readonly setStorageAlmostFull: (info: { readonly freeBytes: number } | null) => void;
  readonly setUpdateReady: (ready: boolean) => void;
  readonly setHandlers: (patch: Partial<StatusHandlers>) => void;
  readonly activeBanner: () => ActiveBannerKind;
  readonly reset: () => void;
}

function enqueue(
  queue: readonly QueuedBannerKind[],
  kind: QueuedBannerKind,
): readonly QueuedBannerKind[] {
  return queue.includes(kind) ? queue : [...queue, kind];
}

function dequeue(
  queue: readonly QueuedBannerKind[],
  kind: QueuedBannerKind,
): readonly QueuedBannerKind[] {
  return queue.filter((k) => k !== kind);
}

const INITIAL_DATA = {
  save: 'saved' as SaveState,
  syncState: 'off' as SyncIndicatorState,
  storageFull: false,
  anotherTab: false,
  storageAlmostFull: null as { readonly freeBytes: number } | null,
  updateReady: false,
  bannerQueue: [] as readonly QueuedBannerKind[],
  handlers: {} as StatusHandlers,
};

/**
 * Global status store (`src/app/status/statusStore.ts`, Zustand allowed in `src/app` only per ADR-0002 §2).
 * - Can't save (`save === 'error'`) ALWAYS preempts every other banner; no second 2 s timer is added here.
 * - Other banners (`anotherTab`, `storageAlmostFull`, `updateReady`) display in arrival order.
 * - Per-notebook problems (e.g., Read-only newer schema) NEVER live here (ADR-0004 §14).
 */
export const statusStore = createStore<StatusState>((set, get) => ({
  ...INITIAL_DATA,

  setSave(save) {
    set({ save });
  },

  setSyncState(syncState) {
    set({ syncState });
  },

  setStorageFull(storageFull) {
    set({ storageFull });
  },

  setAnotherTab(anotherTab) {
    set((prev) => ({
      anotherTab,
      bannerQueue: anotherTab
        ? enqueue(prev.bannerQueue, 'anotherTab')
        : dequeue(prev.bannerQueue, 'anotherTab'),
    }));
  },

  setStorageAlmostFull(storageAlmostFull) {
    set((prev) => ({
      storageAlmostFull,
      bannerQueue:
        storageAlmostFull !== null
          ? enqueue(prev.bannerQueue, 'storageAlmostFull')
          : dequeue(prev.bannerQueue, 'storageAlmostFull'),
    }));
  },

  setUpdateReady(updateReady) {
    set((prev) => ({
      updateReady,
      bannerQueue: updateReady
        ? enqueue(prev.bannerQueue, 'updateReady')
        : dequeue(prev.bannerQueue, 'updateReady'),
    }));
  },

  setHandlers(patch) {
    set((prev) => ({
      handlers: { ...prev.handlers, ...patch },
    }));
  },

  activeBanner(): ActiveBannerKind {
    const s = get();
    if (s.save === 'error') {
      return 'cantSave';
    }
    return s.bannerQueue[0] ?? null;
  },

  reset() {
    set({ ...INITIAL_DATA });
  },
}));

export function useStatusStore<T>(selector: (state: StatusState) => T): T {
  return useStore(statusStore, selector);
}

export function resetStatusStore(): void {
  statusStore.getState().reset();
}
