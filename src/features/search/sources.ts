/**
 * Text sources for the index and the find bar (B10 item 3, ARCH §7.9): typed text from B5 text items, PDF text from
 * B7's `derived` `pdfText` entries and recognised handwriting from `derived` `hwr` lines. Every reader validates the
 * stored shape itself and treats anything else as no text. `features/search` may not import `yjs`, so text fragments
 * are walked structurally.
 */
import { type ItemFrame, type ModelContext, type PdfPageRef, pageDocId, pageOf } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import type { PageTextInput } from './types';

/** A box in page points, top-left origin. */
export interface PageBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** B7's `PdfTextPage` v1 item (Seams). */
export interface PdfTextItem {
  readonly str: string;
  readonly box: PageBox;
  readonly dir: string;
  readonly eol: boolean;
}

export interface PdfTextPage {
  readonly v: 1;
  readonly pageIndex: number;
  readonly size: { readonly w: number; readonly h: number };
  readonly items: readonly PdfTextItem[];
}

/** A recognised line (item 10): `derived` `['hwr', pageId, lineHash]`. */
export interface HwrLine {
  readonly v: 1;
  readonly model: string;
  readonly text: string;
  readonly bounds: PageBox;
  readonly strokeIds: readonly string[];
}

/** One live text item's plain text. */
export interface TypedItemText {
  readonly itemId: string;
  readonly frame: ItemFrame;
  readonly text: string;
}

/** The minimal page surface the typed walk needs (a `PageAccessor` from the engine or `pageOf`). */
export interface TypedPageLike {
  items(): readonly { readonly id: string; readonly kind: string; readonly frame: ItemFrame }[];
  isDeleted(itemId: string): boolean;
  textFragment(itemId: string): unknown;
}

export interface SourceDeps {
  readonly docStore: Pick<DocStore, 'open' | 'release'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
}

