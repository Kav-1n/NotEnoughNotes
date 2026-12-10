/**
 * The export plan (B7 item 9, ADR-0005 §3): reads one notebook's pages on the main thread and turns them into the
 * `ExportPlan` the export worker writes. Everything that needs the DOM or the model happens here: B4's template lines
 * (recorded), B5's measured text runs, item bytes, source PDF bytes and the tone of ink on dark PDF pages. Docs are
 * opened one page at a time and always released; nothing is written to the notebook.
 *
 * Zero data loss transparency: every item the plan cannot carry (unknown kind, failing `exportPart`, missing or
 * unreadable bytes) is counted in `skippedItems` and reported on the ready card.
 */
import { THEME_COLORS } from '@/design/tokens';
import type { ExportEnv, ExportItem, ItemKindRegistry } from '@/engine';
import { resolveInkColor, splitInkHex } from '@/ink';
import {
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type ItemRecord,
  type LibraryAccessor,
  type ModelContext,
  type PageAccessor,
  type PageEntry,
} from '@/model';
import {
  hasSessionPassword,
  pdfTargetOf,
  renderPdfPageTones,
  sessionPassword,
} from '@/features/pdf';
import {
  getPageMarginGeometry,
  paperTokensFor,
  paperTone,
  parseTemplateSpec,
} from '@/features/templates';
import { fontFileKey, isSafeLinkHref, type NoteFace } from '@/features/text';
import type { BlobStore, DocStore } from '@/storage';
import { t } from '@/ui/strings';
import { canvasBlob } from './client';
import type { FontFiles } from './fontFiles';
import {
  EXPORT_PLAN_VERSION,
  ExportCapError,
  MAX_SELECTION_EXPORT_BYTES,
  MAX_SELECTION_EXPORT_ITEMS,
  MAX_SELECTION_EXPORT_STROKES,
  TEXT_HIGHLIGHT_ALPHA,
  cropBox,
  type ExportColor,
  type ExportFontBytes,
  type ExportFrame,
  type ExportImageBytes,
  type ExportImageItem,
  type ExportOptions,
  type ExportPagePlan,
  type ExportPdfPlacement,
  type ExportPlan,
  type ExportRect,
  type ExportSelection,
  type ExportSource,
  type ExportStrokes,
  type ExportTextItem,
  type ExportTextRun,
} from './protocol';
import { recordDivider, recordTemplate } from './recordTemplate';

/** Fetches a blob that is not on this device yet (B7 `requestBlob`, injected by the sync layer). */
export type RequestBlob = (
  sha256: string,
  priority: 'visible' | 'soon' | 'background',
) => Promise<Blob>;

/** The slice of the app services the plan reads. */
export interface ExportPlanServices {
  readonly docStore: Pick<DocStore, 'open' | 'release'>;
  readonly blobStore: Pick<BlobStore, 'get'>;
  readonly model: ModelContext;
  readonly library: { readonly accessor: Pick<LibraryAccessor, 'notebooks'> };
  readonly items: Pick<ItemKindRegistry, 'get'>;
}

export type PdfTones = typeof renderPdfPageTones;

export interface ExportPlanDeps {
  readonly services: ExportPlanServices;
  readonly fonts: FontFiles;
  readonly requestBlob?: RequestBlob | undefined;
  /** Test seam: the tone of source PDF pages (default: a small pdf.js render). */
  readonly pdfTones?: PdfTones | undefined;
  /** Test seam: converts image bytes that are neither PNG nor JPEG to PNG. */
  readonly toPng?: ((blob: Blob) => Promise<Uint8Array<ArrayBuffer>>) | undefined;
}

export interface ExportPlanRequest {
  readonly notebookId: string;
  /** Pages to export in notebook order; null exports every page. */
  readonly pageIds: readonly string[] | null;
  readonly options: ExportOptions;
  readonly createdAtMs: number;
  /**
   * C2: plan only these strokes and items of their page, cropped to the bounds plus the margin; over a cap it
   * rejects with `ExportCapError` before packing strokes or reading bytes past the cap. `pageIds` is ignored.
   */
  readonly selection?: ExportSelection | null | undefined;
  readonly signal?: AbortSignal | undefined;
  /** Pages planned so far. */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
}

export interface ExportPlanResult {
  readonly plan: ExportPlan;
  /** A source PDF is encrypted: its pages may export as 300 dpi rasters (`export.encryptedNote`). */
  readonly encrypted: boolean;
}

