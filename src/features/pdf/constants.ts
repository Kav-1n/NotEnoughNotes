/** B7 PDF limits and identifiers (PRD §5.8, ADR-0005 §2). Plain data: safe in the library entry. */

/** Most pages a PDF may have to be imported (`PDF-1`). */
export const PDF_MAX_PAGES = 2000;
/** Pages written per transaction before yielding to the scheduler (`D5` writes). */
export const PDF_IMPORT_BATCH = 25;
export const PDF_MIME = 'application/pdf';
/** `AssetEntry.kind` of an imported PDF. */
export const PDF_ASSET_KIND = 'pdf';

/** Concurrent pdf.js page renders (the rest queue). */
export const MAX_CONCURRENT_RENDERS = 2;
/** Longest side of a whole-page raster; deeper zooms render tiles of the visible rect instead. */
export const WHOLE_PAGE_MAX_PX = 4096;
/** Upper bound of B7's own raster cache (the engine pool is not exposed to backgrounds). */
export const RASTER_POOL_BYTES = 96 * 1024 * 1024;
/** Pages within this distance of the current page keep their renders (others are cancelled). */
export const HOT_RADIUS = 2;
/** Pages farther than this from the current page drop pdf.js page resources (`page.cleanup()`). */
export const CLEANUP_RADIUS = 1;
/** Side of the downsampled raster used to classify a page's tone. */
export const TONE_SAMPLE_PX = 32;
/** Mean relative luminance below which a PDF page counts as dark (ink resolves for dark paper; never inverted). */
export const DARK_LUMINANCE = 0.4;
/** How long an unused `PDFDocumentProxy` stays open before `loadingTask.destroy()`. */
export const DOC_IDLE_GRACE_MS = 30_000;

/** `derived` store kind for extracted PDF text (`PdfTextPage` v1, R3). */
export const PDF_TEXT_KIND = 'pdfText';
/** Broadcast channel B7 posts `{ type: 'pdfText', blobHash, pageIndex }` on after each commit (R3). */
export const DERIVED_CHANNEL = 'nen-derived';

/**
 * Longest side of a PDF page-1 template raster. Restates B4's `MAX_CUSTOM_TEMPLATE_DIM_PX`.
 * TODO(R5a): import it from `@/features/templates` once B4-fix2 exports it.
 */
export const TEMPLATE_MAX_DIM_PX = 4096;
