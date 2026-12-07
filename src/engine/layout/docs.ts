/**
 * Page document lifecycle (ARCH §7.2; B1b item 4). The engine says which pages it wants open (visible ± 6); this
 * module opens their `pg:` documents through the `DocProvider`, attaches each to the notebook history, builds the
 * `PageAccessor` and releases documents that leave the window. `NotebookHistory` pins documents its undo stack still
 * references, and the `DocProvider` keeps documents with queued writes, so a plain `release` here never loses a write.
 * A page that never had content opens as an empty document; `ensureMeta` runs with its first write.
 */
import type * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';
import {
  pageDocId,
  pageOf,
  type DocProvider,
  type ModelContext,
  type NotebookHistory,
  type PageAccessor,
} from '@/model';

export interface PageDocsDeps {
  readonly docs: DocProvider;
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

export function createPageDocs(deps: PageDocsDeps): PageDocs {
  const entries = new Map<string, Entry>();
  let destroyed = false;
  let closing: Promise<void> | undefined;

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
        // The page renders its background only; it is retried when it comes back into the window.
        console.error(`[engine] could not open page ${pageId}`, err);
        entry.failed = true;
        if (entries.get(pageId) === entry) entries.delete(pageId);
        return null;
      },
    );
    entries.set(pageId, entry);
    return entry;
  }

  return {
    setWanted(pageIds) {
      if (destroyed) return;
      const wanted = new Set(pageIds);
      for (const [pageId, entry] of [...entries]) {
        if (wanted.has(pageId)) continue;
        entry.wanted = false;
        if (entry.doc !== null) close(pageId, entry);
      }
      for (const pageId of wanted) {
        const entry = entries.get(pageId);
        if (entry === undefined) open(pageId);
        else entry.wanted = true;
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
    destroy() {
      if (closing !== undefined) return closing;
      destroyed = true;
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