/** The fields of B5's `MeasuredTextRun` beyond the engine's base type, read structurally. */
interface RunLike {
  readonly text: string;
  readonly font: string;
  readonly sizePt: number;
  readonly color: string;
  readonly boxes: readonly ExportRect[];
  readonly face?: unknown;
  readonly weight?: unknown;
  readonly style?: unknown;
  readonly underline?: unknown;
  readonly strike?: unknown;
  readonly highlight?: unknown;
  readonly link?: unknown;
  readonly markerText?: unknown;
}

interface TextDraft {
  readonly frame: ExportFrame;
  readonly runs: readonly RunLike[];
}

interface PageDraft {
  readonly entry: PageEntry;
  readonly base: Omit<ExportPagePlan, 'tone' | 'texts' | 'skippedItems'>;
  tone: 'light' | 'dark';
  readonly texts: readonly TextDraft[];
  skippedItems: number;
}

const NOTE_FACES: ReadonlySet<string> = new Set([
  'inter',
  'newsreader',
  'jetbrains-mono',
  'patrick-hand',
]);
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** Throws an `AbortError` once `signal` has aborted. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new DOMException('Export cancelled', 'AbortError');
}

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

/** The PNG or JPEG mime of `bytes` by their signature, or null for anything else. */
export function sniffImageMime(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (startsWith(bytes, PNG_MAGIC)) return 'image/png';
  if (startsWith(bytes, JPEG_MAGIC)) return 'image/jpeg';
  return null;
}

const ENCRYPT_KEY = Array.from('/Encrypt', (c) => c.charCodeAt(0));
const ENCRYPT_SCAN_BYTES = 65_536;

function includesKey(bytes: Uint8Array, from: number, to: number): boolean {
  const [first] = ENCRYPT_KEY;
  for (let i = Math.max(0, from); i <= to - ENCRYPT_KEY.length; i++) {
    if (bytes[i] !== first) continue;
    if (ENCRYPT_KEY.every((b, k) => bytes[i + k] === b)) return true;
  }
  return false;
}

/**
 * Whether a PDF declares encryption: `/Encrypt` in its first or last 64 KiB, where the trailer and the cross-reference
 * stream of ordinary, linearised and incrementally updated files sit. A heuristic for the sheet's note only.
 */
export function looksEncrypted(bytes: Uint8Array): boolean {
  const n = bytes.length;
  if (n <= 2 * ENCRYPT_SCAN_BYTES) return includesKey(bytes, 0, n);
  return includesKey(bytes, 0, ENCRYPT_SCAN_BYTES) || includesKey(bytes, n - ENCRYPT_SCAN_BYTES, n);
}

/**
 * Whether any source PDF of `pages` is encrypted (a session password, or `/Encrypt` near either end of its local
 * blob), for the sheet's `export.encryptedNote` before anything is prepared. Reads at most 128 KiB per source.
 */
export async function hasEncryptedSource(
  services: Pick<ExportPlanServices, 'blobStore'>,
  pages: readonly PageEntry[],
): Promise<boolean> {
  const hashes = new Set<string>();
  for (const page of pages) {
    const target = pdfTargetOf(page);
    if (target !== null) hashes.add(target.hash);
  }
  for (const hash of hashes) {
    if (hasSessionPassword(hash)) return true;
    const blob = await services.blobStore.get(hash);
    if (blob === null) continue;
    const head = new Uint8Array(await blob.slice(0, ENCRYPT_SCAN_BYTES).arrayBuffer());
    if (looksEncrypted(head)) return true;
    if (blob.size > ENCRYPT_SCAN_BYTES) {
      const tail = new Uint8Array(await blob.slice(-ENCRYPT_SCAN_BYTES).arrayBuffer());
      if (looksEncrypted(tail)) return true;
    }
  }
  return false;
}

