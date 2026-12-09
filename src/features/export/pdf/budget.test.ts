import { describe, expect, it } from 'vitest';
import { PDF_SIZE_BUDGET, pdfSizeBudget } from './budget';

describe('PDF_SIZE_BUDGET (PRD PDF-2, B7f)', () => {
  it('holds the proposed factors, frozen', () => {
    expect(PDF_SIZE_BUDGET).toEqual({
      sourceFactor: 2,
      variableStrokeBytes: 520,
      uniformStrokeBytes: 360,
    });
    expect(Object.isFrozen(PDF_SIZE_BUDGET)).toBe(true);
    // The centrelines make a uniform-width stroke cheaper than a variable-width one.
    expect(PDF_SIZE_BUDGET.uniformStrokeBytes).toBeLessThan(PDF_SIZE_BUDGET.variableStrokeBytes);
  });

  it('adds the source share and each family’s strokes', () => {
    expect(pdfSizeBudget(0, 0, 0)).toBe(0);
    expect(pdfSizeBudget(1000, 0, 0)).toBe(2000);
    expect(pdfSizeBudget(0, 1000, 0)).toBe(520_000);
    expect(pdfSizeBudget(0, 0, 1000)).toBe(360_000);
    // The [PDF-2] E2E row: six ballpoint strokes and one highlighter swipe on a source PDF.
    expect(pdfSizeBudget(5000, 6, 1)).toBe(2 * 5000 + 6 * 520 + 360);
  });
});
