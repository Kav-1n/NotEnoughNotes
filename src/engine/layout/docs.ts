/**
 * Page document lifecycle (ARCH §7.2; B1b item 4). The engine says which pages it wants open (visible ± 6); this
 * module opens their `pg:` documents through the `DocProvider`, attaches each to the notebook history, builds the
 * `PageAccessor` and releases documents that leave the window. `NotebookHistory` pins documents its undo stack still
 * references, and the `DocProvider` keeps documents with queued writes, so a plain `release` here never loses a write.
 * A page that never had content opens as an empty document; `ensureMeta` runs with its first write.
 *
 * A failed open retries with a bound (B1b-fix ruling 8): up to `OPEN_ATTEMPTS` opens with a doubling backoff while
 * the page stays wanted. `retry` starts a new round at once (the engine calls it when a drawing contact lands on the
 * page or the page becomes current again), and a page that leaves the window and comes back opens afresh.
 */
import type * as Y from 'yjs';
import { scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import {
  pageDocId,
  pageOf,
  type DocProvider,
  type ModelContext,
  type NotebookHistory,
  type PageAccessor,
} from '@/model';
import type { PageHold } from '../types';

/** Opens per round for a page whose open fails: the first one and two retries. */
export const OPEN_ATTEMPTS = 3;
/** Wait before the first retry of a failed open; it doubles for each later retry. */
export const OPEN_RETRY_MS = 1000;

export interface PageDocsDeps {
  readonly docs: DocProvider;
  /** Its `clock` times the retries. */
  readonly model: ModelContext;
  readonly history: Pick<NotebookHistory, 'attach'>;
  /** A page document finished opening (and is still wanted). */
  onOpened(pageId: string, accessor: PageAccessor): void;
  /** A page document is about to be released. */
  onClosing(pageId: string): void;
}

export interface PageDocs {
  /** The pages that should be open; others are released. */
  setWanted(pageIds: Iterable<string>): void;
  get(pageId: string): PageAccessor | null;
  /** Resolves with the accessor once open (`null` if the open failed or the page stopped being wanted). */
  opened(pageId: string): Promise<PageAccessor | null>;
  isReadOnly(pageId: string): boolean;
  openIds(): string[];
  /**
   * Opens a wanted page whose last open failed now, and starts a new round of retries. Returns `false` (and does
   * nothing) when the page is open, opening, unwanted or never failed.
   */
  retry(pageId: string): boolean;
  /**
   * Keeps a page open (and attached to history) until released, wherever the window is (B3s-fix ruling 1). Holds are
   * counted per page; `ready` resolves once the page is open, `null` when the open failed or after `destroy`.
   */
  hold(pageId: string): PageHold;
  destroy(): Promise<void>;
}

interface Entry {
  wanted: boolean;
  doc: Y.Doc | null;
  accessor: PageAccessor | null;
  detach: Unsubscribe | null;
  failed: boolean;
  ready: Promise<PageAccessor | null>;
}

/** A wanted page whose last open failed. */
interface Failure {
  /** Failed opens in this round. */
  attempts: number;
  /** The pending backoff retry. */
  cancel: TimerCancel | null;
}

export function createPageDocs(deps: PageDocsDeps): PageDocs {
  const entries = new Map<string, Entry>();
  const failures = new Map<string, Failure>();
  let wanted = new Set<string>();
  const holds = new Map<string, number>();
  let destroyed = false;
  let closing: Promise<void> | undefined;

  function forget(pageId: string): void {
    failures.get(pageId)?.cancel?.();
    failures.delete(pageId);
  }

  /** Counts a failed open of a still-wanted page and schedules the next retry while the round has attempts left. */
  function noteFailure(pageId: string): void {
    let failure = failures.get(pageId);
    if (failure === undefined) {
      failure = { attempts: 0, cancel: null };
      failures.set(pageId, failure);
    }
    failure.attempts += 1;
    if (failure.attempts >= OPEN_ATTEMPTS) return;
    const current = failure;
    current.cancel = scheduleClockTimer(
      deps.model.clock,
      OPEN_RETRY_MS * 2 ** (current.attempts - 1),
      () => {
        current.cancel = null;
        if (destroyed || failures.get(pageId) !== current) return;
        if (wanted.has(pageId) && !entries.has(pageId)) open(pageId);
      },
    );
  }

  function close(pageId: string, entry: Entry): void {
    entries.delete(pageId);
    if (entry.accessor !== null) {
      try {
        deps.onClosing(pageId);
      } catch (err) {
        console.error('[engine] page close handler failed', err);
      }
    }
    entry.detach?.();
    entry.detach = null;
    entry.accessor = null;
    if (entry.doc !== null) {
      entry.doc = null;
      deps.docs.release(pageDocId(pageId));
    }
  }

  function open(pageId: string): Entry {
    const id = pageDocId(pageId);
    const entry: Entry = {
      wanted: true,
      doc: null,
      accessor: null,
      detach: null,
      failed: false,
      ready: Promise.resolve(null),
    };
    entry.ready = deps.docs.open(id).then(
      (doc) => {
        if (destroyed || !entry.wanted) {
          // Unwanted while opening: balance the open now.
          if (entries.get(pageId) === entry) entries.delete(pageId);
          deps.docs.release(id);
          return null;
        }
        forget(pageId);
        entry.doc = doc;
        entry.detach = deps.history.attach(id, doc);
        entry.accessor = pageOf(doc, deps.model);
        try {
          deps.onOpened(pageId, entry.accessor);
        } catch (err) {
          console.error('[engine] page open handler failed', err);
        }
        return entry.accessor;
      },
      (err: unknown) => {
        // The page renders its background only until a retry opens it.
        console.error(`[engine] could not open page ${pageId}`, err);
        entry.failed = true;
        if (entries.get(pageId) === entry) entries.delete(pageId);
        if (!destroyed && entry.wanted) noteFailure(pageId);
        return null;
      },
    );
    entries.set(pageId, entry);
    return entry;
  }

  return {
    setWanted(pageIds) {
      if (destroyed) return;
      wanted = new Set(pageIds);
      for (const [pageId, entry] of [...entries]) {
        if (wanted.has(pageId) || holds.has(pageId)) continue;
        entry.wanted = false;
        if (entry.doc !== null) close(pageId, entry);
      }
      // A failed page that left the window opens afresh when it comes back.
      for (const pageId of [...failures.keys()]) if (!wanted.has(pageId)) forget(pageId);
      for (const pageId of wanted) {
        const entry = entries.get(pageId);
        if (entry !== undefined) entry.wanted = true;
        else if (!failures.has(pageId)) open(pageId);
      }
    },
    get(pageId) {
      return entries.get(pageId)?.accessor ?? null;
    },
    opened(pageId) {
      return entries.get(pageId)?.ready ?? Promise.resolve(null);
    },
    isReadOnly(pageId) {
      return deps.docs.isReadOnly(pageDocId(pageId));
    },
    openIds() {
      return [...entries].filter(([, e]) => e.accessor !== null).map(([id]) => id);
    },
    retry(pageId) {
      const failure = failures.get(pageId);
      if (destroyed || failure === undefined || !wanted.has(pageId) || entries.has(pageId)) {
        return false;
      }
      failure.cancel?.();
      failure.cancel = null;
      failure.attempts = 0;
      open(pageId);
      return true;
    },
    hold(pageId) {
      if (destroyed) return { ready: Promise.resolve(null), release: () => undefined };
      holds.set(pageId, (holds.get(pageId) ?? 0) + 1);
      let entry = entries.get(pageId);
      if (entry === undefined) {
        forget(pageId);
        entry = open(pageId);
      }
      entry.wanted = true;
      let released = false;
      return {
        ready: entry.ready,
        release() {
          if (released) return;
          released = true;
          const left = (holds.get(pageId) ?? 1) - 1;
          if (left > 0) {
            holds.set(pageId, left);
            return;
          }
          holds.delete(pageId);
          if (destroyed || wanted.has(pageId)) return;
          const current = entries.get(pageId);
          if (current === undefined) return;
          current.wanted = false;
          if (current.doc !== null) close(pageId, current);
        },
      };
    },
    destroy() {
      if (closing !== undefined) return closing;
      destroyed = true;
      for (const pageId of [...failures.keys()]) forget(pageId);
      const pending: Promise<PageAccessor | null>[] = [];
      for (const [pageId, entry] of [...entries]) {
        entry.wanted = false;
        if (entry.doc === null) pending.push(entry.ready);
        else close(pageId, entry);
      }
      entries.clear();
      // The pending open callbacks balance their own references when they resolve.
      closing = Promise.allSettled(pending).then(() => undefined);
      return closing;
    },
  };
}
