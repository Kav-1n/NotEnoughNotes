/**
 * The PDF outline in B4's Outlines tab (B7 item 6, `PDF-3`). `OutlineSource.getEntries` is synchronous, so each editor
 * resolves `getOutline()` of its notebook's PDFs in the background, maps every destination to the first page of the
 * notebook showing that PDF page, caches the entries and republishes the source.
 *
 * B4's navigator lists `getEntries` as one flat column indented by `level` (it does not render `children`), so the
 * entries come flattened in reading order with their `level`; a node whose page is not in the notebook is left out and
 * its children keep their own levels.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageRecord } from '@/engine';
import type { Scheduler } from '@/lib/scheduler';
import type { OutlineEntry, OutlineSource } from '@/features/templates';
import { OUTLINE_MAX_DEPTH, OUTLINE_MAX_NODES } from './constants';
import type { PdfDocs } from './docs';
import { destPageIndex, type PdfLinkDoc } from './links';

/** One outline node with its destination resolved to a 0-based page index (`null` when it has none). */
export interface PdfOutlineNode {
  readonly title: string;
  readonly pageIndex: number | null;
  readonly items: readonly PdfOutlineNode[];
}

export type PdfOutlineDoc = PdfLinkDoc & Pick<PDFDocumentProxy, 'getOutline'>;

function cleanTitle(value: unknown): string {
  if (typeof value !== 'string') return '';
  // Control characters (U+0000–U+001F, U+007F) become spaces; runs of whitespace collapse.
  return Array.from(value, (ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x1f || code === 0x7f ? ' ' : ch;
  })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reads a document's outline with every destination resolved (at most `OUTLINE_MAX_NODES` nodes). */
export async function readPdfOutline(doc: PdfOutlineDoc): Promise<PdfOutlineNode[]> {
  const raw: unknown = await doc.getOutline();
  let budget = OUTLINE_MAX_NODES;
  async function walk(nodes: unknown, depth: number): Promise<PdfOutlineNode[]> {
    if (!Array.isArray(nodes) || depth > OUTLINE_MAX_DEPTH) return [];
    const out: PdfOutlineNode[] = [];
    for (const node of nodes as unknown[]) {
      if (budget <= 0) break;
      if (typeof node !== 'object' || node === null) continue;
      budget -= 1;
      const record = node as { readonly title?: unknown; dest?: unknown; items?: unknown };
      const pageIndex =
        record.dest === undefined || record.dest === null
          ? null
          : await destPageIndex(doc, record.dest);
      out.push({
        title: cleanTitle(record.title),
        pageIndex,
        items: await walk(record.items, depth + 1),
      });
    }
    return out;
  }
  return walk(raw, 0);
}

type OutlinePage = Pick<PageRecord, 'id' | 'pdf'>;

/** Flattens the outlines of the notebook's PDFs (in order of first use) into B4's entries. */
export function mapOutlineEntries(
  pages: readonly OutlinePage[],
  outlines: ReadonlyMap<string, readonly PdfOutlineNode[]>,
): OutlineEntry[] {
  const firstPage = new Map<string, { readonly id: string; readonly number: number }>();
  const blobs: string[] = [];
  pages.forEach((page, index) => {
    const pdf = page.pdf;
    if (pdf === undefined) return;
    if (!blobs.includes(pdf.blob)) blobs.push(pdf.blob);
    const key = `${pdf.blob}:${String(pdf.pageIndex)}`;
    if (!firstPage.has(key)) firstPage.set(key, { id: page.id, number: index + 1 });
  });
  const entries: OutlineEntry[] = [];
  for (const blob of blobs) {
    const nodes = outlines.get(blob);
    if (nodes === undefined) continue;
    const visit = (list: readonly PdfOutlineNode[], level: number, path: string): void => {
      list.forEach((node, i) => {
        const id = `b7.pdf:${blob}:${path}${String(i)}`;
        const page =
          node.pageIndex === null ? undefined : firstPage.get(`${blob}:${String(node.pageIndex)}`);
        if (page !== undefined && node.title.length > 0) {
          entries.push({ id, title: node.title, pageId: page.id, pageNumber: page.number, level });
        }
        visit(node.items, level + 1, `${path}${String(i)}.`);
      });
    };
    visit(nodes, 0, '');
  }
  return entries;
}

function sameEntries(a: readonly OutlineEntry[], b: readonly OutlineEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((entry, i) => {
      const other = b[i];
      return (
        other?.id === entry.id &&
        entry.title === other.title &&
        entry.pageId === other.pageId &&
        entry.pageNumber === other.pageNumber &&
        entry.level === other.level
      );
    })
  );
}

/** One editor's outline: its notebook's entries, kept current as pages and documents change. */
export interface PdfOutlineProvider {
  readonly notebookId: string;
  entries(): readonly OutlineEntry[];
  subscribe(listener: () => void): () => void;
  destroy(): void;
}

