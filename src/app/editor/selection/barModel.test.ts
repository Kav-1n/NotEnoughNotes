import { describe, expect, it } from 'vitest';
import type { SelectionSnapshot } from '@/engine';
import { HIGHLIGHTER_PALETTE, PEN_PALETTE } from '@/ink';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { t } from '@/ui/strings';
import {
  BAR_OVERFLOW_ORDER,
  barControlsRoom,
  barControlsWidth,
  barFaded,
  barOverflow,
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
  verticalFade,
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

describe('barOverflow: the controls that leave a narrow bar for More (C6b T14p)', () => {
  /** Every control an ink selection can show before More, by roving key, in bar order. */
  const ALL = ['edit.cut', 'edit.copy', 'edit.duplicate', 'recolor', 'convert', 'saveElement'];

  it('measures 44 pt controls with 2 pt gaps', () => {
    expect(barControlsWidth(0)).toBe(0);
    expect(barControlsWidth(1)).toBe(44);
    expect(barControlsWidth(7)).toBe(320);
  });

  it('gives the controls the bar width less its padding and borders', () => {
    // 320 pt Split View: min(460, 320 − 40) = 280, less 2 × (2 pt compact padding + border).
    expect(barControlsRoom(320, true, 1)).toBe(274);
    expect(barControlsRoom(320, true, 2)).toBe(272);
    // From 507 pt (medium): min(460, w − 40), less 2 × (4 + 1).
    expect(barControlsRoom(507, false, 1)).toBe(450);
    expect(barControlsRoom(1180, false, 1)).toBe(450);
    expect(barControlsRoom(1180, false, 2)).toBe(448);
  });

  it('moves Save as Element, then Duplicate, only until the bar fits, at 320, 507 and 1180 pt', () => {
    // 320 pt: seven controls (320 pt) overflow 274 pt; without Save as Element six (274 pt) fit exactly.
    expect(barOverflow(ALL, true, barControlsRoom(320, true, 1))).toEqual(['saveElement']);
    // Increase Contrast's 2 pt border leaves 272 pt: Duplicate goes too.
    expect(barOverflow(ALL, true, barControlsRoom(320, true, 2))).toEqual([
      'saveElement',
      'edit.duplicate',
    ]);
    expect(barOverflow(ALL, true, barControlsRoom(507, false, 1))).toEqual([]);
    expect(barOverflow(ALL, true, barControlsRoom(1180, false, 1))).toEqual([]);
    expect(barOverflow(ALL, true, barControlsRoom(1180, false, 2))).toEqual([]);
  });

  it('keeps the order, moves only controls the bar shows, and counts More once it shows', () => {
    expect(BAR_OVERFLOW_ORDER).toEqual(['saveElement', 'edit.duplicate']);
    // No Save as Element on the bar: Duplicate is the first to go.
    const noSave = ALL.filter((id) => id !== 'saveElement');
    expect(barOverflow([...noSave, 'x1'], true, 274)).toEqual(['edit.duplicate']);
    // Nothing to move: the rest stays as it is.
    expect(barOverflow(['a', 'b', 'c', 'd', 'e', 'f', 'g'], true, 274)).toEqual([]);
    // Without other More rows, moving one control only swaps it for More, so the next one goes too.
    expect(barOverflow(ALL, false, 273)).toEqual(['saveElement', 'edit.duplicate']);
    // Six controls and no More fit 274 pt as they are.
    expect(barOverflow(ALL, false, 274)).toEqual([]);
    expect(barOverflow(noSave, false, 228)).toEqual([]);
  });

  it('leaves 44 pt controls that fit, or has moved all it may, at every width from 300 to 520 pt', () => {
    for (let width = 300; width <= 520; width += 1) {
      for (const border of [1, 2]) {
        const compact = width < 507;
        const room = barControlsRoom(width, compact, border);
        const moved = barOverflow(ALL, true, room);
        const left = ALL.length - moved.length + 1;
        // Either the rest fits, or everything movable has moved.
        expect(barControlsWidth(left) <= room || moved.length === BAR_OVERFLOW_ORDER.length).toBe(
          true,
        );
        // Nothing moves while every control fits.
        if (barControlsWidth(ALL.length + 1) <= room) expect(moved).toEqual([]);
      }
    }
  });
});

describe('verticalFade: the More menu edges that hide rows (C6b T14o)', () => {
  it('fades the edges with rows beyond them, with 1 px of slack', () => {
    expect(verticalFade(0, 500, 500)).toBe('');
    expect(verticalFade(0, 500, 501)).toBe('');
    expect(verticalFade(0, 400, 550)).toBe('bottom');
    expect(verticalFade(1, 400, 550)).toBe('bottom');
    expect(verticalFade(60, 400, 550)).toBe('both');
    expect(verticalFade(150, 400, 550)).toBe('top');
    expect(verticalFade(149.5, 400, 550)).toBe('top');
  });

  it('lifts the shared 60vh cap for More only, and fades with the menu surface token, passing taps through', () => {
    const fs = getNodeFs();
    const read = (rel: string): string =>
      fs.readFileSync(getNodePath().join(getRepoRoot(), rel), 'utf8');
    // Every other menu keeps the cap.
    expect(read('src/ui/overlays/Overlays.module.css')).toMatch(
      /\.menu \{[^}]*max-height: min\(60vh, calc\(var\(--vv-height, 100dvh\) - 96px\)\);/u,
    );
    const css = read('src/app/editor/selection/SelectionActionBar.module.css');
    const start = css.indexOf('.menuAnchor > .moreMenu {');
    const rules = css.slice(start, css.indexOf('.steppers {', start));
    expect(start).toBeGreaterThan(0);
    const more = /\.menuAnchor > \.moreMenu \{([^}]*)\}/u.exec(rules)?.[1] ?? '';
    expect(more).toContain('max-height: none;');
    expect(more).toContain('scroll-padding-block: var(--space-6);');
    const band = /\[data-fade='both'\]::after \{([^}]*)\}/u.exec(rules)?.[1] ?? '';
    expect(band).toContain('pointer-events: none;');
    expect(band).toContain('height: var(--space-6);');
    expect(band).toContain('position: sticky;');
    expect(more).toContain('--more-surface: var(--glass-bg);');
    for (const selector of ['@media (prefers-contrast: more)', ":root[data-contrast='more']"]) {
      expect(rules.split(selector)[1]?.split('}')[0]).toContain(
        '--more-surface: var(--glass-hc-bg);',
      );
    }
    expect(rules).toContain('linear-gradient(to bottom, var(--more-surface), transparent)');
    expect(rules).toContain('linear-gradient(to top, var(--more-surface), transparent)');
    // Tokens only: no colour literal.
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu);
  });
});
