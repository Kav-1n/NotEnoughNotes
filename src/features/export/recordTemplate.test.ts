/**
 * Template recording for the export (B7 item 9): B4's own procedural renderer and margin divider draw into recording
 * sinks, so the records are the editor's lines. Colours are folded to `#RRGGBB` plus alpha and indexed once; print
 * style records B4's subtle tint on white paper; custom templates record nothing (they export as their image).
 */
import { describe, expect, it } from 'vitest';
import { paperTokensFor } from '@/features/templates';
import {
  TEMPLATE_OP,
  TEMPLATE_OP_SIZE,
  type ExportStyle,
  type ExportTemplateOps,
} from './protocol';
import { recordDivider, recordTemplate, splitColor, type TemplatePage } from './recordTemplate';

interface Rec {
  readonly code: number;
  readonly color: string;
  readonly alpha: number;
  readonly args: readonly number[];
}

/** Walks the records the way the worker does and fails on any malformed one. */
function records(t: ExportTemplateOps): Rec[] {
  const out: Rec[] = [];
  let i = 0;
  while (i < t.ops.length) {
    const code = t.ops[i] ?? 0;
    const size = TEMPLATE_OP_SIZE[code] ?? 0;
    if (size === 0 || i + size > t.ops.length) throw new Error(`bad record at ${String(i)}`);
    const color = t.colors[t.ops[i + 1] ?? -1];
    if (color === undefined) throw new Error(`bad colour index at ${String(i)}`);
    out.push({
      code,
      color,
      alpha: t.ops[i + 2] ?? Number.NaN,
      args: Array.from(t.ops.subarray(i + 3, i + size)),
    });
    i += size;
  }
  return out;
}

function recorded(page: TemplatePage, style: ExportStyle = 'asShown'): Rec[] {
  const t = recordTemplate(page, style);
  if (t === null) throw new Error('expected template records');
  expect(new Set(t.colors).size).toBe(t.colors.length);
  return records(t);
}

const LETTER = { w: 612, h: 792 };
const white = paperTokensFor('white');
const dark = paperTokensFor('dark');

describe('splitColor', () => {
  it('expands #RGB and upper-cases #RRGGBB', () => {
    expect(splitColor('#abc')).toEqual({ hex: '#AABBCC', alpha: 1 });
    expect(splitColor('#e4e1ee')).toEqual({ hex: '#E4E1EE', alpha: 1 });
  });

  it('reads the alpha byte of #RRGGBBAA', () => {
    expect(splitColor('#11223380')).toEqual({ hex: '#112233', alpha: 128 / 255 });
    expect(splitColor('#112233ff')).toEqual({ hex: '#112233', alpha: 1 });
  });

  it('trims, and reads anything else as opaque black', () => {
    expect(splitColor('  #FFF ')).toEqual({ hex: '#FFFFFF', alpha: 1 });
    for (const bad of ['red', '#12345', '', 'rgb(0, 0, 0)', '#GGGGGG']) {
      expect(splitColor(bad)).toEqual({ hex: '#000000', alpha: 1 });
    }
  });
});

