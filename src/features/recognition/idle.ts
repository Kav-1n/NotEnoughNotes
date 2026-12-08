/**
 * Idle recognition (B10 item 10; ADR-0005 §6, ARCH §7.9). In the lock-holder tab with the model ready, one sequential
 * pump recognises the lines that have no `derived` entry for the current model, one line at a time, each step after
 * `scheduler.quiet(RECOGNITION_QUIET_MS)` (E4: nothing is read, recognised or written during contact):
 * - committed pages (`subscribeCommitted`, any origin) go first, then a pass over every live notebook, the open
 *   notebook first; a notebook whose pass marker holds the current model and its library `modified` map is skipped;
 * - per page the strokes go to the worker for segmentation (`segment`), the stored lines whose hash is gone are stale,
 *   and each missing line goes to the worker as codec bytes (`recognize`). The main thread writes the line and deletes
 *   the stale lines in one transaction, then posts `{ type: 'hwr', pageId }` on `nen-derived`;
 * - a notebook whose pages all finished writes its marker with the `modified` map read before its pass.
 * A failed step (a worker attempt, a storage error) skips its page until the page changes; a rejected `segment` or
 * `recognize` (no worker, the model is gone) stops the pump.
 */
import type { Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import {
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  parseDocId,
  type LibraryNotebooksApi,
  type ModelContext,
} from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import { RECOGNITION_QUIET_MS } from './constants';
import {
  readMarker,
  readPageLineKeys,
  readPageLines,
  sameModified,
  writeMarker,
  writePageLines,
} from './store';
import type { RecognitionProgress } from './types';
import type { SegmentedLine, StrokeBytes } from './protocol';

export interface HwrMessage {
  readonly type: 'hwr';
  readonly pageId: string;
}

export interface IdleRecognizerDeps {
  readonly docStore: Pick<DocStore, 'open' | 'release' | 'subscribeCommitted' | 'recovered'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
  readonly library: {
    readonly accessor: { readonly notebooks: Pick<LibraryNotebooksApi, 'list'> };
  };
  readonly session: { readonly currentNotebookId: string | null };
  readonly scheduler: Pick<Scheduler, 'quiet'>;
  /** `<id>@<revision>` of the installed model. */
  readonly modelId: string;
  /** Lines of a page's strokes; `null` when this attempt failed. Rejects only when recognition cannot go on. */
  readonly segment: (strokes: readonly StrokeBytes[]) => Promise<readonly SegmentedLine[] | null>;
  /** A line's text at idle priority; `null` when it failed. Rejects only when recognition cannot go on. */
  readonly recognize: (strokes: readonly Uint8Array[]) => Promise<string | null>;
  readonly post: (message: HwrMessage) => void;
  /** Pages done of the pages queued since the queue was last empty; `null` once it is empty. */
  readonly onProgress: (progress: RecognitionProgress | null) => void;
  /** The pump stopped because `segment` or `recognize` rejected (with that reason). */
  readonly onStopped: (error: unknown) => void;
  readonly quietMs?: number;
}

export interface IdleRecognizer {
  dispose(): void;
}

interface QueuedPage {
  readonly pageId: string;
  /** The notebook pass the page belongs to; `null` for a committed page. */
  readonly notebookId: string | null;
}

interface NotebookPass {
  readonly modified: Readonly<Record<string, number>>;
  remaining: number;
  failed: boolean;
}

/** The recognizer was disposed. */
class Stopped extends Error {}

/** `segment` or `recognize` rejected: recognition cannot go on. */
class Fatal extends Error {}

async function fatal<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error: unknown) {
    throw new Fatal('recognition: stopped', { cause: error });
  }
}

