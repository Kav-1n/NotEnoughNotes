/**
 * Template writing in the worker (B7 item 9): each recorded op becomes vector operators (dots are zero-length
 * round-capped lines, dashed dividers carry their dash), the graphics-state cache writes repeated colours and widths
 * once, and an unknown or truncated record ends the walk inside the same `q … Q` pair.
 */
import { describe, expect, it } from 'vitest';
import { TEMPLATE_OP, type ExportTemplateOps } from '../protocol';
import { ContentWriter, rgbComponents } from './content';
import { writeTemplate, type TemplateNames } from './template';

const RULE = '#E4E1EE';
const SURFACE = '#FFFFFF';

function write(
  colors: readonly string[],
  ops: readonly number[],
): { lines: string[]; alphas: number[] } {
  const alphas: number[] = [];
  const names: TemplateNames = {
    alpha(alpha) {
      alphas.push(alpha);
      return `/GA${String(alpha)}`;
    },
  };
  const w = new ContentWriter();
  const template: ExportTemplateOps = { colors, ops: new Float64Array(ops) };
  writeTemplate(w, template, names);
  return { lines: new TextDecoder().decode(w.bytes()).split('\n'), alphas };
}

describe('writeTemplate', () => {
  it('writes every op kind as vector operators with the state cache', () => {
    const { lines, alphas } = write(
      [SURFACE, RULE],
      [
        ...[TEMPLATE_OP.rect, 0, 1, 0, 0, 612, 792],
        ...[TEMPLATE_OP.line, 1, 0.65, 36, 72.04, 576, 72.04, 0.75],
        ...[TEMPLATE_OP.line, 1, 0.65, 36, 96, 576, 96, 0.75],
        ...[TEMPLATE_OP.strokeRect, 1, 1, 330, 90, 10, 10, 0.75],
        ...[TEMPLATE_OP.circle, 0, 1, 30, 40, 1.2],
        ...[TEMPLATE_OP.dashLine, 1, 1, 400, 0, 400, 800, 1.5, 6, 4],
      ],
    );
    expect(lines).toEqual([
      'q',
      '/GA1 gs',
      `${rgbComponents(SURFACE)} rg`,
      '0 0 612 792 re f',
      '/GA0.65 gs',
      `${rgbComponents(RULE)} RG`,
      '0.75 w',
      '36 72 m 576 72 l S',
      '36 96 m 576 96 l S',
      '/GA1 gs',
      '330 90 10 10 re S',
      `${rgbComponents(SURFACE)} RG`,
      '2.4 w',
      '1 J',
      '30 40 m 30 40 l S',
      `${rgbComponents(RULE)} RG`,
      '1.5 w',
      '0 J',
      '[6 4] 0 d',
      '400 0 m 400 800 l S',
      'Q',
    ]);
    expect(alphas).toEqual([1, 0.65, 0.65, 1, 1, 1]);
  });

  it('clears a dash before a solid line and keeps tiny dots visible', () => {
    const { lines } = write(
      [RULE],
      [
        ...[TEMPLATE_OP.dashLine, 0, 1, 0, 0, 0, 10, 1, 2.25, 1.5],
        ...[TEMPLATE_OP.line, 0, 1, 0, 0, 10, 0, 1],
        ...[TEMPLATE_OP.circle, 0, 1, 5, 5, 0],
      ],
    );
    expect(lines).toEqual([
      'q',
      '/GA1 gs',
      `${rgbComponents(RULE)} RG`,
      '[2.25 1.5] 0 d',
      '0 0 m 0 10 l S',
      '[] 0 d',
      '0 0 m 10 0 l S',
      '0.01 w',
      '1 J',
      '5 5 m 5 5 l S',
      'Q',
    ]);
  });

  it('falls back to black for a colour index outside the table', () => {
    const { lines } = write([], [TEMPLATE_OP.rect, 3, 1, 1, 2, 3, 4]);
    expect(lines).toEqual(['q', '/GA1 gs', '0 0 0 rg', '1 2 3 4 re f', 'Q']);
  });

  it('ends the walk at an unknown or truncated record', () => {
    expect(write([RULE], [9, 0, 1, 0, 0, 1, 1]).lines).toEqual(['q', 'Q']);
    expect(write([RULE], [0, 0, 1]).lines).toEqual(['q', 'Q']);
    const truncated = write(
      [RULE],
      [...[TEMPLATE_OP.rect, 0, 1, 0, 0, 5, 5], ...[TEMPLATE_OP.line, 0, 1, 0, 0, 5]],
    );
    expect(truncated.lines).toEqual([
      'q',
      '/GA1 gs',
      `${rgbComponents(RULE)} rg`,
      '0 0 5 5 re f',
      'Q',
    ]);
    expect(truncated.alphas).toEqual([1]);
    expect(write([RULE], []).lines).toEqual(['q', 'Q']);
  });
});
