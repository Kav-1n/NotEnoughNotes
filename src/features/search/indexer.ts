/**
 * Index triggers, ordering and persistence (B10 item 4; ARCH §4, §7.9, §7.11). Commits (`subscribeCommitted`: local,
 * other-tab and remote) and `nen-derived` messages mark pages dirty; 2 s after a page's last change it re-extracts in
 * an `indexing` slice, one page per slice, never during contact (E4), the open notebook first. The first pass waits
 * for `docStore.recovered()`. Records load per notebook: a usable one with the same `modified` map answers at once and
 * only unextracted pages rebuild; any other rebuilds in the background. Only the lock holder writes records.
 *
 * Every step runs from one sequential pump, so jobs never interleave; a backend reset (worker crash) bumps the
 * generation and every notebook loads again.
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import {
  notebookDocId,
  notebookOf,
  parseDocId,
  type LibraryAccessor,
  type ModelContext,
  type PdfPageRef,
} from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import {
  INDEX_CHANGED_COALESCE_MS,
  INDEX_DEBOUNCE_MS,
  INDEX_VERSION,
  PERSIST_INTERVAL_MS,
} from './constants';
import type { SearchConnection } from './connection';
import {
  deleteRecords,
  parseRecord,
  readRecord,
  sameModified,
  writeRecord,
  type IndexLock,
} from './persist';
import { extractPage, type RunInSlice } from './sources';
import type { NotebookMetaInput, SearchStatus } from './types';

/** The part of `BroadcastChannel` the indexer listens and posts on. */
export interface DerivedChannelLike {
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  postMessage?(message: unknown): void;
}

/** Posted on `nen-derived` when this tab removed the handwriting model: other tabs drop their handwriting text. */
export const HWR_CLEARED_MESSAGE = { type: 'hwrCleared' } as const;

/** `clearHandwriting()` could not delete the stored records: they still hold handwriting text. */
export const HWR_CLEAR_FAILED = 'search: handwriting not cleared';

