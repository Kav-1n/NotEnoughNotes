/**
 * History wiring (B1b item 12; ARCH §6.2, §7.3). The engine owns one `NotebookHistory<HistoryMeta>` per notebook.
 * Every engine write runs in `history.run(label, meta)` with meta {pageId, camera, selection} (`write`); a
 * `HistoryBusyError` (a group is open) means "input ignored for that contact" and never throws. `undo()`/`redo()`
 * restore the entry's target (`historyTarget`: its page and selection; the engine brings the page into view without
 * changing zoom) and announce the label once (an unlabeled typing entry announces `strings.historyTyping`). The
 * `history` topic snapshot is immutable and reference-stable while `canUndo`/`canRedo`/`busy` are unchanged.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';
import { HistoryBusyError, parseDocId, type HistoryEntry, type NotebookHistory } from '@/model';
import type { EngineStrings, HistoryMeta, HistorySnapshot } from '../types';

export interface EngineHistoryOptions {
  readonly history: NotebookHistory<HistoryMeta>;
  readonly strings: EngineStrings;
  announce(message: string): void;
  /** Current meta for a write on `pageId`. */
  meta(pageId: string | null): HistoryMeta;
  /**
   * Restores an undone/redone entry's selection and brings its page into view, never changing zoom or `fitWidth`
   * (ADR-0003 §7, ARCH §7.3). Receives the normalized `historyTarget(entry)`.
   */
  restore(target: HistoryMeta): void;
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

/**
 * The restore target of an entry (B1b-fix ruling 6.1). Entries pushed outside `run()` (B5's text typing) carry
 * `meta === undefined`: their page is then the first page doc among the entry's steps (`pg:<id>`), and their
 * selection is `null`.
 */
export function historyTarget(entry: HistoryEntry<HistoryMeta | undefined>): HistoryMeta {
  const meta = entry.meta;
  let pageId = meta?.pageId ?? null;
  if (pageId === null) {
    for (const step of entry.steps) {
      const parsed = parseDocId(step.docId);
      if (parsed?.kind === 'pg') {
        pageId = parsed.id;
        break;
      }
    }
  }
  return { pageId, camera: meta?.camera ?? null, selection: meta?.selection ?? null };
}

/**
 * The `history` handed out by the engine (`engine.history`, `ToolContext`, the installs' envs and the extension
 * contexts; B1b-fix ruling 6.4). It keeps the `NotebookHistory` type, but `undo()` and `redo()` go through
 * `routed` (the `EngineHistory`), so every caller gets the selection restore, the scroll and the announcement.
 */
export function routeHistory(
  history: NotebookHistory<HistoryMeta>,
  routed: Pick<EngineHistory, 'undo' | 'redo'>,
): NotebookHistory<HistoryMeta> {
  return {
    attach: (id, doc) => history.attach(id, doc),
    run<T>(label: string, meta: HistoryMeta, fn: () => T): T {
      return history.run(label, meta, fn);
    },
    undo: () => routed.undo(),
    redo: () => routed.redo(),
    discardTop: (entry) => history.discardTop(entry),
    get top() {
      return history.top;
    },
    get canUndo() {
      return history.canUndo;
    },
    get canRedo() {
      return history.canRedo;
    },
    get busy() {
      return history.busy;
    },
    subscribe: (cb) => history.subscribe(cb),
    group: (label) => history.group(label),
    destroy: () => {
      history.destroy();
    },
  };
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
      // `meta` is `undefined` at runtime for entries pushed outside `run()` (typing); `historyTarget` handles it.
      options.restore(historyTarget(entry));
    } catch (error) {
      console.error('[engine] history restore failed', error);
    }
    const label = entry.label.trim();
    options.announce(announce(label === '' ? options.strings.historyTyping : label));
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
