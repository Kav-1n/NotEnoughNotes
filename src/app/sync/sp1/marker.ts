/**
 * The SP1a check page's root element id (B11w, SP1a amendment 2026-12-08). Every SP1a chunk holds it, so
 * `scripts/check-dist.ts` fails any `dist/` that contains it: the page exists only in builds made with
 * `VITE_NEN_SP1=1`. DOM-free on purpose (the Node scripts import it).
 */
export const SP1_DIST_MARKER = 'nen-sp1a-check-page';
