/**
 * Search constants shared by the core, the main-thread runtime and the UI. No imports: the runtime chunk reads them
 * without pulling `minisearch` (which only the worker and the in-process fallback load).
 */

/** Bump when the index shape changes: older records rebuild (B10 item 4). */
export const INDEX_VERSION = 1;
/** A page re-extracts this long after its last change (item 4). */
export const INDEX_DEBOUNCE_MS = 2_000;
/** The holder tab writes changed records at most this often, and on `pagehide` (item 4). */
export const PERSIST_INTERVAL_MS = 30_000;
/** Index-changed notifications (find bars and Library results re-query) are coalesced over this window. */
export const INDEX_CHANGED_COALESCE_MS = 300;
/** A worker request without a reply after this long counts as a crash (item 2). */
export const REQUEST_TIMEOUT_MS = 30_000;
/** Characters of context in a result snippet (07 §1.2). */
export const SNIPPET_WIDTH = 120;
/** The Web Lock held by the one tab that persists the index and recognises handwriting (R4). */
export const INDEX_LOCK_NAME = 'nen-index';
/** Cross-tab channel for derived text (B7 `pdfText`, B10 `hwr`; Seams). */
export const DERIVED_CHANNEL = 'nen-derived';
/** The find bar runs its query this long after the last keystroke (item 6). */
export const FIND_DEBOUNCE_MS = 150;
/** The find bar stops collecting hits here (a one-letter query in a huge notebook stays responsive). */
export const FIND_MAX_HITS = 5_000;
/** Centring a hit animates over the smooth-spring duration (`--motion-smooth-duration`, 07 §2.1). */
export const FIND_JUMP_MS = 425;
