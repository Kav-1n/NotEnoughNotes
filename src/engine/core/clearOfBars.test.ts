// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { panClearOfBars } from './clearOfBars';

/** A 320 × 800 canvas with bars over it; `lowest` is how far down the content can still be panned from. */
function canvas(
  bars: readonly { left: number; top: number; right: number; bottom: number }[],
  reach: { readonly up: number; readonly down: number } = { up: 1000, down: 1000 },
) {
  const box = document.createElement('div');
  const bar = document.createElement('div');
  document.elementFromPoint = (x, y) =>
    bars.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) ? bar : box;
  let moved = 0;
  return {
    box,
    moved: () => moved,
    pan(dy: number): number {
      const next = Math.min(reach.up, Math.max(-reach.down, moved + dy));
      const step = next - moved;
      moved = next;
      return step;
    },
  };
}

const VIEW = { left: 0, top: 0, right: 320, bottom: 800 };
const PILL = { left: 20, top: 736, right: 140, bottom: 780 };
const TOOLBAR = { left: 0, top: 0, right: 320, bottom: 96 };

function run(
  view: ReturnType<typeof canvas>,
  rect: { left: number; top: number; right: number; bottom: number },
): number {
  panClearOfBars(view.box, rect, VIEW, (dy) => view.pan(dy));
  return view.moved();
}

describe('panClearOfBars', () => {
  const button = { left: 40, top: 720, right: 240, bottom: 764 };

  it('leaves a control that nothing covers', () => {
    expect(run(canvas([PILL]), { left: 40, top: 300, right: 240, bottom: 344 })).toBe(0);
  });

  it('moves a control covered at one end just clear of the bar, ring included', () => {
    const dy = run(canvas([PILL]), button);
    expect(button.bottom - dy).toBeLessThan(PILL.top - 6 + 1);
    expect(button.bottom - dy).toBeGreaterThan(PILL.top - 6 - 8);
  });

  it('moves a control under the toolbar down', () => {
    const dy = run(canvas([TOOLBAR, PILL]), { left: 40, top: 60, right: 240, bottom: 104 });
    expect(dy).toBeLessThan(0);
    expect(60 - dy).toBeGreaterThanOrEqual(TOOLBAR.bottom + 6);
  });

  it('goes the other way when the end of the note stops the pan', () => {
    const bar = { left: 20, top: 600, right: 140, bottom: 644 };
    const view = canvas([bar], { up: 10, down: 1000 });
    const rect = { left: 40, top: 590, right: 240, bottom: 634 };
    expect(rect.top - run(view, rect)).toBeGreaterThan(bar.bottom + 6);
  });

  it('keeps a pan stopped short that is still clear', () => {
    const view = canvas([PILL], { up: 36, down: 0 });
    expect(run(view, { left: 40, top: 708, right: 240, bottom: 752 })).toBe(24);
  });

  it('leaves the page where it was when no place within reach is clear', () => {
    expect(run(canvas([PILL], { up: 10, down: 4 }), button)).toBe(0);
  });

  it('finds a bar narrower than the control', () => {
    const narrow = { left: 130, top: 736, right: 174, bottom: 780 };
    expect(run(canvas([narrow]), button)).toBeGreaterThan(0);
  });
});
