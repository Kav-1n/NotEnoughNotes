/**
 * Recognition limits and timings (B10 items 9 and 10). `docs/notes/B10.md` records the chosen values and why.
 * Type-free and import-free: `boot.ts`, the client, the worker and the UI all read it.
 */

/** B14's runtime cache for `/models/` and `/ort/` (CacheFirst): the download writes its verified entries here. */
export const MODELS_CACHE = 'nen-models';

/** The derived-data channel search listens on (`{ type: 'hwr', pageId }`, `{ type: 'hwrCleared' }`). */
export const DERIVED_CHANNEL = 'nen-derived';

/** `derived` kind of a recognised line: `['hwr', pageId, lineHash]` = `HwrLine`. */
export const HWR_KIND = 'hwr';

/**
 * `derived` kind of a notebook pass marker: `['hwrNotebook', notebookId, '']` = `{ v: 1, model, modified }`. A
 * notebook whose library `modified` map and model match its marker has nothing new to recognise.
 */
export const HWR_NOTEBOOK_KIND = 'hwrNotebook';

/** The worker terminates after this long without a request; the next request starts it again (item 9). */
export const RECOGNITION_IDLE_MS = 60_000;

/** Background recognition waits for this much quiet (no stroke contact) before each line (item 10). */
export const RECOGNITION_QUIET_MS = 2_000;

/** A worker request that never answers counts as a crash after this long (the encoder runs well under it). */
export const RECOGNITION_TIMEOUT_MS = 120_000;

/**
 * Background recognition stops for the session after this many worker failures in a row (an ORT session that cannot
 * be created fails every line the same way, and each attempt reads and hashes the whole model again).
 */
export const IDLE_FAILURE_LIMIT = 3;

/** Greedy decoding stops at end-of-sequence or after this many tokens (item 10). */
export const HWR_MAX_TOKENS = 64;

/** TrOCR's square input (`preprocessor_config.json` `size`). */
export const MODEL_INPUT_SIZE = 384;

/**
 * Segmentation thresholds, relative to the median height of the page's writing strokes (item 10):
 * - a stroke joins a line when its vertical overlap with the line's band is at least `LINE_OVERLAP_RATIO` of the
 *   smaller of its height and the median (the band is one median height around the line's mean centre);
 * - a line splits where the horizontal gap between its strokes exceeds `LINE_GAP_RATIO` medians;
 * - strokes taller than `MAX_STROKE_RATIO` medians (brackets, arrows, scribbles across lines) are skipped.
 */
export const LINE_OVERLAP_RATIO = 0.5;
export const LINE_GAP_RATIO = 3;
export const MAX_STROKE_RATIO = 6;
/** Marks under this many medians tall (dots, commas, accents) attach to the nearest line within the reach below. */
export const SMALL_MARK_RATIO = 0.5;
/** How far (in medians, centre to centre) a small mark may sit from the line it attaches to. */
export const SMALL_MARK_REACH = 1.25;
/** Heights below this (page pt) count as this, so dots and dashes do not shrink the median to nothing. */
export const MIN_STROKE_HEIGHT = 4;

/**
 * The white margin around a line's ink before it is stretched to the model's square input, as a fraction of the ink
 * height on every side (IAM line images, TrOCR's training data, are cropped close to the ink).
 */
export const RASTER_PADDING_RATIO = 0.1;

/**
 * Convert to Text (item 12) places the text box at the ink's bounds, but never narrower than B5's resize minimum
 * (`MIN_BOX_WIDTH_PT` in `features/text/handles.ts`) nor shorter than one line of the default text style (B5's insert
 * uses `size × 1.45`), so a single short mark still gets a usable box.
 */
export const CONVERT_MIN_WIDTH_PT = 48;
export const CONVERT_LINE_HEIGHT = 1.45;
