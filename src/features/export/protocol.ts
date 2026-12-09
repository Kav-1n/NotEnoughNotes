/**
 * The export plan and the `export` worker's messages (B7 item 9, ADR-0005 §3, ARCH §7.8). The main thread builds an
 * `ExportPlan` (`plan.ts`); the worker turns it into PDF bytes (`pdf/build.ts`). Worker-safe: ES2023 only, no DOM.
 */

export const EXPORT_PLAN_VERSION = 1;
/** Request type of one export build (`WorkerRequestEnvelope.type`). */
export const EXPORT_BUILD_REQUEST = 'export.build';

/** Opacity of a text highlight whose stored colour has no alpha digits (resolved on the main thread). */
export const TEXT_HIGHLIGHT_ALPHA = 0.4;

/** `asShown`: paper colour and adapted ink (default); `print`: white paper, stored light-paper ink, lighter lines. */
export type ExportStyle = 'asShown' | 'print';

export interface ExportOptions {
  readonly style: ExportStyle;
  /** P1: false omits template lines (and custom template images); strokes and text stay. */
  readonly includeLines: boolean;
}

export interface ExportFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Radians, clockwise on screen (y down), about the frame centre. */
  readonly rot: number;
}

export interface ExportRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Recorded template drawing (`recordTemplate.ts`): `ops` holds records of `TEMPLATE_OP_SIZE[code]` numbers. */
export interface ExportTemplateOps {
  /** `#RRGGBB` colours the records index. */
  readonly colors: readonly string[];
  readonly ops: Float64Array<ArrayBuffer>;
}

/**
 * Template op codes; every record starts `[code, colorIndex, alpha]`:
 * rect `x y w h`; line `x1 y1 x2 y2 width`; strokeRect `x y w h width`; circle `cx cy r`;
 * dashed line `x1 y1 x2 y2 width dash gap`.
 */
export const TEMPLATE_OP = Object.freeze({
  rect: 1,
  line: 2,
  strokeRect: 3,
  circle: 4,
  dashLine: 5,
});

/** Numbers per record, by op code (index 0 unused). */
export const TEMPLATE_OP_SIZE: readonly number[] = Object.freeze([0, 7, 8, 8, 6, 10]);

