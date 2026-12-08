import * as Y from 'yjs';
import { createEmitter, type Unsubscribe } from '@/lib/emitter';
import type { DocProvider } from './context';
import type { DocId } from './docId';
import { LOCAL_ORIGIN, type OriginRegistry } from './origins';

/**
 * Notebook-wide event-driven undo/redo history (`model/history`, ADR-0003 §7 as amended A4 F1 & F7;
 * ARCHITECTURE §6.2 & §7.3; PRD HIST-1).
 */

export const HISTORY_MAX_DEPTH = 500;
export const HISTORY_MAX_PINNED_DOCS = 24;
export const HISTORY_CAPTURE_TIMEOUT_MS = 500;

export interface HistoryStep {
  readonly docId: DocId;
  readonly count: number;
}

export interface HistoryEntry<M = unknown> {
  readonly steps: readonly HistoryStep[];
  readonly label: string;
  readonly meta: M;
}

export interface HistoryGroup<M = unknown> {
  run<T>(fn: () => T): T;
  end(meta?: M): HistoryEntry<M | undefined> | null;
  cancel(): void;
}

export interface NotebookHistory<M = unknown> {
  attach(id: DocId, doc: Y.Doc): Unsubscribe;
  run<T>(label: string, meta: M, fn: () => T): T;
  undo(): HistoryEntry<M> | null;
  redo(): HistoryEntry<M> | null;
  discardTop(entry: HistoryEntry<M>): boolean;
  readonly top: HistoryEntry<M> | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly busy: boolean;
  subscribe(cb: () => void): Unsubscribe;
  group(label: string): HistoryGroup<M>;
  destroy(): void;
}

export interface CreateNotebookHistoryOptions {
  readonly docs: DocProvider;
  readonly origins: OriginRegistry;
  readonly maxDepth?: number;
  readonly maxPinnedDocs?: number;
  readonly captureTimeout?: number;
}

export class HistoryBusyError extends Error {
  constructor(message = 'NotebookHistory is busy while a history group is open.') {
    super(message);
    this.name = 'HistoryBusyError';
  }
}

interface MutableStep {
  readonly docId: DocId;
  count: number;
}

interface AttachedDocEntry {
  readonly docId: DocId;
  readonly doc: Y.Doc;
  readonly manager: Y.UndoManager;
  readonly detachOrigins: Unsubscribe;
  readonly cleanupListeners: () => void;
  refCount: number;
}

function getScopeForDoc(id: DocId, doc: Y.Doc): Y.Map<unknown>[] {
  if (id.startsWith('pg:')) {
    return [doc.getMap('strokes'), doc.getMap('items')];
  }
  if (id.startsWith('nb:')) {
    return [doc.getMap('pages'), doc.getMap('recordings')];
  }
  if (id === 'lib') {
    return [
      doc.getMap('notebooks'),
      doc.getMap('folders'),
      doc.getMap('tags'),
      // region B9b
      doc.getMap('smartViews'),
      // endregion B9b
    ];
  }
  return [
    doc.getMap('prefs'),
    doc.getMap('presets'),
    doc.getMap('gestures'),
    doc.getMap('palette'),
  ];
}

function appendStep(steps: MutableStep[], docId: DocId): void {
  const last = steps[steps.length - 1];
  if (last?.docId === docId) {
    last.count += 1;
  } else {
    steps.push({ docId, count: 1 });
  }
}

function dropOldestUndoStackItems(manager: Y.UndoManager, count: number): void {
  if (count <= 0 || manager.undoStack.length === 0) {
    return;
  }
  const actual = Math.min(count, manager.undoStack.length);
  const dropped = manager.undoStack.slice(0, actual);
  const kept = manager.undoStack.slice(actual);
  // Release Yjs internal GC `keep` flags on dropped items via `manager.clear(true, false)`,
  // then restore the remaining stack items.
  manager.undoStack = dropped;
  manager.clear(true, false);
  manager.undoStack = kept;
}