export interface PdfOutlineProviderDeps {
  readonly notebookId: string;
  readonly pages: { list(): readonly OutlinePage[]; subscribe(cb: () => void): () => void };
  readonly docs: PdfDocs;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly read?: (doc: PdfOutlineDoc) => Promise<PdfOutlineNode[]>;
}

export function createPdfOutlineProvider(deps: PdfOutlineProviderDeps): PdfOutlineProvider {
  const read = deps.read ?? readPdfOutline;
  const outlines = new Map<string, readonly PdfOutlineNode[]>();
  const loading = new Set<string>();
  const listeners = new Set<() => void>();
  const controller = new AbortController();
  let current: readonly OutlineEntry[] = [];

  function recompute(): void {
    const next = mapOutlineEntries(deps.pages.list(), outlines);
    if (sameEntries(current, next)) return;
    current = Object.freeze(next);
    for (const listener of [...listeners]) listener();
  }

  function load(hash: string): void {
    if (outlines.has(hash) || loading.has(hash) || controller.signal.aborted) return;
    const status = deps.docs.status(hash).kind;
    if (status === 'locked' || status === 'invalid' || !deps.docs.canRetry(hash)) return;
    loading.add(hash);
    void (async () => {
      try {
        // Outlines are not urgent: they wait for the prefetch lane (never during contact).
        await deps.scheduler.enqueue(
          { lane: 'prefetch', label: 'pdf.outline', run: () => false },
          controller.signal,
        );
        const lease = await deps.docs.acquire(hash);
        try {
          const nodes = await read(lease.doc);
          if (!controller.signal.aborted) {
            outlines.set(hash, Object.freeze(nodes));
            recompute();
          }
        } finally {
          lease.release();
        }
      } catch {
        // Locked, missing or unreadable: retried when the document's status changes.
      } finally {
        loading.delete(hash);
      }
    })();
  }

  function sync(): void {
    const blobs = new Set<string>();
    for (const page of deps.pages.list()) if (page.pdf !== undefined) blobs.add(page.pdf.blob);
    for (const hash of blobs) load(hash);
    recompute();
  }

  const stopPages = deps.pages.subscribe(sync);
  const stopDocs = deps.docs.subscribe((hash) => {
    const status = deps.docs.status(hash).kind;
    if (status !== 'ready' && status !== 'idle') return;
    if (deps.pages.list().some((page) => page.pdf?.blob === hash)) load(hash);
  });
  sync();

  return {
    notebookId: deps.notebookId,
    entries: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      controller.abort();
      stopPages();
      stopDocs();
      listeners.clear();
    },
  };
}

/**
 * The `'b7.pdf'` outline source, registered while an open editor has entries. B4's navigator re-reads `getEntries`
 * when the source list changes, so each change registers a fresh source object (same id) and also notifies
 * `subscribe` listeners.
 */
export interface PdfOutlineHub {
  attach(provider: PdfOutlineProvider): () => void;
  destroy(): void;
}

export function createPdfOutlineHub(
  register: (source: OutlineSource) => () => void,
): PdfOutlineHub {
  const providers = new Set<PdfOutlineProvider>();
  const listeners = new Map<string, Set<() => void>>();
  let unregister: (() => void) | null = null;
  let destroyed = false;

  function getEntries(notebookId: string): readonly OutlineEntry[] {
    for (const provider of providers) {
      if (provider.notebookId === notebookId) {
        const entries = provider.entries();
        if (entries.length > 0) return entries;
      }
    }
    return [];
  }

  function subscribe(notebookId: string, cb: () => void): () => void {
    let set = listeners.get(notebookId);
    if (set === undefined) {
      set = new Set();
      listeners.set(notebookId, set);
    }
    set.add(cb);
    return () => {
      const current = listeners.get(notebookId);
      current?.delete(cb);
      if (current?.size === 0) listeners.delete(notebookId);
    };
  }

  function publish(notebookId: string | null): void {
    if (destroyed) return;
    const any = [...providers].some((provider) => provider.entries().length > 0);
    const previous = unregister;
    unregister = any ? register({ id: 'b7.pdf', getEntries, subscribe }) : null;
    // Re-registering the same id replaced the old source, so its release is a no-op; release it all the same.
    previous?.();
    const targets =
      notebookId === null ? [...listeners.values()] : [listeners.get(notebookId) ?? new Set()];
    for (const set of targets) for (const cb of [...set]) cb();
  }

  return {
    attach(provider) {
      providers.add(provider);
      const stop = provider.subscribe(() => {
        publish(provider.notebookId);
      });
      if (provider.entries().length > 0) publish(provider.notebookId);
      return () => {
        stop();
        if (providers.delete(provider)) publish(provider.notebookId);
      };
    },
    destroy() {
      destroyed = true;
      providers.clear();
      listeners.clear();
      unregister?.();
      unregister = null;
    },
  };
}