interface ClearWaiter {
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

export interface SessionLike {
  readonly currentNotebookId: string | null;
  subscribe(listener: () => void): Unsubscribe;
}

export interface IndexerDeps {
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'subscribeCommitted' | 'recovered'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
  readonly library: { readonly accessor: LibraryAccessor };
  readonly session: SessionLike;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly clock: Clock;
  readonly connection: SearchConnection;
  readonly lock: Pick<IndexLock, 'held' | 'subscribe'>;
  readonly derived?: DerivedChannelLike | null | undefined;
  readonly debounceMs?: number;
  readonly persistIntervalMs?: number;
}

export interface Indexer {
  start(): void;
  status(): SearchStatus;
  subscribe(listener: () => void): Unsubscribe;
  /** Fires (coalesced) after the index changed. */
  subscribeIndex(listener: () => void): Unsubscribe;
  /** The backend lost its state (worker crash): every notebook loads again. */
  reset(): void;
  /** Drops all handwriting text and deletes every record; rejects when that failed (nothing reports it cleared). */
  clearHandwriting(): Promise<void>;
  /** Writes every clean, changed notebook now (holder only; `pagehide`, hidden, tests). */
  flush(): Promise<void>;
  dispose(): void;
}

interface NotebookState {
  readonly id: string;
  title: string;
  tags: string[];
  pages: string[];
  pdf: Map<string, PdfPageRef>;
  /** Due time of a page-list read; `null` when none is queued. */
  listDueAt: number | null;
  /** The backend holds this notebook (record loaded or meta sent). */
  loaded: boolean;
  /** The backend holds changes the stored record lacks. */
  unsaved: boolean;
  /** `modified` the backend content reflects when no extraction ran since the last load or write. */
  baseModified: Record<string, number> | null;
  /** `modified` read before the first extraction since the notebook was last written (the conservative value). */
  batchModified: Record<string, number> | null;
}

const blobKey = (pdf: PdfPageRef): string => `${pdf.blob}:${String(pdf.pageIndex)}`;

function samePdf(a: PdfPageRef | undefined, b: PdfPageRef | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.blob === b.blob && a.pageIndex === b.pageIndex;
}

export function createIndexer(deps: IndexerDeps): Indexer {
  const debounceMs = deps.debounceMs ?? INDEX_DEBOUNCE_MS;
  const persistIntervalMs = deps.persistIntervalMs ?? PERSIST_INTERVAL_MS;
  const accessor = deps.library.accessor;
  const notebooks = new Map<string, NotebookState>();
  const pageOwner = new Map<string, string>();
  const blobPages = new Map<string, Set<string>>();
  /** Dirty pages and the time each becomes due. */
  const dirty = new Map<string, number>();
  const statusListeners = new Set<() => void>();
  const indexListeners = new Set<() => void>();
  const offs: Unsubscribe[] = [];

  let started = false;
  let ready = false;
  let disposed = false;
  let running = false;
  /** The job the pump is awaiting: an index job keeps `indexing` true while it runs. */
  let activeJob: 'index' | 'persist' | null = null;
  let generation = 0;
  let libraryDueAt: number | null = null;
  let libraryListed = false;
  let persistDueAt: number | null = null;
  let inFlight: { pageId: string; notebookId: string } | null = null;
  let timer: TimerCancel | null = null;
  let timerAt = Infinity;
  let indexTimer: TimerCancel | null = null;
  /** The status snapshot: the same object until a value changes (React's `useSyncExternalStore` needs that). */
  let snapshot: SearchStatus = { indexing: false, pendingPages: 0 };
  /** The snapshot listeners last heard about. */
  let lastStatus = snapshot;
  /** Handwriting text to drop: `'all'` also deletes every record (this tab removed the model). */
  let clearHwr: 'local' | 'all' | null = null;
  const clearWaiters: ClearWaiter[] = [];

  const now = (): number => deps.clock.now();

  const runInSlice: RunInSlice = <T>(fn: () => T): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      deps.scheduler
        .enqueue({
          lane: 'indexing',
          label: 'search',
          run: () => {
            try {
              resolve(fn());
            } catch (error: unknown) {
              reject(error instanceof Error ? error : new Error(String(error)));
            }
            return false;
          },
        })
        .catch(reject);
    });

  // -------------------------------------------------------------------------------------------------------------
  // Status and notifications.

  function computeStatus(): SearchStatus {
    let listQueued = false;
    for (const state of notebooks.values()) if (state.listDueAt !== null) listQueued = true;
    const pendingPages = dirty.size + (inFlight !== null ? 1 : 0);
    const indexing =
      started &&
      !disposed &&
      (!ready || activeJob === 'index' || libraryDueAt !== null || listQueued || pendingPages > 0);
    return { indexing, pendingPages };
  }

  function currentStatus(): SearchStatus {
    const next = computeStatus();
    if (next.indexing !== snapshot.indexing || next.pendingPages !== snapshot.pendingPages) {
      snapshot = next;
    }
    return snapshot;
  }

  function emitStatus(): void {
    const next = currentStatus();
    if (next === lastStatus) return;
    lastStatus = next;
    for (const listener of [...statusListeners]) listener();
  }

  function indexChanged(): void {
    if (indexTimer !== null || disposed) return;
    indexTimer = scheduleClockTimer(deps.clock, INDEX_CHANGED_COALESCE_MS, () => {
      indexTimer = null;
      for (const listener of [...indexListeners]) listener();
    });
  }

  function markUnsaved(state: NotebookState): void {
    state.unsaved = true;
    persistDueAt ??= now() + persistIntervalMs;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Triggers.

  function markDirty(pageId: string, dueAt: number): void {
    const owner = pageOwner.get(pageId);
    if (owner === undefined || notebooks.get(owner)?.loaded !== true) return;
    dirty.set(pageId, dueAt);
  }

  function queueList(notebookId: string, dueAt: number): void {
    const state = notebooks.get(notebookId);
    if (state === undefined) return;
    state.listDueAt = state.listDueAt === null ? dueAt : Math.min(state.listDueAt, dueAt);
  }

  function onCommitted(event: { readonly docIds: readonly string[] }): void {
    if (disposed) return;
    const dueAt = now() + debounceMs;
    for (const docId of event.docIds) {
      const parsed = parseDocId(docId);
      if (parsed === null) continue;
      if (parsed.kind === 'pg') {
        markDirty(parsed.id, dueAt);
      } else if (parsed.kind === 'nb') {
        queueList(parsed.id, dueAt);
      } else if (parsed.kind === 'lib') {
        libraryDueAt = dueAt;
      }
    }
    kick();
  }

  function onDerived(event: MessageEvent<unknown>): void {
    if (disposed) return;
    const data = event.data;
    if (typeof data !== 'object' || data === null) return;
    const message = data as Record<string, unknown>;
    const dueAt = now() + debounceMs;
    if (
      message.type === 'pdfText' &&
      typeof message.blobHash === 'string' &&
      typeof message.pageIndex === 'number'
    ) {
      const pages = blobPages.get(`${message.blobHash}:${String(message.pageIndex)}`);
      for (const pageId of pages ?? []) markDirty(pageId, dueAt);
    } else if (message.type === 'hwr' && typeof message.pageId === 'string') {
      markDirty(message.pageId, dueAt);
    } else if (message.type === HWR_CLEARED_MESSAGE.type) {
      clearHwr ??= 'local';
    }
    kick();
  }

  // -------------------------------------------------------------------------------------------------------------
  // Jobs.

  function readModified(notebookId: string): Record<string, number> {
    return { ...(accessor.notebooks.get(notebookId)?.modified ?? {}) };
  }

  function metaOf(state: NotebookState): NotebookMetaInput {
    return { title: state.title, tags: state.tags, trashed: false, pages: state.pages };
  }

  function forgetPages(state: NotebookState, pageIds: Iterable<string>): void {
    for (const pageId of pageIds) {
      pageOwner.delete(pageId);
      dirty.delete(pageId);
      const pdf = state.pdf.get(pageId);
      if (pdf !== undefined) {
        const set = blobPages.get(blobKey(pdf));
        set?.delete(pageId);
        if (set?.size === 0) blobPages.delete(blobKey(pdf));
        state.pdf.delete(pageId);
      }
    }
  }

  async function dropNotebook(state: NotebookState, gen: number): Promise<void> {
    forgetPages(state, state.pages);
    notebooks.delete(state.id);
    if (state.loaded) await deps.connection.request('drop', { notebookId: state.id });
    if (gen === generation) indexChanged();
  }

  async function refreshLibrary(gen: number): Promise<void> {
    libraryDueAt = null;
    const entries = await runInSlice(() =>
      accessor.notebooks.list({ includeTrashed: true }).map((entry) => ({
        id: entry.id,
        title: entry.title,
        trashed: entry.deletedAt !== undefined,
        tags: entry.tags
          .map((tagId) => accessor.tags.get(tagId)?.name)
          .filter((name): name is string => typeof name === 'string' && name.length > 0),
      })),
    );
    if (gen !== generation) return;
    const live = new Set<string>();
    for (const entry of entries) {
      const state = notebooks.get(entry.id);
      if (entry.trashed) {
        // Trashed notebooks never match; the record stays for a restore.
        if (state !== undefined) await dropNotebook(state, gen);
        continue;
      }
      live.add(entry.id);
      if (state === undefined) {
        notebooks.set(entry.id, {
          id: entry.id,
          title: entry.title,
          tags: entry.tags,
          pages: [],
          pdf: new Map(),
          listDueAt: now(),
          loaded: false,
          unsaved: false,
          baseModified: null,
          batchModified: null,
        });
        continue;
      }
      const changed =
        state.title !== entry.title || state.tags.join('\u0000') !== entry.tags.join('\u0000');
      state.title = entry.title;
      state.tags = entry.tags;
      if (changed && state.loaded) {
        await deps.connection.request('replace', {
          notebookId: state.id,
          meta: metaOf(state),
          pages: [],
        });
        if (gen !== generation) return;
        markUnsaved(state);
        indexChanged();
      }
    }
    // Gone from the library (purged): forget the notebook and its record.
    for (const state of [...notebooks.values()]) {
      if (live.has(state.id)) continue;
      await dropNotebook(state, gen);
      await deleteRecords(deps.store, [state.id]);
      if (gen !== generation) return;
    }
    if (!libraryListed) {
      // Once per run: records of notebooks purged while the app was closed.
      libraryListed = true;
      await deleteRecords(deps.store, null, new Set(entries.map((entry) => entry.id)));
    }
  }

  async function readPageList(
    notebookId: string,
  ): Promise<{ id: string; pdf: PdfPageRef | undefined }[] | null> {
    const docId = notebookDocId(notebookId);
    let doc;
    try {
      doc = await deps.docStore.open(docId);
    } catch {
      return null;
    }
    try {
      return await runInSlice(() =>
        notebookOf(doc, deps.model)
          .pages.list()
          .map((page) => ({ id: page.id, pdf: page.pdf })),
      );
    } finally {
      deps.docStore.release(docId);
    }
  }

  async function refreshNotebook(state: NotebookState, gen: number): Promise<void> {
    state.listDueAt = null;
    const list = await readPageList(state.id);
    if (gen !== generation || notebooks.get(state.id) !== state) return;
    if (list === null) return; // Unreadable for now: the next commit or start retries.
    const dueNow = now();
    const nextIds = list.map((page) => page.id);
    const nextSet = new Set(nextIds);
    const removed = state.pages.filter((pageId) => !nextSet.has(pageId));
    forgetPages(state, removed);
    const orderChanged =
      removed.length > 0 ||
      nextIds.length !== state.pages.length ||
      nextIds.some((pageId, index) => state.pages[index] !== pageId);
    const known = new Set(state.pages);
    state.pages = nextIds;
    const fresh: string[] = [];
    for (const page of list) {
      pageOwner.set(page.id, state.id);
      const before = state.pdf.get(page.id);
      if (!samePdf(before, page.pdf)) {
        if (before !== undefined) {
          const set = blobPages.get(blobKey(before));
          set?.delete(page.id);
          if (set?.size === 0) blobPages.delete(blobKey(before));
        }
        if (page.pdf !== undefined) {
          state.pdf.set(page.id, page.pdf);
          const key = blobKey(page.pdf);
          const set = blobPages.get(key) ?? new Set<string>();
          set.add(page.id);
          blobPages.set(key, set);
        } else {
          state.pdf.delete(page.id);
        }
        if (known.has(page.id)) fresh.push(page.id);
      }
      if (!known.has(page.id)) fresh.push(page.id);
    }

    if (!state.loaded) {
      await loadNotebook(state, gen);
      return;
    }
    if (orderChanged) {
      await deps.connection.request('replace', {
        notebookId: state.id,
        meta: metaOf(state),
        pages: [],
      });
      if (gen !== generation) return;
      markUnsaved(state);
      indexChanged();
    }
    for (const pageId of fresh) dirty.set(pageId, dueNow);
  }

  async function loadNotebook(state: NotebookState, gen: number): Promise<void> {
    const record = parseRecord(await readRecord(deps.store, state.id), state.id);
    if (gen !== generation) return;
    let indexed: ReadonlySet<string> = new Set();
    let current = false;
    if (record !== null) {
      const ids = await deps.connection.request('load', {
        notebookId: state.id,
        json: record.index,
      });
      if (gen !== generation) return;
      if (ids !== null) {
        indexed = new Set(ids);
        current = sameModified(record.modified, readModified(state.id));
      }
    }
    await deps.connection.request('replace', {
      notebookId: state.id,
      meta: metaOf(state),
      pages: [],
    });
    if (gen !== generation) return;
    state.loaded = true;
    state.batchModified = null;
    state.baseModified = current && record !== null ? { ...record.modified } : null;
    state.unsaved = false;
    const dueNow = now();
    for (const pageId of state.pages) {
      // A current record answers at once; a stale one answers until its pages re-extract.
      if (!current || !indexed.has(pageId)) dirty.set(pageId, dueNow);
    }
    if (!current) markUnsaved(state);
    indexChanged();
  }

  async function extract(pageId: string, gen: number): Promise<void> {
    dirty.delete(pageId);
    const notebookId = pageOwner.get(pageId);
    const state = notebookId === undefined ? undefined : notebooks.get(notebookId);
    if (!state?.loaded) return;
    state.batchModified ??= readModified(state.id);
    inFlight = { pageId, notebookId: state.id };
    try {
      const input = await extractPage(
        { docStore: deps.docStore, store: deps.store, model: deps.model },
        { pageId, pdf: state.pdf.get(pageId) },
        runInSlice,
      );
      if (gen !== generation || pageOwner.get(pageId) !== state.id) return;
      await deps.connection.request('replace', { notebookId: state.id, pages: [input] });
      if (gen !== generation) return;
      markUnsaved(state);
      indexChanged();
    } finally {
      inFlight = null;
    }
  }

  /**
   * Runs as a pump job, so no extraction or record write interleaves with it. The waiters learn whether it worked: a
   * record it could not delete, or a backend that kept the text, must not let a removal report success.
   */
  async function dropHandwriting(): Promise<void> {
    const deleteAll = clearHwr === 'all';
    clearHwr = null;
    const waiters = clearWaiters.splice(0);
    let failure: Error | null = null;
    try {
      // Any record may hold handwriting text: the holder writes the loaded notebooks again.
      if (deleteAll && !(await deleteRecords(deps.store, null)))
        failure = new Error(HWR_CLEAR_FAILED);
      await deps.connection.request('remove', { field: 'hwr' });
      for (const state of notebooks.values()) if (state.loaded) markUnsaved(state);
      indexChanged();
    } catch (error: unknown) {
      failure = error instanceof Error ? error : new Error(String(error));
      throw error;
    } finally {
      for (const waiter of waiters) {
        if (failure === null) waiter.resolve();
        else waiter.reject(failure);
      }
    }
  }

  function pendingIn(notebookId: string): boolean {
    if (inFlight?.notebookId === notebookId) return true;
    for (const pageId of dirty.keys()) if (pageOwner.get(pageId) === notebookId) return true;
    return false;
  }

  async function persist(gen: number): Promise<void> {
    persistDueAt = null;
    if (!deps.lock.held) return;
    let waiting = false;
    for (const state of [...notebooks.values()]) {
      if (!state.loaded || !state.unsaved) continue;
      if (pendingIn(state.id)) {
        waiting = true;
        continue;
      }
      const modified = state.batchModified ?? state.baseModified ?? readModified(state.id);
      const json = await deps.connection.request('serialize', { notebookId: state.id });
      if (gen !== generation || notebooks.get(state.id) !== state) return;
      if (json === null) continue;
      const ok = await writeRecord(deps.store, {
        v: 1,
        indexVersion: INDEX_VERSION,
        notebookId: state.id,
        modified,
        index: json,
      });
      if (gen !== generation) return;
      // A failed write keeps the index in memory and retries at the next interval (D7).
      if (!ok) {
        waiting = true;
        continue;
      }
      if (!pendingIn(state.id)) {
        state.unsaved = false;
        state.baseModified = modified;
        state.batchModified = null;
      }
    }
    if (waiting) persistDueAt ??= now() + persistIntervalMs;
  }

  // -------------------------------------------------------------------------------------------------------------
  // The pump.

  type Job = (gen: number) => Promise<void>;

  function nextJob(at: number): Job | null {
    if (clearHwr !== null) return dropHandwriting;
    if (libraryDueAt !== null && libraryDueAt <= at) return refreshLibrary;
    const current = deps.session.currentNotebookId;
    let list: NotebookState | null = null;
    for (const state of notebooks.values()) {
      if (state.listDueAt === null || state.listDueAt > at) continue;
      if (state.id === current) {
        list = state;
        break;
      }
      list ??= state;
    }
    if (list !== null) {
      const state = list;
      return (gen) => refreshNotebook(state, gen);
    }
    let page: string | null = null;
    for (const [pageId, dueAt] of dirty) {
      if (dueAt > at) continue;
      if (current !== null && pageOwner.get(pageId) === current) {
        page = pageId;
        break;
      }
      page ??= pageId;
    }
    if (page !== null) {
      const pageId = page;
      return (gen) => extract(pageId, gen);
    }
    if (persistDueAt !== null && persistDueAt <= at) return persist;
    return null;
  }

  function nextDueAt(): number {
    let at = Infinity;
    if (libraryDueAt !== null) at = Math.min(at, libraryDueAt);
    for (const state of notebooks.values())
      if (state.listDueAt !== null) at = Math.min(at, state.listDueAt);
    for (const dueAt of dirty.values()) at = Math.min(at, dueAt);
    if (persistDueAt !== null && deps.lock.held) at = Math.min(at, persistDueAt);
    return at;
  }

  function armTimer(): void {
    if (disposed || !ready || running) return;
    const at = nextDueAt();
    if (at === timerAt) return;
    timer?.();
    timer = null;
    timerAt = at;
    if (at === Infinity) return;
    timer = scheduleClockTimer(deps.clock, Math.max(0, at - now()), () => {
      timer = null;
      timerAt = Infinity;
      kick();
    });
  }

  function kick(): void {
    emitStatus();
    if (disposed || !ready || running) return;
    if (nextJob(now()) === null) {
      armTimer();
      return;
    }
    void pump();
  }

  async function pump(): Promise<void> {
    running = true;
    try {
      for (;;) {
        if (disposed) return;
        const job = nextJob(now());
        if (job === null) break;
        const gen = generation;
        activeJob = job === persist ? 'persist' : 'index';
        emitStatus();
        try {
          await job(gen);
        } catch {
          // A crashed backend resets (every notebook loads again); a storage failure retries at the next trigger.
        } finally {
          activeJob = null;
        }
        emitStatus();
      }
    } finally {
      running = false;
    }
    emitStatus();
    armTimer();
  }

  // -------------------------------------------------------------------------------------------------------------

  return {
    start(): void {
      if (started || disposed) return;
      started = true;
      offs.push(deps.docStore.subscribeCommitted(onCommitted));
      offs.push(deps.session.subscribe(kick));
      offs.push(
        deps.lock.subscribe(() => {
          if (deps.lock.held && persistDueAt === null) {
            for (const state of notebooks.values()) if (state.unsaved) persistDueAt = now();
          }
          kick();
        }),
      );
      const derived = deps.derived;
      if (derived !== null && derived !== undefined) {
        derived.addEventListener('message', onDerived);
        offs.push(() => {
          derived.removeEventListener('message', onDerived);
        });
      }
      emitStatus();
      void deps.docStore.recovered().then(() => {
        if (disposed) return;
        ready = true;
        libraryDueAt = now();
        kick();
      });
    },

    status: currentStatus,

    subscribe(listener: () => void): Unsubscribe {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },

    subscribeIndex(listener: () => void): Unsubscribe {
      indexListeners.add(listener);
      return () => {
        indexListeners.delete(listener);
      };
    },

    reset(): void {
      if (disposed) return;
      generation++;
      dirty.clear();
      const at = now();
      for (const state of notebooks.values()) {
        state.loaded = false;
        state.unsaved = false;
        state.baseModified = null;
        state.batchModified = null;
        state.listDueAt = at;
      }
      kick();
    },

    clearHandwriting(): Promise<void> {
      if (disposed) return Promise.resolve();
      clearHwr = 'all';
      try {
        // Other tabs drop the handwriting text they hold in memory.
        deps.derived?.postMessage?.(HWR_CLEARED_MESSAGE);
      } catch {
        // A closed channel: those tabs rebuild from the deleted records on their next load.
      }
      const done = new Promise<void>((resolve, reject) => {
        clearWaiters.push({ resolve, reject });
      });
      kick();
      return done;
    },

    async flush(): Promise<void> {
      if (disposed || !ready) return;
      await persist(generation);
      armTimer();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      generation++;
      for (const off of offs.splice(0)) off();
      timer?.();
      timer = null;
      indexTimer?.();
      indexTimer = null;
      statusListeners.clear();
      indexListeners.clear();
      // A clear that never ran cleared nothing.
      const error = new Error('search: disposed');
      for (const waiter of clearWaiters.splice(0)) waiter.reject(error);
    },
  };
}
