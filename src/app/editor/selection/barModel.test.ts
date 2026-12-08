import { describe, expect, it } from 'vitest';
import type { SelectionSnapshot } from '@/engine';
import { HIGHLIGHTER_PALETTE, PEN_PALETTE } from '@/ink';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { t } from '@/ui/strings';
import {
  barFaded,
  defaultTargetPage,
  HIGHLIGHTER_SWATCH_LABELS,
  imagesOnly,
  nearestQuickWidthIndex,
  nextRovingIndex,
  paletteFor,
  PEN_SWATCH_LABELS,
  quickWidthAt,
  selectionKey,
  sizeStepPercent,
} from './barModel';

const PHASES: readonly SelectionSnapshot['phase'][] = [
  'idle',
  'lasso',
  'transform',
  'shape',
  'moveHere',
];

describe('paletteFor (B3s-fix ruling 5)', () => {
  it('gives a highlighter-only selection the highlighter palette, every other selection the pen palette', () => {
    const hl = paletteFor({ highlighterOnly: true });
    expect(hl.map((s) => s.id)).toEqual(HIGHLIGHTER_PALETTE.map((s) => s.id));
    expect(hl.map((s) => s.value)).toEqual(HIGHLIGHTER_PALETTE.map((s) => s.light));
    expect(hl.every((s) => s.token.startsWith('var(--hl-'))).toBe(true);
    const pen = paletteFor({ highlighterOnly: false });
    expect(pen.map((s) => s.id)).toEqual(PEN_PALETTE.map((s) => s.id));
    expect(pen.map((s) => s.value)).toEqual(PEN_PALETTE.map((s) => s.light));
    expect(pen.every((s) => s.token.startsWith('var(--ink-'))).toBe(true);
  });

  it('names every swatch of both palettes (a colour is never announced as hex)', () => {
    for (const sw of PEN_PALETTE) expect(PEN_SWATCH_LABELS[sw.id]).toBeDefined();
    for (const sw of HIGHLIGHTER_PALETTE) expect(HIGHLIGHTER_SWATCH_LABELS[sw.id]).toBeDefined();
    for (const sw of [
      ...paletteFor({ highlighterOnly: false }),
      ...paletteFor({ highlighterOnly: true }),
    ]) {
      const name = t(sw.labelKey);
      expect(name.length).toBeGreaterThan(0);
      expect(name).not.toMatch(/#[0-9a-f]{3,8}/iu);
    }
  });

  it('draws every swatch with a colour token that exists', () => {
    const fs = getNodeFs();
    const tokens = fs.readFileSync(
      getNodePath().join(getRepoRoot(), 'src/design/tokens.css'),
      'utf8',
    );
    for (const sw of [
      ...paletteFor({ highlighterOnly: false }),
      ...paletteFor({ highlighterOnly: true }),
    ]) {
      const name = /^var\((--[a-z0-9-]+)\)$/u.exec(sw.token)?.[1];
      expect(name).toBeDefined();
      expect(tokens).toContain(`${name ?? ''}:`);
    }
  });
});

describe('the Stroke width Stepper model (B3s-fix ruling 5)', () => {
  it('shows the quick width nearest the pen width, a tie going to the thinner width', () => {
    expect(nearestQuickWidthIndex(0.2)).toBe(0);
    expect(nearestQuickWidthIndex(1)).toBe(0);
    expect(nearestQuickWidthIndex(1.5)).toBe(0);
    expect(nearestQuickWidthIndex(1.51)).toBe(1);
    expect(nearestQuickWidthIndex(2)).toBe(1);
    expect(nearestQuickWidthIndex(3)).toBe(1);
    expect(nearestQuickWidthIndex(3.01)).toBe(2);
    expect(nearestQuickWidthIndex(12)).toBe(2);
  });

  it('reads the quick widths [1, 2, 4] pt by index, clamped', () => {
    expect([0, 1, 2].map((i) => quickWidthAt(i))).toEqual([1, 2, 4]);
    expect(quickWidthAt(-3)).toBe(1);
    expect(quickWidthAt(9)).toBe(4);
  });
});

describe('the Size Stepper model', () => {
  it('scales by next / prev, so the steps compound to the shown size', () => {
    expect(sizeStepPercent(100, 110)).toBeCloseTo(110);
    expect(sizeStepPercent(110, 120)).toBeCloseTo((120 / 110) * 100);
    expect(sizeStepPercent(100, 90)).toBeCloseTo(90);
    // 100 → 110 → 120 → 110 → 100 leaves the selection at its first size.
    const steps = [
      [100, 110],
      [110, 120],
      [120, 110],
      [110, 100],
    ] as const;
    const product = steps.reduce((acc, [a, b]) => acc * (sizeStepPercent(a, b) / 100), 1);
    expect(product).toBeCloseTo(1);
    expect(sizeStepPercent(0, 10)).toBe(100);
  });
});

describe('barFaded (B3s-fix ruling 7)', () => {
  it('fades the bar while a lasso, transform or shape drag runs, and only then', () => {
    expect(PHASES.filter((phase) => barFaded({ phase }))).toEqual(['lasso', 'transform', 'shape']);
  });
});

describe('small bar helpers', () => {
  it('imagesOnly: images and nothing else', () => {
    expect(imagesOnly({ hasInk: false, kinds: ['image', 'image'] })).toBe(true);
    expect(imagesOnly({ hasInk: true, kinds: ['image'] })).toBe(false);
    expect(imagesOnly({ hasInk: false, kinds: ['image', 'text'] })).toBe(false);
    expect(imagesOnly({ hasInk: false, kinds: [] })).toBe(false);
  });

  it('selectionKey changes with the page or any id', () => {
    const base = { pageId: 'p1', strokeIds: ['s1'], itemIds: ['i1'] };
    expect(selectionKey(base)).toBe(selectionKey({ ...base }));
    expect(selectionKey({ ...base, pageId: 'p2' })).not.toBe(selectionKey(base));
    expect(selectionKey({ ...base, strokeIds: ['s1', 's2'] })).not.toBe(selectionKey(base));
    expect(selectionKey({ ...base, itemIds: [] })).not.toBe(selectionKey(base));
  });

  it('defaultTargetPage: the next page, or the previous one from the last page', () => {
    expect(defaultTargetPage(1, 3)).toBe(2);
    expect(defaultTargetPage(3, 3)).toBe(2);
    expect(defaultTargetPage(1, 1)).toBe(1);
    expect(defaultTargetPage(0, 3)).toBe(1);
  });

  it('nextRovingIndex: wrapping arrows that follow the reading direction, Home and End', () => {
    expect(nextRovingIndex(4, 0, 'ArrowRight')).toBe(1);
    expect(nextRovingIndex(4, 3, 'ArrowRight')).toBe(0);
    expect(nextRovingIndex(4, 0, 'ArrowLeft')).toBe(3);
    expect(nextRovingIndex(4, 2, 'Home')).toBe(0);
    expect(nextRovingIndex(4, 1, 'End')).toBe(3);
    expect(nextRovingIndex(4, -1, 'ArrowRight')).toBe(0);
    expect(nextRovingIndex(4, -1, 'ArrowLeft')).toBe(3);
    expect(nextRovingIndex(4, 0, 'ArrowLeft', true)).toBe(1);
    expect(nextRovingIndex(4, 0, 'ArrowRight', true)).toBe(3);
    expect(nextRovingIndex(4, 1, 'ArrowDown')).toBeNull();
    expect(nextRovingIndex(0, 0, 'Home')).toBeNull();
  });
});
