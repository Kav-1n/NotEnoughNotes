/**
 * History wiring (B1b item 12; ARCH §6.2, §7.3). The engine owns one `NotebookHistory<HistoryMeta>` per notebook.
 * Every engine write runs in `history.run(label, meta)` with meta {pageId, camera, selection} (`write`); a
 * `HistoryBusyError` (a group is open) means "input ignored for that contact" and never throws. `undo()`/`redo()`
 * restore the entry's meta (camera, selection), scroll its page into view and announce the label once. The `history`
 * topic snapshot is immutable and reference-stable while `canUndo`/`canRedo`/`busy` are unchanged.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';
import { HistoryBusyError, type HistoryEntry, type NotebookHistory } from '@/model';
import type { EngineStrings, HistoryMeta, HistorySnapshot } from '../types';

export interface EngineHistoryOptions {
  readonly history: NotebookHistory<HistoryMeta>;
  readonly strings: EngineStrings;
  announce(message: string): void;
  /** Current meta for a write on `pageId`. */
  meta(pageId: string | null): HistoryMeta;
  /** Restores an undone/redone entry's camera and selection and brings its page into view. */
  restore(meta: HistoryMeta): void;
  /** The `history` topic changed. */
  onChange(): void;
  /** False while writes are refused (read-only, D4). */
  writable(): boolean;
}

export interface EngineHistory {
  snapshot(): HistorySnapshot;
  /**
   * Runs `fn` inside `history.run(label, meta(pageId))`. Returns `{ value }`, or `null` when history is busy (the
   * contact's input is ignored) or the notebook is read-only. Other errors propagate.
   */
  write<T>(pageId: string | null, label: string, fn: () => T): { readonly value: T } | null;
  undo(): HistoryEntry<HistoryMeta> | null;
  redo(): HistoryEntry<HistoryMeta> | null;
  destroy(): void;
}

function sameSnapshot(a: HistorySnapshot, b: HistorySnapshot): boolean {
  return a.canUndo === b.canUndo && a.canRedo === b.canRedo && a.busy === b.busy;
}

export function createEngineHistory(options: EngineHistoryOptions): EngineHistory {
  const { history } = options;
  let destroyed = false;
  let snap: HistorySnapshot = read();

  function read(): HistorySnapshot {
    return Object.freeze({
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      busy: history.busy,
    });
  }

  function refresh(): void {
    if (destroyed) return;
    const next = read();
    if (sameSnapshot(next, snap)) return;
    snap = next;
    options.onChange();
  }

  const unsub: Unsubscribe = history.subscribe(refresh);

  function apply(entry: HistoryEntry<HistoryMeta> | null, announce: (label: string) => string) {
    if (entry === null) return null;
    try {
      options.restore(entry.meta);
    } catch (error) {
      console.error('[engine] history restore failed', error);
    }
    options.announce(announce(entry.label));
    refresh();
    return entry;
  }

  return {
    snapshot: () => snap,
    write(pageId, label, fn) {
      if (destroyed || !options.writable()) return null;
      if (history.busy) return null;
      try {
        const value = history.run(label, options.meta(pageId), fn);
        return { value };
      } catch (error) {
        if (error instanceof HistoryBusyError) return null;
        throw error;
      } finally {
        refresh();
      }
    },
    undo() {
      if (destroyed || !options.writable() || history.busy || !history.canUndo) return null;
      return apply(history.undo(), (l) => options.strings.undoAnnounce(l));
    },
    redo() {
      if (destroyed || !options.writable() || history.busy || !history.canRedo) return null;
      return apply(history.redo(), (l) => options.strings.redoAnnounce(l));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      unsub();
    },
  };
}