function dropNewestRedoStackItems(manager: Y.UndoManager, keepLength: number): void {
  if (manager.redoStack.length <= keepLength) {
    return;
  }
  const kept = manager.redoStack.slice(0, keepLength);
  const dropped = manager.redoStack.slice(keepLength);
  // Release Yjs internal GC `keep` flags on discarded items via `manager.clear(false, true)`,
  // then restore the preserved older redo stack items (B2-fix Nit 9).
  manager.redoStack = dropped;
  manager.clear(false, true);
  manager.redoStack = kept;
}

export function createNotebookHistory<M = unknown>(
  options: CreateNotebookHistoryOptions,
): NotebookHistory<M> {
  const { docs, origins } = options;
  const maxDepth = options.maxDepth ?? HISTORY_MAX_DEPTH;
  const maxPinnedDocs = options.maxPinnedDocs ?? HISTORY_MAX_PINNED_DOCS;
  const captureTimeout = options.captureTimeout ?? HISTORY_CAPTURE_TIMEOUT_MS;

  const events = createEmitter();
  const attached = new Map<DocId, AttachedDocEntry>();
  const pinnedDocs = new Set<DocId>();

  const undoEntries: HistoryEntry<M>[] = [];
  const redoEntries: HistoryEntry<M>[] = [];

  let destroyed = false;
  let applyingUndoOrRedo = false;
  let runDepth = 0;
  let currentRunSteps: MutableStep[] | null = null;

  interface ActiveGroupState {
    readonly label: string;
    readonly steps: MutableStep[];
    settled: boolean;
  }
  let activeGroup: ActiveGroupState | null = null;

  function collectReferencedDocs(): Set<DocId> {
    const needed = new Set<DocId>();
    for (const entry of undoEntries) {
      for (const step of entry.steps) {
        needed.add(step.docId);
      }
    }
    for (const entry of redoEntries) {
      for (const step of entry.steps) {
        needed.add(step.docId);
      }
    }
    if (activeGroup !== null) {
      for (const step of activeGroup.steps) {
        needed.add(step.docId);
      }
    }
    return needed;
  }

  function syncPins(): void {
    if (destroyed) {
      for (const id of [...pinnedDocs]) {
        pinnedDocs.delete(id);
        docs.release(id);
      }
      return;
    }

    const needed = collectReferencedDocs();
    // Retain newly needed docs BEFORE releasing dropped docs so refCounts never dip prematurely.
    for (const id of needed) {
      if (!pinnedDocs.has(id)) {
        docs.retain(id);
        pinnedDocs.add(id);
      }
    }
    for (const id of [...pinnedDocs]) {
      if (!needed.has(id)) {
        pinnedDocs.delete(id);
        const att = attached.get(id);
        if (att?.refCount === 0) {
          att.cleanupListeners();
          att.detachOrigins();
          att.manager.destroy();
          attached.delete(id);
        }
        docs.release(id);
      }
    }
  }

  function stopCapturingAll(exceptDocId?: DocId): void {
    for (const [id, entry] of attached) {
      if (id !== exceptDocId) {
        entry.manager.stopCapturing();
      }
    }
  }

  function clearAllRedoStacks(): void {
    redoEntries.length = 0;
    for (const entry of attached.values()) {
      entry.manager.clear(false, true);
    }
  }

  function clearAllStacks(): void {
    const hadAny = undoEntries.length > 0 || redoEntries.length > 0 || pinnedDocs.size > 0;
    undoEntries.length = 0;
    redoEntries.length = 0;
    for (const entry of attached.values()) {
      entry.manager.clear(true, true);
    }
    syncPins();
    if (hadAny) {
      events.emit();
    }
  }

  function hasReadOnlyReferencedOrAttachedDoc(): boolean {
    for (const id of attached.keys()) {
      if (docs.isReadOnly(id)) {
        return true;
      }
    }
    for (const id of pinnedDocs) {
      if (docs.isReadOnly(id)) {
        return true;
      }
    }
    return false;
  }

  function checkAndClearIfReadOnly(): boolean {
    if (hasReadOnlyReferencedOrAttachedDoc()) {
      clearAllStacks();
      return true;
    }
    return false;
  }

  function distinctUndoDocCount(): number {
    const set = new Set<DocId>();
    for (const entry of undoEntries) {
      for (const step of entry.steps) {
        set.add(step.docId);
      }
    }
    return set.size;
  }

  function dropOldestEntry(): void {
    const oldest = undoEntries.shift();
    if (oldest === undefined) {
      return;
    }
    for (const step of oldest.steps) {
      const att = attached.get(step.docId);
      if (att !== undefined) {
        dropOldestUndoStackItems(att.manager, step.count);
      }
    }
  }

  function commitEntry(
    rawSteps: readonly MutableStep[],
    label: string,
    meta: M,
  ): HistoryEntry<M> | null {
    if (rawSteps.length === 0) {
      return null;
    }

    const entryDocSet = new Set<DocId>();
    for (const step of rawSteps) {
      entryDocSet.add(step.docId);
    }

    // Coordinator ruling (B2 §3): an entry alone spanning > 24 docs is applied, not recorded, and clears the stacks.
    if (entryDocSet.size > maxPinnedDocs) {
      clearAllStacks();
      return null;
    }

    if (checkAndClearIfReadOnly()) {
      return null;
    }

    const frozenSteps: HistoryStep[] = rawSteps.map((s) => ({ docId: s.docId, count: s.count }));
    const entry: HistoryEntry<M> = {
      steps: frozenSteps,
      label,
      meta,
    };

    clearAllRedoStacks();
    undoEntries.push(entry);

    // Enforce <= 24 pinned docs and depth <= 500 by dropping oldest entries & their StackItems.
    while (undoEntries.length > maxDepth || distinctUndoDocCount() > maxPinnedDocs) {
      dropOldestEntry();
    }

    syncPins();
    events.emit();
    return entry;
  }

  function assertNotBusy(): void {
    if (activeGroup !== null) {
      throw new HistoryBusyError();
    }
  }

  return {
    attach(id: DocId, doc: Y.Doc): Unsubscribe {
      if (destroyed) {
        return () => {
          /* destroyed */
        };
      }

      const existing = attached.get(id);
      if (existing?.doc === doc) {
        existing.refCount += 1;
        if (docs.isReadOnly(id)) {
          clearAllStacks();
        }
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          existing.refCount = Math.max(0, existing.refCount - 1);
        };
      }

      if (existing !== undefined) {
        existing.cleanupListeners();
        existing.detachOrigins();
        existing.manager.destroy();
        attached.delete(id);
      }

      const scope = getScopeForDoc(id, doc);
      const manager = new Y.UndoManager(scope, {
        captureTimeout,
        trackedOrigins: new Set<unknown>([LOCAL_ORIGIN]),
      });
      const detachOrigins = origins.attach(manager);

      const onStackItemAdded = (event: { readonly type: 'undo' | 'redo' }): void => {
        if (
          destroyed ||
          applyingUndoOrRedo ||
          manager.undoing ||
          manager.redoing ||
          event.type !== 'undo'
        ) {
          return;
        }

        if (checkAndClearIfReadOnly()) {
          return;
        }

        clearAllRedoStacks();

        if (currentRunSteps !== null) {
          appendStep(currentRunSteps, id);
          return;
        }

        if (activeGroup !== null) {
          appendStep(activeGroup.steps, id);
          syncPins();
          return;
        }

        // Unwrapped text-origin addition outside `run()` / `group()`: push a one-step entry.
        stopCapturingAll(id);
        commitEntry([{ docId: id, count: 1 }], '', undefined as M);
      };

      const onStackItemUpdated = (event: { readonly type: 'undo' | 'redo' }): void => {
        if (
          destroyed ||
          applyingUndoOrRedo ||
          manager.undoing ||
          manager.redoing ||
          event.type !== 'undo'
        ) {
          return;
        }
        if (checkAndClearIfReadOnly()) {
          return;
        }
        clearAllRedoStacks();
        syncPins();
        events.emit();
      };

      const onAfterDocTx = (): void => {
        if (!destroyed && docs.isReadOnly(id)) {
          clearAllStacks();
        }
      };

      manager.on('stack-item-added', onStackItemAdded);
      manager.on('stack-item-updated', onStackItemUpdated);
      doc.on('afterTransaction', onAfterDocTx);

      const cleanupListeners = (): void => {
        manager.off('stack-item-added', onStackItemAdded);
        manager.off('stack-item-updated', onStackItemUpdated);
        doc.off('afterTransaction', onAfterDocTx);
      };

      const entry: AttachedDocEntry = {
        docId: id,
        doc,
        manager,
        detachOrigins,
        cleanupListeners,
        refCount: 1,
      };
      attached.set(id, entry);

      if (docs.isReadOnly(id)) {
        clearAllStacks();
      }

      let active = true;
      return () => {
        if (!active) return;
        active = false;
        entry.refCount = Math.max(0, entry.refCount - 1);
        // Keep the UndoManager attached while history still pins `id` so cross-page undo works
        // even after the viewport unmounts distant pages (ARCHITECTURE §7.2).
        if (entry.refCount === 0 && !pinnedDocs.has(id) && attached.get(id) === entry) {
          cleanupListeners();
          detachOrigins();
          manager.destroy();
          attached.delete(id);
        }
      };
    },

    run<T>(label: string, meta: M, fn: () => T): T {
      assertNotBusy();
      if (destroyed) {
        return fn();
      }

      if (runDepth > 0) {
        // Nested runs join the enclosing `run()` entry (B2 §3).
        runDepth += 1;
        try {
          return fn();
        } finally {
          runDepth -= 1;
        }
      }

      stopCapturingAll();
      const steps: MutableStep[] = [];
      currentRunSteps = steps;
      runDepth = 1;

      try {
        return fn();
      } finally {
        runDepth = 0;
        currentRunSteps = null;
        stopCapturingAll();
        if (steps.length > 0) {
          commitEntry(steps, label, meta);
        }
      }
    },

    undo(): HistoryEntry<M> | null {
      assertNotBusy();
      if (destroyed || checkAndClearIfReadOnly()) {
        return null;
      }
      const entry = undoEntries.pop();
      if (entry === undefined) {
        return null;
      }

      stopCapturingAll();
      applyingUndoOrRedo = true;
      try {
        for (let i = entry.steps.length - 1; i >= 0; i--) {
          const step = entry.steps[i];
          if (step === undefined) continue;
          const att = attached.get(step.docId);
          if (att !== undefined) {
            for (let c = 0; c < step.count; c++) {
              att.manager.undo();
            }
          }
        }
      } finally {
        applyingUndoOrRedo = false;
        stopCapturingAll();
      }

      if (checkAndClearIfReadOnly()) {
        return null;
      }

      redoEntries.push(entry);
      syncPins();
      events.emit();
      return entry;
    },

    redo(): HistoryEntry<M> | null {
      assertNotBusy();
      if (destroyed || checkAndClearIfReadOnly()) {
        return null;
      }
      const entry = redoEntries.pop();
      if (entry === undefined) {
        return null;
      }

      stopCapturingAll();
      applyingUndoOrRedo = true;
      try {
        for (const step of entry.steps) {
          const att = attached.get(step.docId);
          if (att !== undefined) {
            for (let c = 0; c < step.count; c++) {
              att.manager.redo();
            }
          }
        }
      } finally {
        applyingUndoOrRedo = false;
        stopCapturingAll();
      }

      if (checkAndClearIfReadOnly()) {
        return null;
      }

      undoEntries.push(entry);
      syncPins();
      events.emit();
      return entry;
    },

    discardTop(entry: HistoryEntry<M>): boolean {
      assertNotBusy();
      if (destroyed || checkAndClearIfReadOnly()) {
        return false;
      }
      const newest = undoEntries[undoEntries.length - 1];
      if (newest === undefined || newest !== entry) {
        return false;
      }
      undoEntries.pop();

      const redoLengthsBefore = new Map<Y.UndoManager, number>();
      for (const step of entry.steps) {
        const att = attached.get(step.docId);
        if (att !== undefined && !redoLengthsBefore.has(att.manager)) {
          redoLengthsBefore.set(att.manager, att.manager.redoStack.length);
        }
      }

      stopCapturingAll();
      applyingUndoOrRedo = true;
      try {
        for (let i = entry.steps.length - 1; i >= 0; i--) {
          const step = entry.steps[i];
          if (step === undefined) continue;
          const att = attached.get(step.docId);
          if (att !== undefined) {
            for (let c = 0; c < step.count; c++) {
              att.manager.undo();
            }
          }
        }
      } finally {
        applyingUndoOrRedo = false;
        stopCapturingAll();
      }

      for (const [manager, lenBefore] of redoLengthsBefore) {
        dropNewestRedoStackItems(manager, lenBefore);
      }

      if (checkAndClearIfReadOnly()) {
        return false;
      }

      syncPins();
      events.emit();
      return true;
    },

    get top(): HistoryEntry<M> | null {
      if (destroyed || hasReadOnlyReferencedOrAttachedDoc()) {
        return null;
      }
      return undoEntries[undoEntries.length - 1] ?? null;
    },

    get canUndo(): boolean {
      if (destroyed || activeGroup !== null) {
        return false;
      }
      if (hasReadOnlyReferencedOrAttachedDoc()) {
        return false;
      }
      return undoEntries.length > 0;
    },

    get canRedo(): boolean {
      if (destroyed || activeGroup !== null) {
        return false;
      }
      if (hasReadOnlyReferencedOrAttachedDoc()) {
        return false;
      }
      return redoEntries.length > 0;
    },

    get busy(): boolean {
      return activeGroup !== null;
    },

    subscribe(cb: () => void): Unsubscribe {
      return events.subscribe(cb);
    },

    group(label: string): HistoryGroup<M> {
      assertNotBusy();
      if (runDepth > 0) {
        throw new HistoryBusyError('Cannot start a history group inside history.run().');
      }

      stopCapturingAll();
      const groupState: ActiveGroupState = {
        label,
        steps: [],
        settled: false,
      };
      activeGroup = groupState;
      events.emit();

      return {
        run<T>(fn: () => T): T {
          if (groupState.settled || activeGroup !== groupState) {
            throw new Error('History group has already ended or been cancelled.');
          }
          stopCapturingAll();
          try {
            return fn();
          } finally {
            stopCapturingAll();
            syncPins();
          }
        },

        end(meta?: M): HistoryEntry<M | undefined> | null {
          if (groupState.settled) {
            return null;
          }
          groupState.settled = true;
          activeGroup = null;
          stopCapturingAll();

          if (groupState.steps.length === 0) {
            syncPins();
            events.emit();
            return null;
          }

          const committed = commitEntry(groupState.steps, groupState.label, meta as M);
          if (committed === null) {
            // `commitEntry` may have cleared stacks or been no-op; still notify busy=false!
            events.emit();
            return null;
          }
          return committed;
        },

        cancel(): void {
          if (groupState.settled) {
            return;
          }
          groupState.settled = true;
          activeGroup = null;
          stopCapturingAll();

          applyingUndoOrRedo = true;
          try {
            for (let i = groupState.steps.length - 1; i >= 0; i--) {
              const step = groupState.steps[i];
              if (step === undefined) continue;
              const att = attached.get(step.docId);
              if (att !== undefined) {
                for (let c = 0; c < step.count; c++) {
                  att.manager.undo();
                }
              }
            }
          } finally {
            applyingUndoOrRedo = false;
            stopCapturingAll();
          }

          clearAllRedoStacks();
          syncPins();
          events.emit();
        },
      };
    },

    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      activeGroup = null;
      currentRunSteps = null;
      undoEntries.length = 0;
      redoEntries.length = 0;

      for (const entry of attached.values()) {
        entry.cleanupListeners();
        entry.detachOrigins();
        entry.manager.destroy();
      }
      attached.clear();

      for (const id of [...pinnedDocs]) {
        pinnedDocs.delete(id);
        docs.release(id);
      }

      events.clear();
    },
  };
}