/** Decodes any image the browser reads and re-encodes it as PNG. */
async function canvasToPng(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('2d canvas unavailable');
    ctx.drawImage(bitmap, 0, 0);
    const png = await canvasBlob(canvas);
    canvas.width = 0;
    canvas.height = 0;
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

function frameOf(frame: ItemRecord['frame']): ExportFrame {
  return { x: frame.x, y: frame.y, w: frame.w, h: frame.h, rot: frame.rot };
}

/** A resolved `#RRGGBB[AA]` as an `ExportColor`; `defaultAlpha` applies when there are no alpha digits. */
function exportColor(hex: string, defaultAlpha = 1): ExportColor {
  try {
    const { rgb, alpha } = splitInkHex(hex);
    return { rgb, alpha: alpha === '' ? defaultAlpha : parseInt(alpha, 16) / 255 };
  } catch {
    return { rgb: '#000000', alpha: defaultAlpha };
  }
}

function resolveTextColor(
  stored: string,
  tone: 'light' | 'dark',
  role: 'pen' | 'highlighter',
): string {
  try {
    // As B5 renders it: the stored light-paper colour, adapted on dark paper (no paper-specific target).
    return resolveInkColor(stored, tone, role);
  } catch {
    return stored;
  }
}

function asFace(run: RunLike): NoteFace {
  const face = typeof run.face === 'string' ? run.face : run.font;
  return NOTE_FACES.has(face) ? (face as NoteFace) : 'inter';
}

/** One B5 run → the worker's run, colours resolved for the page tone (print style: light-paper ink). */
export function exportTextRun(run: RunLike, tone: 'light' | 'dark'): ExportTextRun {
  const weight = run.weight === 700 ? 700 : 400;
  const style = run.style === 'italic' ? 'italic' : 'normal';
  const link = isSafeLinkHref(run.link) ? run.link.trim() : null;
  const accent = tone === 'dark' ? THEME_COLORS.dark.accent.solid : THEME_COLORS.light.accent.solid;
  const highlight =
    typeof run.highlight === 'string' && run.highlight !== ''
      ? exportColor(resolveTextColor(run.highlight, tone, 'highlighter'), TEXT_HIGHLIGHT_ALPHA)
      : null;
  return {
    text: run.text,
    fontKey: fontFileKey(asFace(run), weight, style),
    fallbackKey: fontFileKey('inter', weight, style),
    sizePt: run.sizePt,
    color:
      link !== null ? exportColor(accent) : exportColor(resolveTextColor(run.color, tone, 'pen')),
    underline: run.underline === true,
    strike: run.strike === true,
    highlight,
    link,
    markerText: typeof run.markerText === 'string' ? run.markerText : null,
    boxes: run.boxes.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h })),
  };
}

/** Packs the page's strokes (codec records) in id order; the worker sorts them like the engine. */
export function packStrokes(page: Pick<PageAccessor, 'stroke' | 'strokeIds'>): ExportStrokes {
  const records: Uint8Array[] = [];
  let total = 0;
  for (const id of page.strokeIds().sort()) {
    const bytes = page.stroke(id);
    if (bytes === null) continue;
    records.push(bytes);
    total += bytes.byteLength;
  }
  const bytes = new Uint8Array(total);
  const offsets = new Uint32Array(records.length + 1);
  let at = 0;
  records.forEach((r, i) => {
    bytes.set(r, at);
    at += r.byteLength;
    offsets[i + 1] = at;
  });
  return { bytes, offsets };
}

/** The notebook's title for exports and file names (`library.untitled` when blank or unknown). */
export function notebookTitle(
  library: { readonly accessor: Pick<LibraryAccessor, 'notebooks'> },
  notebookId: string,
): string {
  const title = library.accessor.notebooks.get(notebookId)?.title.trim() ?? '';
  return title !== '' ? title : t('library.untitled');
}

export interface NotebookPages {
  readonly title: string;
  /** Live pages in notebook order. */
  readonly pages: readonly PageEntry[];
}

/** Reads the notebook's live pages (opening and releasing its doc) and its title. */
export async function readNotebook(
  services: Pick<ExportPlanServices, 'docStore' | 'model' | 'library'>,
  notebookId: string,
): Promise<NotebookPages> {
  const docId = notebookDocId(notebookId);
  const doc = await services.docStore.open(docId);
  try {
    return {
      title: notebookTitle(services.library, notebookId),
      pages: notebookOf(doc, services.model).pages.list(),
    };
  } finally {
    services.docStore.release(docId);
  }
}