/** A stored custom template image, stretched over the page's base region. */
export interface ExportImagePlacement {
  readonly sha256: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A source PDF page drawn in the page's base region (`x y w h`, note pt). */
export interface ExportPdfPlacement {
  readonly hash: string;
  readonly pageIndex: number;
  /** Absolute clockwise rotation (`PageEntry.pdf.rotation`). */
  readonly rotation: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ExportImageItem {
  readonly sha256: string;
  readonly frame: ExportFrame;
  /** Normalised crop of the stored image, or null for the whole image. */
  readonly crop: ExportRect | null;
}

/** A resolved colour: `#RRGGBB` plus opacity 0..1. */
export interface ExportColor {
  readonly rgb: string;
  readonly alpha: number;
}

/** One measured run of typed text (B5's `exportPart`), colours resolved on the main thread. */
export interface ExportTextRun {
  readonly text: string;
  /** Font file key (B5's `fontFileKey`) of the run's face. */
  readonly fontKey: string;
  /** Inter's key for the same weight and style. */
  readonly fallbackKey: string;
  readonly sizePt: number;
  readonly color: ExportColor;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly highlight: ExportColor | null;
  /** `https:`, `http:` or `mailto:` only (B5's `isSafeLinkHref`; others are dropped on the main thread). */
  readonly link: string | null;
  readonly markerText: string | null;
  /** Frame-local pt, unrotated, one per line fragment. */
  readonly boxes: readonly ExportRect[];
}

export interface ExportTextItem {
  readonly frame: ExportFrame;
  readonly runs: readonly ExportTextRun[];
}

/** Strokes in z order as codec v1 records packed into one buffer. */
export interface ExportStrokes {
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** `count + 1` offsets into `bytes`. */
  readonly offsets: Uint32Array<ArrayBuffer>;
}

export interface ExportPagePlan {
  readonly pageId: string;
  /** Effective page size in pt (B4's `effectivePageSize`, extended margin included). */
  readonly width: number;
  readonly height: number;
  /** Ink tone of the page as shown (pens and highlighters). */
  readonly tone: 'light' | 'dark';
  /** Paper surface colour `#RRGGBB` (white in print style). */
  readonly surface: string;
  /** Dark paper for pen adaptation (`paperTokensFor(paper).surface`). */
  readonly darkPaperHex: string;
  /** Template lines (B4's procedural render, surface fill first); null when there are none or `includeLines` is off. */
  readonly template: ExportTemplateOps | null;
  /** The extended margin's divider (`renderMarginExtension`), drawn over the background; null when absent or off. */
  readonly divider: ExportTemplateOps | null;
  readonly customImage: ExportImagePlacement | null;
  readonly pdf: ExportPdfPlacement | null;
  readonly images: readonly ExportImageItem[];
  readonly strokes: ExportStrokes;
  readonly texts: readonly ExportTextItem[];
  /** Items skipped on the main thread (unknown kind, failed `exportPart`, missing blob). */
  readonly skippedItems: number;
}

export interface ExportSource {
  readonly hash: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  /** The session password of an encrypted source (never stored). */
  readonly password: string | null;
}

export interface ExportImageBytes {
  readonly sha256: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mime: 'image/jpeg' | 'image/png';
}

export interface ExportFontBytes {
  readonly key: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** A PNG made on the main thread for something pdf-lib cannot write (see `ExportNeeds`). */
export interface ExportRaster {
  readonly key: string;
  readonly png: Uint8Array<ArrayBuffer>;
  readonly widthPx: number;
  readonly heightPx: number;
}

export interface ExportPlan {
  readonly v: typeof EXPORT_PLAN_VERSION;
  readonly meta: {
    readonly title: string;
    /** Creation and modification date of the file (`deps.clock`). */
    readonly createdAtMs: number;
  };
  readonly options: ExportOptions;
  readonly pages: readonly ExportPagePlan[];
  readonly sources: readonly ExportSource[];
  readonly images: readonly ExportImageBytes[];
  readonly fonts: readonly ExportFontBytes[];
  readonly rasters: readonly ExportRaster[];
}

/** A run the worker cannot write with an embedded font: rasterise every box at 300 dpi. */
export interface ExportRunRef {
  readonly page: number;
  readonly text: number;
  readonly run: number;
}

/** Raster key of one source page. */
export function sourceRasterKey(hash: string, pageIndex: number, rotation: number): string {
  return `s:${hash}:${String(pageIndex)}:${String(rotation)}`;
}

/** Raster key of one box of one run. */
export function runRasterKey(ref: ExportRunRef, box: number): string {
  return `t:${String(ref.page)}:${String(ref.text)}:${String(ref.run)}:${String(box)}`;
}

export interface ExportSkipped {
  /** Strokes failing decode or `canRender` (`D3`). */
  readonly strokes: number;
  /** Items skipped on the main thread or in the worker (missing or unreadable bytes). */
  readonly items: number;
}

export type ExportWorkerResult =
  | { readonly type: 'progress'; readonly done: number; readonly total: number }
  | {
      readonly type: 'needs';
      /** Sources pdf-lib cannot load (encrypted beyond the session password, or damaged). */
      readonly sources: readonly string[];
      readonly runs: readonly ExportRunRef[];
      /** The plan, handed back with its buffers so the main thread can add rasters and send it again. */
      readonly plan: ExportPlan;
    }
  | {
      readonly type: 'done';
      readonly pdf: Uint8Array<ArrayBuffer>;
      readonly skipped: ExportSkipped;
    };

/** Every distinct `ArrayBuffer` in a plan, for `postMessage` transfer lists. */
export function planTransferables(plan: ExportPlan): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  for (const page of plan.pages) {
    out.add(page.strokes.bytes.buffer);
    out.add(page.strokes.offsets.buffer);
    if (page.template !== null) out.add(page.template.ops.buffer);
    if (page.divider !== null) out.add(page.divider.ops.buffer);
  }
  for (const s of plan.sources) out.add(s.bytes.buffer);
  for (const i of plan.images) out.add(i.bytes.buffer);
  for (const f of plan.fonts) out.add(f.bytes.buffer);
  for (const r of plan.rasters) out.add(r.png.buffer);
  return [...out];
}
