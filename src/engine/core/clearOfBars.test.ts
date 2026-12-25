// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { panClearOfBars, type ScreenRect } from './clearOfBars';

const VIEW = { left: 0, top: 0, right: 320, bottom: 800 };
const PILL = { left: 20, top: 736, right: 140, bottom: 780 };
const TOOLBAR = { left: 0, top: 0, right: 320, bottom: 96 };

afterEach(() => {
  document.body.replaceChildren();
});

function sized<T extends Element>(element: T, rect: ScreenRect): T {
  element.getBoundingClientRect = () =>
    ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }) as DOMRect;
  return element;
}

/** A 320 × 800 canvas with bars over it; `reach` is how far the content can still be panned. */
function canvas(
  bars: readonly ScreenRect[],
  reach: { readonly up: number; readonly down: number } = { up: 1000, down: 1000 },
) {
  const box = sized(document.createElement('div'), VIEW);
  document.body.append(box);
  const elements = bars.map((rect) => sized(document.createElement('div'), rect));
  document.body.append(...elements);
  let hits = 0;
  // The last element over a point is on top, as in the page.
  document.elementFromPoint = (x, y) => {
    hits += 1;
    const over = elements.filter((element) => {
      const r = element.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    return over.at(-1) ?? box;
  };
  let moved = 0;
  return {
    box,
    elements,
    hits: () => hits,
    moved: () => moved,
    pan(dy: number): number {
      const next = Math.min(reach.up, Math.max(-reach.down, moved + dy));
      const step = next - moved;
      moved = next;
      return step;
    },
  };
}

function run(view: ReturnType<typeof canvas>, rect: ScreenRect): number {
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
    expect(button.bottom - dy).toBeLessThan(PILL.top - 6);
    expect(button.bottom - dy).toBeGreaterThan(PILL.top - 6 - 3);
  });

  it('moves a control under the toolbar down', () => {
    const dy = run(canvas([TOOLBAR, PILL]), { left: 40, top: 60, right: 240, bottom: 104 });
    expect(dy).toBeLessThan(0);
    expect(60 - dy).toBeGreaterThanOrEqual(TOOLBAR.bottom + 6);
  });

  it('goes the other way when the end of the note stops the pan', () => {
    const bar = { left: 20, top: 600, right: 140, bottom: 644 };
    const rect = { left: 40, top: 590, right: 240, bottom: 634 };
    const view = canvas([bar], { up: 10, down: 1000 });
    expect(rect.top - run(view, rect)).toBeGreaterThan(bar.bottom + 6);
  });

  it('keeps a pan stopped short that leaves the control less covered', () => {
    // At the end of the note: 40 px of the control are under the toolbar, and the page can give 30.
    const dy = run(canvas([TOOLBAR], { up: 1000, down: 30 }), {
      left: 40,
      top: 56,
      right: 240,
      bottom: 100,
    });
    expect(dy).toBe(-30);
  });

  it('leaves the page where it was when no place within reach covers it less', () => {
    const wall = { left: 0, top: 600, right: 320, bottom: 800 };
    expect(run(canvas([wall], { up: 0, down: 0 }), button)).toBe(0);
  });

  it('finds a bar narrower than the control', () => {
    const narrow = { left: 130, top: 736, right: 174, bottom: 780 };
    expect(run(canvas([narrow]), button)).toBeGreaterThan(0);
  });

  it('does not count what follows the page', () => {
    const view = canvas([TOOLBAR, { left: 40, top: 110, right: 280, bottom: 162 }]);
    view.elements[1]?.setAttribute('data-nen-follows-page', '');
    // A 200 px box under the toolbar by 24 px, the format bar right under its top: one small move.
    const dy = run(view, { left: 40, top: 78, right: 280, bottom: 278 });
    expect(dy).toBeLessThan(0);
    expect(dy).toBeGreaterThan(-30);
  });

  it('looks into a layer that takes no pointer events', () => {
    const view = canvas([PILL]);
    const layer = sized(document.createElement('div'), VIEW);
    layer.style.pointerEvents = 'none';
    const pill = view.elements[0] as HTMLElement;
    pill.style.pointerEvents = 'auto';
    layer.append(pill);
    document.body.append(layer);
    expect(run(view, button)).toBeGreaterThan(0);
  });

  it('makes one hit test for each box, whatever the size of the control', () => {
    const view = canvas([TOOLBAR, PILL]);
    run(view, { left: 0, top: 60, right: 320, bottom: 790 });
    expect(view.hits()).toBe(2);
  });
});