export function createIdleRecognizer(deps: IdleRecognizerDeps): IdleRecognizer {
  const quietMs = deps.quietMs ?? RECOGNITION_QUIET_MS;
  const controller = new AbortController();
  const signal = controller.signal;
  const committed: string[] = [];
  const queue: QueuedPage[] = [];
  const passes = new Map<string, NotebookPass>();
  /** Pages that failed: not retried until they change. */
  const failed = new Set<string>();
  /** Pages recognised since their last change: a later pass entry has nothing to do. */
  const fresh = new Set<string>();
  let wake: (() => void) | null = null;
  let done = 0;
  let reported = false;

  const quiet = async (): Promise<void> => {
    try {
      await deps.scheduler.quiet(quietMs, signal);
    } catch {
      // `quiet` rejects only when the signal aborts.
    }
    if (signal.aborted) throw new Stopped();
  };

  function kick(): void {
    const resume = wake;
    wake = null;
    resume?.();
  }

  function onCommitted(event: { readonly docIds: readonly string[] }): void {
    let changed = false;
    for (const docId of event.docIds) {
      const parsed = parseDocId(docId);
      if (parsed?.kind !== 'pg') continue;
      changed = true;
      failed.delete(parsed.id);
      fresh.delete(parsed.id);
      if (!committed.includes(parsed.id)) committed.push(parsed.id);
    }
    if (changed) kick();
  }

  /** The next page: committed pages first, then the open notebook's pass, then the queue order. */
  function take(): QueuedPage | null {
    const pageId = committed.shift();
    if (pageId !== undefined) return { pageId, notebookId: null };
    const current = deps.session.currentNotebookId;
    const index = current === null ? -1 : queue.findIndex((page) => page.notebookId === current);
    const [next] = queue.splice(Math.max(index, 0), 1);
    return next ?? null;
  }

  function report(): void {
    reported = true;
    deps.onProgress({ done, total: done + committed.length + queue.length + 1 });
  }

  function settle(): void {
    done = 0;
    if (reported) deps.onProgress(null);
    reported = false;
  }

  async function readStrokes(pageId: string): Promise<StrokeBytes[]> {
    const docId = pageDocId(pageId);
    const doc = await deps.docStore.open(docId);
    try {
      const page = pageOf(doc, deps.model);
      const strokes: StrokeBytes[] = [];
      for (const id of page.strokeIds()) {
        const bytes = page.stroke(id);
        if (bytes !== null) strokes.push({ id, bytes });
      }
      return strokes;
    } finally {
      deps.docStore.release(docId);
    }
  }

  async function readPageList(notebookId: string): Promise<string[]> {
    const docId = notebookDocId(notebookId);
    const doc = await deps.docStore.open(docId);
    try {
      return notebookOf(doc, deps.model)
        .pages.list()
        .map((page) => page.id);
    } finally {
      deps.docStore.release(docId);
    }
  }

  /** Queues every page of the live notebooks whose marker does not match, the open notebook first. */
  async function plan(): Promise<void> {
    const current = deps.session.currentNotebookId;
    const notebooks = [...deps.library.accessor.notebooks.list()].sort(
      (a, b) =>
        Number(b.id === current) - Number(a.id === current) ||
        (b.lastModifiedMs ?? 0) - (a.lastModifiedMs ?? 0),
    );
    for (const entry of notebooks) {
      await quiet();
      const modified = { ...entry.modified };
      let pages: string[];
      try {
        const marker = await readMarker(deps.store, entry.id);
        if (marker?.model === deps.modelId && sameModified(marker.modified, modified)) continue;
        pages = await readPageList(entry.id);
      } catch {
        // Unreadable now: the next session's pass tries again.
        continue;
      }
      if (pages.length === 0) {
        await finishNotebook(entry.id, modified);
        continue;
      }
      passes.set(entry.id, { modified, remaining: pages.length, failed: false });
      for (const pageId of pages) queue.push({ pageId, notebookId: entry.id });
    }
  }

  async function finishNotebook(
    notebookId: string,
    modified: Readonly<Record<string, number>>,
  ): Promise<void> {
    await quiet();
    try {
      await writeMarker(deps.store, notebookId, { v: 1, model: deps.modelId, modified });
    } catch {
      // Without its marker the notebook is rescanned next session: slower, never wrong.
    }
  }

  async function pageDone(notebookId: string | null, ok: boolean): Promise<void> {
    if (notebookId === null) return;
    const pass = passes.get(notebookId);
    if (pass === undefined) return;
    pass.remaining -= 1;
    if (!ok) pass.failed = true;
    if (pass.remaining > 0) return;
    passes.delete(notebookId);
    if (!pass.failed) await finishNotebook(notebookId, pass.modified);
  }

  /** Recognises a page's missing lines and drops its stale ones; `false` when a step failed. */
  async function processPage(pageId: string): Promise<boolean> {
    await quiet();
    const strokes = await readStrokes(pageId);
    const lines = strokes.length === 0 ? [] : await fatal(deps.segment(strokes));
    if (lines === null) return false;
    await quiet();
    const [keys, stored] = await Promise.all([
      readPageLineKeys(deps.store, pageId),
      readPageLines(deps.store, pageId),
    ]);
    const hashes = new Set(lines.map((line) => line.hash));
    let stale = keys.filter((key) => !hashes.has(key));
    const bytes = new Map(strokes.map((stroke) => [stroke.id, stroke.bytes]));
    for (const line of lines) {
      if (stored.get(line.hash)?.model === deps.modelId) continue;
      await quiet();
      const records: Uint8Array[] = [];
      for (const id of line.strokeIds) {
        const record = bytes.get(id);
        if (record !== undefined) records.push(record);
      }
      const text = await fatal(deps.recognize(records));
      if (text === null) return false;
      await quiet();
      const { hash, strokeIds, bounds } = line;
      await writePageLines(
        deps.store,
        pageId,
        { hash, line: { v: 1, model: deps.modelId, text, bounds, strokeIds } },
        stale,
      );
      stale = [];
      deps.post({ type: 'hwr', pageId });
    }
    if (stale.length > 0) {
      await quiet();
      await writePageLines(deps.store, pageId, null, stale);
      deps.post({ type: 'hwr', pageId });
    }
    return true;
  }

  async function run(page: QueuedPage): Promise<boolean> {
    // A committed page changed since any failure; a pass entry skips failed and already recognised pages.
    if (page.notebookId !== null) {
      if (failed.has(page.pageId)) return false;
      if (fresh.has(page.pageId)) return true;
    }
    let ok: boolean;
    try {
      ok = await processPage(page.pageId);
    } catch (error: unknown) {
      if (error instanceof Stopped || error instanceof Fatal) throw error;
      // A storage error (or a page that cannot be read) skips the page.
      ok = false;
    }
    if (ok) {
      fresh.add(page.pageId);
      failed.delete(page.pageId);
    } else {
      failed.add(page.pageId);
    }
    return ok;
  }

  /** A call, so the checks after each `await` are not narrowed away. */
  const stopped = (): boolean => signal.aborted;

  async function pump(): Promise<void> {
    await deps.docStore.recovered();
    if (stopped()) return;
    await plan();
    while (!stopped()) {
      const next = take();
      if (next === null) {
        settle();
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        continue;
      }
      report();
      const ok = await run(next);
      done += 1;
      await pageDone(next.notebookId, ok);
    }
  }

  const offCommitted: Unsubscribe = deps.docStore.subscribeCommitted(onCommitted);
  signal.addEventListener('abort', kick);
  pump().catch((error: unknown) => {
    if (signal.aborted || error instanceof Stopped) return;
    offCommitted();
    settle();
    deps.onStopped(error instanceof Fatal ? error.cause : error);
  });

  return {
    dispose(): void {
      if (signal.aborted) return;
      controller.abort();
      offCommitted();
      settle();
    },
  };
}