describe('recordTemplate', () => {
  it('records nothing for a custom template, which exports as its image', () => {
    const template = {
      kind: 'custom',
      customId: 'c1',
      name: 'Grid scan',
      blob: 'a'.repeat(64),
      mime: 'image/png',
      bytes: 2048,
      sourceKind: 'image',
      naturalSize: { w: 600, h: 800 },
    };
    expect(recordTemplate({ size: LETTER, paper: 'white', template }, 'asShown')).toBeNull();
  });

  it('records nothing for a page without a drawable size', () => {
    expect(
      recordTemplate(
        { size: { w: Number.NaN, h: 792 }, paper: 'white', template: 'lined' },
        'asShown',
      ),
    ).toBeNull();
  });

  it('records a blank page as one surface fill in the paper colour', () => {
    const t = recordTemplate(
      { size: { w: 200, h: 300 }, paper: 'white', template: 'blank' },
      'asShown',
    );
    expect(t?.colors).toEqual([white.surface.toUpperCase()]);
    expect(Array.from(t?.ops ?? [])).toEqual([TEMPLATE_OP.rect, 0, 1, 0, 0, 200, 300]);

    expect(recorded({ size: { w: 200, h: 300 }, paper: 'dark', template: 'blank' })).toEqual([
      {
        code: TEMPLATE_OP.rect,
        color: dark.surface.toUpperCase(),
        alpha: 1,
        args: [0, 0, 200, 300],
      },
    ]);
  });

  it('records ruled lines and the margin line in the paper tokens, surface first', () => {
    const recs = recorded({ size: LETTER, paper: 'white', template: 'lined' });
    expect(recs[0]).toEqual({
      code: TEMPLATE_OP.rect,
      color: white.surface.toUpperCase(),
      alpha: 1,
      args: [0, 0, LETTER.w, LETTER.h],
    });
    const lines = recs.slice(1);
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.every((r) => r.code === TEMPLATE_OP.line && r.args.length === 5)).toBe(true);
    const colors = new Set(lines.map((r) => r.color));
    expect(colors.has(white.ruleLine.toUpperCase())).toBe(true);
    expect(colors.has(white.marginLine.toUpperCase())).toBe(true);
    expect(lines.every((r) => r.alpha === 1)).toBe(true);
  });

  it('prints on white paper with the subtle tint', () => {
    const shown = recorded({ size: LETTER, paper: 'dark', template: 'grid' });
    const print = recorded({ size: LETTER, paper: 'dark', template: 'grid' }, 'print');
    expect(shown[0]?.color).toBe(dark.surface.toUpperCase());
    expect(print[0]?.color).toBe(white.surface.toUpperCase());
    expect(print.length).toBe(shown.length);
    expect(shown.slice(1).every((r) => r.alpha === 1)).toBe(true);
    expect(print.slice(1).every((r) => r.alpha === 0.65)).toBe(true);
    const printColors = new Set(print.slice(1).map((r) => r.color));
    expect(printColors.has(white.gridMinor.toUpperCase())).toBe(true);
  });

  it('records dots as circles and the planner checkboxes as stroked squares', () => {
    const dots = recorded({ size: LETTER, paper: 'white', template: 'dot' }).slice(1);
    expect(dots.length).toBeGreaterThan(100);
    expect(dots.every((r) => r.code === TEMPLATE_OP.circle && r.args.length === 3)).toBe(true);
    expect(dots[0]?.color).toBe(white.dotGrid.toUpperCase());

    const planner = recorded({ size: LETTER, paper: 'white', template: 'planner' });
    const boxes = planner.filter((r) => r.code === TEMPLATE_OP.strokeRect);
    expect(boxes.length).toBe(6);
    expect(boxes.every((r) => r.args[2] === 10 && r.args[3] === 10 && r.args[4] === 0.75)).toBe(
      true,
    );
    expect(boxes[0]?.color).toBe(white.gridMajor.toUpperCase());
  });

  it('keeps lines in the base region when the +50 % margin is on, and fills the whole page', () => {
    const template = { kind: 'lined', marginRight50: true, baseWidthPt: 400, showMargin: false };
    const recs = recorded({ size: { w: 600, h: 800 }, paper: 'white', template });
    expect(recs[0]?.args).toEqual([0, 0, 600, 800]);
    const lines = recs.slice(1);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((r) => (r.args[0] ?? 0) <= 400 && (r.args[2] ?? 0) <= 400)).toBe(true);
  });
});

describe('recordDivider', () => {
  const extended = { kind: 'lined', marginRight50: true, baseWidthPt: 400 };

  it('records one dashed line at the base width when the +50 % margin is on', () => {
    const t = recordDivider(
      { size: { w: 600, h: 800 }, paper: 'white', template: extended },
      'asShown',
    );
    expect(t === null ? null : records(t)).toEqual([
      {
        code: TEMPLATE_OP.dashLine,
        color: white.borderControl.toUpperCase(),
        alpha: 1,
        args: [400, 0, 400, 800, 1.5, 6, 4],
      },
    ]);
  });

  it('uses the paper colour as shown and white paper in print', () => {
    const page = { size: { w: 600, h: 800 }, paper: 'dark', template: extended };
    const shown = recordDivider(page, 'asShown');
    const print = recordDivider(page, 'print');
    expect(shown?.colors).toEqual([dark.borderControl.toUpperCase()]);
    expect(print?.colors).toEqual([white.borderControl.toUpperCase()]);
  });

  it('records nothing without an active extended margin', () => {
    expect(
      recordDivider({ size: { w: 600, h: 800 }, paper: 'white', template: 'lined' }, 'asShown'),
    ).toBeNull();
    expect(
      recordDivider({ size: { w: 500, h: 800 }, paper: 'white', template: extended }, 'asShown'),
    ).toBeNull();
    expect(
      recordDivider(
        {
          size: { w: 600, h: 800 },
          paper: 'white',
          template: { ...extended, marginRight50: false },
        },
        'print',
      ),
    ).toBeNull();
  });
});
