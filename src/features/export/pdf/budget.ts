/**
 * PRD §5.8 `PDF-2`, the size budget of an exported PDF (B7f; the measurements are in `docs/notes/B7f.md`). The counted
 * part of a file (everything but its image streams and font objects, and the pencil's strokes, which R9 leaves out) is
 * at most `sourceFactor` times the source PDF's bytes, plus `variableStrokeBytes` per variable-width stroke (the
 * ballpoint's pressure, the fountain pen's nib angle) and `uniformStrokeBytes` per uniform-width stroke (the
 * fineliner, and the highlighter's chisel, which pressure never widens). Study Tape has no share yet: neither the
 * bench nor the E2E row draws it. The `[PDF-2]` E2E row and the export bench (`pdfExport.bench.ts`) both read this
 * constant. No imports: the E2E specs load this file directly.
 *
 * Each family's bytes per stroke are the most the bench measured at the pens' default widths, plus 25 %, rounded up to
 * 10 B. The most per family, in the file: the ballpoint's handwritten words (415 B, filled outlines) and the
 * fineliner's words at its default 2 pt (285 B when the budget was set, with straight centrelines; 268 B with the
 * cubic ones: a little under half of these words keep their filled outline, because their centreline would lie more
 * than 0.5 pt from the engine's outline in a tight loop). The headroom covers what the bench's 48-sample words leave
 * out: longer strokes, pages whose varied content Flate compresses less well, and later changes to the engine's pens.
 * The bench's 20-page notebook filled 0.72 of its budget then; B7g's outline refit brought that to about half (the
 * measurements are in `docs/notes/B7g.md`), and the factors stayed as they were.
 */

/** `PDF-2`'s factors. Bytes per stroke: 1 KB per 1,000 strokes is 1 B per stroke. */
export interface PdfSizeBudget {
  /** The counted part may hold this many times the source PDF's bytes. */
  readonly sourceFactor: number;
  /** Bytes per variable-width stroke: ballpoint, fountain pen. */
  readonly variableStrokeBytes: number;
  /** Bytes per uniform-width stroke: fineliner, highlighter. */
  readonly uniformStrokeBytes: number;
}

export const PDF_SIZE_BUDGET: PdfSizeBudget = Object.freeze({
  sourceFactor: 2,
  variableStrokeBytes: 520,
  uniformStrokeBytes: 360,
});

/** The most bytes the counted part of an export may hold: `PDF_SIZE_BUDGET` applied to its source and strokes. */
export function pdfSizeBudget(
  sourceBytes: number,
  variableStrokes: number,
  uniformStrokes: number,
): number {
  return (
    PDF_SIZE_BUDGET.sourceFactor * sourceBytes +
    PDF_SIZE_BUDGET.variableStrokeBytes * variableStrokes +
    PDF_SIZE_BUDGET.uniformStrokeBytes * uniformStrokes
  );
}