/** Builds the export plan of one notebook. Rejects with an `AbortError` when `signal` aborts. */
export async function buildExportPlan(
  deps: ExportPlanDeps,
  request: ExportPlanRequest,
): Promise<ExportPlanResult> {
  const { services, fonts } = deps;
  const { options, signal } = request;
  // C2 review minor 2: a cancel before the plan starts reads nothing.
  throwIfAborted(signal);
  const print = options.style === 'print';
  const selection = request.selection ?? null;
  if (selection !== null) {
    if (selection.strokeIds.length > MAX_SELECTION_EXPORT_STROKES)
      throw new ExportCapError('strokes');
    if (selection.itemIds.length > MAX_SELECTION_EXPORT_ITEMS) throw new ExportCapError('items');
  }
  /** Bytes a selection plan carries so far (C2's byte cap); whole notebooks are not capped. */
  let planBytes = 0;
  function countBytes(size: number): void {
    planBytes += size;
    if (selection !== null && planBytes > MAX_SELECTION_EXPORT_BYTES)
      throw new ExportCapError('bytes');
  }

  const blobCache = new Map<string, Promise<Blob | null>>();
  function readBlob(sha256: string): Promise<Blob | null> {
    let pending = blobCache.get(sha256);
    if (pending === undefined) {
      pending = (async () => {
        const local = await services.blobStore.get(sha256);
        if (local !== null) return local;
        if (deps.requestBlob === undefined) return null;
        try {
          return await deps.requestBlob(sha256, 'background');
        } catch {
          return null;
        }
      })();
      blobCache.set(sha256, pending);
    }
    return pending;
  }

  const images = new Map<string, ExportImageBytes | null>();
  /** Loads an image's bytes once per plan (PNG or JPEG, anything else converted); false when unreadable. */
  async function addImage(sha256: string): Promise<boolean> {
    if (!images.has(sha256)) {
      let entry: ExportImageBytes | null = null;
      const blob = await readBlob(sha256);
      if (blob !== null) {
        countBytes(blob.size);
        try {
          let bytes = new Uint8Array(await blob.arrayBuffer());
          let mime = sniffImageMime(bytes);
          if (mime === null) {
            bytes = await (deps.toPng ?? canvasToPng)(blob);
            mime = 'image/png';
          }
          entry = { sha256, bytes, mime };
        } catch {
          entry = null;
        }
      }
      images.set(sha256, entry);
    }
    return images.get(sha256) !== null;
  }

  const sources = new Map<string, ExportSource | null>();
  async function addSource(hash: string): Promise<boolean> {
    if (!sources.has(hash)) {
      const blob = await readBlob(hash);
      let source: ExportSource | null = null;
      if (blob !== null) {
        countBytes(blob.size);
        try {
          source = {
            hash,
            bytes: new Uint8Array(await blob.arrayBuffer()),
            password: sessionPassword(hash),
          };
        } catch {
          source = null;
        }
      }
      sources.set(hash, source);
    }
    return sources.get(hash) !== null;
  }

  const env = (page: PageAccessor): ExportEnv => ({
    page,
    async readBlob(sha256) {
      const blob = await readBlob(sha256);
      if (blob === null) throw new Error(`blob ${sha256} unavailable`);
      return blob;
    },
    fontBytes: (face, weight, style) => fonts.faceBytes(face, weight, style),
  });

  // 1. The notebook's pages and title.
  const { title, pages: all } = await readNotebook(services, request.notebookId);
  const wanted =
    selection !== null
      ? new Set([selection.pageId])
      : request.pageIds === null
        ? null
        : new Set(request.pageIds);
  const entries = all.filter((p) => wanted === null || wanted.has(p.id));

  // 2. One draft per page.
  const drafts: PageDraft[] = [];
  for (const entry of entries) {
    throwIfAborted(signal);
    drafts.push(await draftPage(entry));
    request.onProgress?.(drafts.length, entries.length);
  }

  async function draftPage(entry: PageEntry): Promise<PageDraft> {
    const paper = entry.paper;
    const tokens = paperTokensFor(paper);
    const geometry = getPageMarginGeometry(entry);
    const spec = parseTemplateSpec(entry.template);
    const templatePage = { size: entry.size, paper, template: entry.template };
    let skippedItems = 0;

    let pdf: ExportPdfPlacement | null = null;
    const target = pdfTargetOf(entry);
    // C2: a selection without paper lines leaves the source page out entirely (no bytes, no raster).
    if (target !== null && (selection === null || options.includeLines)) {
      if (await addSource(target.hash)) {
        pdf = {
          hash: target.hash,
          pageIndex: target.pageIndex,
          rotation: target.rotation,
          x: 0,
          y: 0,
          w: target.widthPt,
          h: target.heightPt,
        };
      } else {
        skippedItems++;
      }
    }

    let customImage: ExportPagePlan['customImage'] = null;
    if (target === null && options.includeLines && spec.kind === 'custom') {
      if (await addImage(spec.blob)) {
        customImage = {
          sha256: spec.blob,
          x: 0,
          y: 0,
          w: geometry.baseWidthPt,
          h: geometry.heightPt,
        };
      } else {
        skippedItems++;
      }
    }

    const pgDocId = pageDocId(entry.id);
    const pgDoc = await services.docStore.open(pgDocId);
    try {
      const page = pageOf(pgDoc, services.model);
      let strokes: ExportStrokes;
      let itemIds: ReadonlySet<string> | null = null;
      if (selection === null) {
        strokes = packStrokes(page);
      } else {
        const ids = new Set(selection.strokeIds);
        const selected = page.strokeIds().filter((id) => ids.has(id));
        for (const id of selected) countBytes(page.stroke(id)?.byteLength ?? 0);
        strokes = packStrokes({ stroke: (id) => page.stroke(id), strokeIds: () => selected });
        itemIds = new Set(selection.itemIds);
      }
      const imageItems: ExportImageItem[] = [];
      const texts: TextDraft[] = [];
      const pageEnv = env(page);
      for (const item of page.items()) {
        if (itemIds !== null && !itemIds.has(item.id)) continue;
        if (item.deleted !== undefined || page.isDeleted(item.id)) continue;
        throwIfAborted(signal);
        const kind = services.items.get(item.kind);
        let part: ExportItem;
        try {
          if (kind === undefined) throw new Error(`no item kind ${item.kind}`);
          part = await kind.exportPart(item, pageEnv);
        } catch {
          skippedItems++;
          continue;
        }
        if (part.kind === 'image') {
          if (await addImage(part.sha256)) {
            imageItems.push({ sha256: part.sha256, frame: frameOf(part.frame), crop: part.crop });
          } else {
            skippedItems++;
          }
        } else {
          texts.push({ frame: frameOf(part.frame), runs: part.runs });
        }
      }
      return {
        entry,
        base: {
          pageId: entry.id,
          width: entry.size.w,
          height: entry.size.h,
          surface: print ? '#FFFFFF' : tokens.surface,
          darkPaperHex: tokens.surface,
          template:
            options.includeLines && target === null
              ? recordTemplate(templatePage, options.style)
              : null,
          divider: options.includeLines ? recordDivider(templatePage, options.style) : null,
          customImage,
          pdf,
          images: imageItems,
          strokes,
          ...(selection !== null && { crop: cropBox(selection.bounds, entry.size) }),
        },
        tone: print ? 'light' : paperTone(paper),
        texts,
        skippedItems,
      };
    } finally {
      services.docStore.release(pgDocId);
    }
  }

  // 3. Ink on a dark PDF page keeps its dark-paper colours, as shown (only pages with ink or text need the render).
  if (!print) {
    const byHash = new Map<string, PageDraft[]>();
    for (const d of drafts) {
      const p = d.base.pdf;
      if (p === null || (d.base.strokes.offsets.length <= 1 && d.texts.length === 0)) continue;
      const list = byHash.get(p.hash) ?? [];
      list.push(d);
      byHash.set(p.hash, list);
    }
    const tones = deps.pdfTones ?? renderPdfPageTones;
    for (const [hash, list] of byHash) {
      throwIfAborted(signal);
      const source = sources.get(hash);
      if (source === undefined || source === null) continue;
      try {
        const result = await tones(
          source.bytes,
          list.map((d) => ({
            pageIndex: d.base.pdf?.pageIndex ?? 0,
            rotation: d.base.pdf?.rotation ?? 0,
          })),
          { password: source.password, ...(signal === undefined ? {} : { signal }) },
        );
        list.forEach((d, i) => {
          d.tone = result[i] ?? 'light';
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        for (const d of list) d.tone = 'light';
      }
    }
  }

  // 4. Text runs with resolved colours, and the font files they use.
  const fontKeys = new Set<string>();
  const pages: ExportPagePlan[] = drafts.map((d) => {
    const texts: ExportTextItem[] = d.texts.map((item) => ({
      frame: item.frame,
      runs: item.runs.map((run) => {
        const out = exportTextRun(run, d.tone);
        if (out.boxes.length > 0) {
          fontKeys.add(out.fontKey);
          fontKeys.add(out.fallbackKey);
        }
        return out;
      }),
    }));
    return { ...d.base, tone: d.tone, texts, skippedItems: d.skippedItems };
  });
  const fontBytes: ExportFontBytes[] = [];
  for (const key of [...fontKeys].sort()) {
    throwIfAborted(signal);
    const bytes = await fonts.bytes(key);
    if (bytes !== null) {
      countBytes(bytes.byteLength);
      fontBytes.push({ key, bytes });
    }
  }

  const planSources = [...sources.values()].filter((s): s is ExportSource => s !== null);
  return {
    plan: {
      v: EXPORT_PLAN_VERSION,
      meta: { title, createdAtMs: request.createdAtMs },
      options,
      pages,
      sources: planSources,
      images: [...images.values()].filter((i): i is ExportImageBytes => i !== null),
      fonts: fontBytes,
      rasters: [],
    },
    encrypted: planSources.some((s) => hasSessionPassword(s.hash) || looksEncrypted(s.bytes)),
  };
}