export interface PageRef {
  readonly pageId: string;
  readonly pdf?: PdfPageRef | undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Typed text: the structural walk of a Y.XmlFragment.

interface DeltaOp {
  readonly insert?: unknown;
}

function isTextNode(node: unknown): node is { toDelta(): unknown } {
  return (
    typeof node === 'object' &&
    node !== null &&
    'toDelta' in node &&
    typeof (node as { toDelta?: unknown }).toDelta === 'function'
  );
}

function isContainer(node: unknown): node is { toArray(): unknown } {
  return (
    typeof node === 'object' &&
    node !== null &&
    'toArray' in node &&
    typeof (node as { toArray?: unknown }).toArray === 'function'
  );
}

function deltaText(node: { toDelta(): unknown }): string {
  const delta = node.toDelta();
  if (!Array.isArray(delta)) return '';
  let out = '';
  for (const op of delta as readonly DeltaOp[]) {
    // String inserts only: embeds carry no searchable text.
    if (typeof op === 'object' && typeof op.insert === 'string') out += op.insert;
  }
  return out;
}

function collectBlocks(node: { toArray(): unknown }, blocks: string[], depth: number): void {
  const children = node.toArray();
  if (!Array.isArray(children) || depth > 32) return;
  let inline = '';
  for (const child of children as readonly unknown[]) {
    if (isTextNode(child)) {
      inline += deltaText(child);
    } else if (isContainer(child)) {
      if (inline.length > 0) blocks.push(inline);
      inline = '';
      collectBlocks(child, blocks, depth + 1);
    }
  }
  if (inline.length > 0) blocks.push(inline);
}

/** Plain text of a B5 text fragment: string inserts only, a newline between blocks. Never throws. */
export function fragmentText(fragment: unknown): string {
  if (!isContainer(fragment)) return '';
  const blocks: string[] = [];
  try {
    collectBlocks(fragment, blocks, 0);
  } catch {
    return '';
  }
  return blocks.join('\n');
}

/** Every live text item's plain text, in item order. */
export function typedTextOf(page: TypedPageLike): TypedItemText[] {
  const out: TypedItemText[] = [];
  for (const item of page.items()) {
    if (item.kind !== 'text' || page.isDeleted(item.id)) continue;
    const text = fragmentText(page.textFragment(item.id));
    if (text.trim().length > 0) out.push({ itemId: item.id, frame: item.frame, text });
  }
  return out;
}

/** Runs synchronous work inside a scheduler slice (the indexer) or right away (the find bar). */
export type RunInSlice = <T>(fn: () => T) => Promise<T>;

const runNow: RunInSlice = (fn) => Promise.resolve(fn());

type OpenDoc = Awaited<ReturnType<DocStore['open']>>;

async function openPage(deps: SourceDeps, pageId: string): Promise<OpenDoc | null> {
  try {
    return await deps.docStore.open(pageDocId(pageId));
  } catch {
    return null;
  }
}

function typedOfDoc(deps: SourceDeps, doc: OpenDoc): TypedItemText[] {
  try {
    return typedTextOf(pageOf(doc, deps.model));
  } catch {
    return [];
  }
}

/** Opens the page document, reads its text items and releases it. Unreadable documents have no text. */
export async function readPageTyped(deps: SourceDeps, pageId: string): Promise<TypedItemText[]> {
  const doc = await openPage(deps, pageId);
  if (doc === null) return [];
  try {
    return typedOfDoc(deps, doc);
  } finally {
    deps.docStore.release(pageDocId(pageId));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// PDF text (B7 seam) and handwriting lines (item 10).

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseBox(value: unknown): PageBox | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (
    !isFiniteNumber(r.x) ||
    !isFiniteNumber(r.y) ||
    !isFiniteNumber(r.w) ||
    !isFiniteNumber(r.h)
  ) {
    return null;
  }
  if (r.w < 0 || r.h < 0) return null;
  return { x: r.x, y: r.y, w: r.w, h: r.h };
}

/** Validates a `derived` `pdfText` value; anything but a well-formed v1 page is `null` (no text yet). */
export function parsePdfTextPage(value: unknown): PdfTextPage | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1 || !isFiniteNumber(r.pageIndex) || !Array.isArray(r.items)) return null;
  const size = parseBox({ x: 0, y: 0, ...(typeof r.size === 'object' ? r.size : {}) });
  if (size === null) return null;
  const items: PdfTextItem[] = [];
  for (const raw of r.items as readonly unknown[]) {
    if (typeof raw !== 'object' || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const box = parseBox(item.box);
    if (typeof item.str !== 'string' || box === null) continue;
    items.push({
      str: item.str,
      box,
      dir: typeof item.dir === 'string' ? item.dir : 'ltr',
      eol: item.eol === true,
    });
  }
  return { v: 1, pageIndex: r.pageIndex, size: { w: size.w, h: size.h }, items };
}

/** A PDF page's plain text: `str` joined by spaces, a newline at `eol`. */
export function pdfPlainText(page: PdfTextPage): string {
  let out = '';
  for (const item of page.items) {
    if (item.str.length > 0) {
      if (out.length > 0 && !out.endsWith('\n') && !out.endsWith(' ')) out += ' ';
      out += item.str;
    }
    if (item.eol && out.length > 0 && !out.endsWith('\n')) out += '\n';
  }
  return out.trim();
}

/** The `derived` key of a PDF page's text (B7 seam). */
export function pdfTextKey(pdf: PdfPageRef): [string, string, string] {
  return ['pdfText', pdf.blob, String(pdf.pageIndex)];
}

export async function readPdfText(store: LocalStore, pdf: PdfPageRef): Promise<PdfTextPage | null> {
  return parsePdfTextPage(await readDerived(store, pdfTextKey(pdf)));
}

async function readDerived(store: LocalStore, key: [string, string, string]): Promise<unknown> {
  try {
    return await store.tx(['derived'], 'readonly', (t) => t.objectStore('derived').get(key));
  } catch {
    return undefined;
  }
}

/** Validates a `derived` `hwr` value; anything else is `null`. */
export function parseHwrLine(value: unknown): HwrLine | null {
  if (typeof value !== 'object' || value === null) return null;
  const r = value as Record<string, unknown>;
  if (r.v !== 1 || typeof r.model !== 'string' || typeof r.text !== 'string') return null;
  const bounds = parseBox(r.bounds);
  if (bounds === null || !Array.isArray(r.strokeIds)) return null;
  const strokeIds = (r.strokeIds as readonly unknown[]).filter(
    (id): id is string => typeof id === 'string',
  );
  return { v: 1, model: r.model, text: r.text, bounds, strokeIds };
}

/** The `derived` key range of a page's handwriting lines. */
export function hwrRange(pageId: string): IDBKeyRange {
  return IDBKeyRange.bound(['hwr', pageId, ''], ['hwr', pageId, '\uffff']);
}

async function readHwrValues(store: LocalStore, pageId: string): Promise<unknown[]> {
  try {
    return await store.tx(['derived'], 'readonly', (t) =>
      t.objectStore('derived').getAll(hwrRange(pageId)),
    );
  } catch {
    return [];
  }
}

/** Valid, non-empty lines of `values`, top to bottom (then left to right). */
export function parseHwrLines(values: readonly unknown[]): HwrLine[] {
  const lines: HwrLine[] = [];
  for (const value of values) {
    const line = parseHwrLine(value);
    if (line !== null && line.text.trim().length > 0) lines.push(line);
  }
  return sortLines(lines);
}

/** A page's recognised lines, top to bottom (then left to right). */
export async function readHwrLines(store: LocalStore, pageId: string): Promise<HwrLine[]> {
  return parseHwrLines(await readHwrValues(store, pageId));
}

export function sortLines(lines: HwrLine[]): HwrLine[] {
  return lines.sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x);
}

export function hwrPlainText(lines: readonly HwrLine[]): string {
  return lines.map((line) => line.text.trim()).join('\n');
}

/**
 * Extracts one page's three text sources for the index: the reads run first, then the CPU part (the walk, validation
 * and joins) runs in one `runInSlice` call, so it never runs during contact.
 */
export async function extractPage(
  deps: SourceDeps,
  page: PageRef,
  runInSlice: RunInSlice = runNow,
): Promise<PageTextInput> {
  const [doc, pdfValue, hwrValues] = await Promise.all([
    openPage(deps, page.pageId),
    page.pdf !== undefined ? readDerived(deps.store, pdfTextKey(page.pdf)) : Promise.resolve(null),
    readHwrValues(deps.store, page.pageId),
  ]);
  try {
    return await runInSlice(() => {
      const pdf = parsePdfTextPage(pdfValue);
      const typed = doc === null ? [] : typedOfDoc(deps, doc);
      return {
        pageId: page.pageId,
        typed: typed.map((item) => item.text).join('\n'),
        pdf: pdf === null ? '' : pdfPlainText(pdf),
        hwr: hwrPlainText(parseHwrLines(hwrValues)),
      };
    });
  } finally {
    if (doc !== null) deps.docStore.release(pageDocId(page.pageId));
  }
}
