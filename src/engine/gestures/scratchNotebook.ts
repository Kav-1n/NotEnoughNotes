/**
 * In-memory scratch notebook for the Gesture Test Pad (B12 item 9, B13 R10). **Owner: B12.**
 *
 * The Test Pad runs a real engine (same router, palm shield, recogniser and scribble filter as the editor) on a
 * notebook that never reaches IndexedDB, the library or Drive sync: every doc is a plain `Y.Doc` held in a `Map` and
 * destroyed with the pad. The notebook is seeded with one page of the default template; page docs are created on
 * first open, exactly like a fresh notebook in the doc store. `src/app` may not import `yjs` (eslint boundaries),
 * which is why the provider lives in the engine.
 */
import * as Y from 'yjs';
import {
  notebookDocId,
  notebookOf,
  type DocId,
  type DocProvider,
  type ModelContext,
} from '@/model';

export interface ScratchNotebookOptions {
  readonly notebookId: string;
  readonly pageId: string;
}

export interface ScratchNotebook {
  /** In-memory provider: `open` resolves at once, `retain`/`release` are no-ops, nothing is read-only. */
  readonly docs: DocProvider;
  readonly notebookId: string;
  readonly pageId: string;
  /** Ids of the docs that exist so far: the seeded notebook doc plus every doc opened (tests and diagnostics). */
  readonly docIds: () => readonly DocId[];
  /** Destroys every doc; later `open` calls reject. Idempotent. */
  readonly destroy: () => void;
}

export class ScratchNotebookDestroyedError extends Error {
  constructor(id: DocId) {
    super(`Scratch notebook is destroyed; cannot open "${id}".`);
    this.name = 'ScratchNotebookDestroyedError';
  }
}

export function createScratchNotebook(
  model: ModelContext,
  options: ScratchNotebookOptions,
): ScratchNotebook {
  const docs = new Map<DocId, Y.Doc>();
  let destroyed = false;
  const docFor = (id: DocId): Y.Doc => {
    let doc = docs.get(id);
    if (doc === undefined) {
      doc = new Y.Doc({ guid: id, gc: true });
      docs.set(id, doc);
    }
    return doc;
  };
  const provider: DocProvider = {
    open: (id) =>
      destroyed
        ? Promise.reject(new ScratchNotebookDestroyedError(id))
        : Promise.resolve(docFor(id)),
    retain: () => undefined,
    release: () => undefined,
    isReadOnly: () => false,
  };
  const notebook = notebookOf(docFor(notebookDocId(options.notebookId)), model);
  notebook.ensureMeta({}, 'seed');
  notebook.pages.create({ id: options.pageId }, 'seed');
  return {
    docs: provider,
    notebookId: options.notebookId,
    pageId: options.pageId,
    docIds: () => [...docs.keys()],
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      for (const doc of docs.values()) doc.destroy();
      docs.clear();
    },
  };
}
