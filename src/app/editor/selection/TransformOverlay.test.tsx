/**
 * Component tests for the transform UI (B3s-fix rulings 7, 8 and 15; 04-selection-objects §1.1) on a fake engine.
 * - Expected geometry comes from the design numbers and the engine's constants, never from the component's exports,
 *   so the same tests judge the pre-fix overlay in the old-code proof (docs/notes/B3s-ui.md).
 * - The layer is `aria-hidden` (the bar and the live region carry the meaning), so the SVG is queried directly.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Point, SelectionPreview } from '@/engine';
import { NODE_SIZE_PT } from '@/engine/selection/shapeEdit';
import { ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';
import { SHAPE_KIND, type ShapeFit } from '@/ink';
import { IDENTITY, type Matrix } from '@/lib/pure/geometry';
import { t } from '@/ui/strings';
import {
  BOX,
  createFakeEngine,
  EDITABLE_STATUS,
  imageSelection,
  inkSelection,
  READ_ONLY_STATUS,
} from './__fixtures__/engine';
import { TransformOverlay } from './TransformOverlay';

vi.mock('@/engine/core/engine', async () => {
  const kit = await import('./__fixtures__/engine');
  return { engineRuntime: kit.runtimeOf };
});

// 04 §1.1 and components.md D2.1: 10 × 10 pt handle dots and a 26 pt rotate pill centred on the engine's rotate zone.
const DOT = 10;
const PILL = 26;

const TRIANGLE: ShapeFit = { kind: SHAPE_KIND.triangle, params: [100, 300, 200, 200, 300, 300] };
const ELLIPSE: ShapeFit = { kind: SHAPE_KIND.ellipse, params: [200, 250, 100, 50, 0] };

afterEach(() => {
  cleanup();
});

function all(root: ParentNode, selector: string): Element[] {
  return [...root.querySelectorAll(selector)];
}

function num(el: Element, name: string): number {
  return Number(el.getAttribute(name));
}

/** CSS-module class names stay readable under vitest, so a substring check finds them. */
function hasClass(el: Element, name: string): boolean {
  return (el.getAttribute('class') ?? '').includes(name);
}

function boxOutline(root: ParentNode): Element {
  const outline = all(root, 'polygon').find((p) => !hasClass(p, 'draft'));
  if (outline === undefined) throw new Error('no selection box');
  return outline;
}

function handleRects(root: ParentNode): Element[] {
  return all(root, 'rect');
}

function nodes(root: ParentNode): Element[] {
  return all(root, 'circle').filter((c) => hasClass(c, 'node'));
}

function pills(root: ParentNode): Element[] {
  return all(root, 'circle').filter((c) => !hasClass(c, 'node'));
}

function sortPoints(pts: readonly Point[]): string[] {
  return pts.map((p) => `${String(p.x)},${String(p.y)}`).sort();
}

/** The eight handle positions of a box: corners and edge midpoints. */
function handlePoints(box: { x: number; y: number; w: number; h: number }): Point[] {
  const out: Point[] = [];
  for (const fx of [0, 0.5, 1]) {
    for (const fy of [0, 0.5, 1]) {
      if (fx !== 0.5 || fy !== 0.5) out.push({ x: box.x + fx * box.w, y: box.y + fy * box.h });
    }
  }
  return out;
}

function preview(matrix: Matrix, extra: Partial<SelectionPreview> = {}): SelectionPreview {
  return { matrix, angleDeg: null, image: null, pageSize: { w: 600, h: 800 }, ...extra };
}

describe('TransformOverlay anatomy (ruling 15, 04 §1.1)', () => {
  it('draws the box, eight 10 pt handle dots and the 26 pt rotate pill on its stem, hidden from assistive technology', () => {
    const fake = createFakeEngine({ selection: inkSelection() });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    const outline = boxOutline(container);
    expect(outline.getAttribute('points')).toBe('100,200 300,200 300,300 100,300');
    expect(outline.getAttribute('class')).not.toMatch(/lasso/);
    const rects = handleRects(container);
    expect(rects).toHaveLength(8);
    for (const r of rects) {
      expect([num(r, 'width'), num(r, 'height'), num(r, 'rx')]).toEqual([DOT, DOT, DOT / 2]);
    }
    expect(
      sortPoints(rects.map((r) => ({ x: num(r, 'x') + DOT / 2, y: num(r, 'y') + DOT / 2 }))),
    ).toEqual(sortPoints(handlePoints(BOX)));
    const [pill, ...extra] = pills(container);
    expect(extra).toHaveLength(0);
    if (pill === undefined) throw new Error('no rotate pill');
    const top = { x: BOX.x + BOX.w / 2, y: BOX.y };
    expect([num(pill, 'cx'), num(pill, 'cy'), num(pill, 'r')]).toEqual([
      top.x,
      top.y - ROTATE_HANDLE_OFFSET_PX,
      PILL / 2,
    ]);
    // The stem joins the top edge's midpoint to the pill's lower edge.
    const stems = all(container, 'line');
    expect(stems).toHaveLength(1);
    const stem = stems[0];
    if (stem === undefined) throw new Error('no stem');
    expect([num(stem, 'x1'), num(stem, 'y1'), num(stem, 'x2'), num(stem, 'y2')]).toEqual([
      top.x,
      top.y,
      top.x,
      top.y - ROTATE_HANDLE_OFFSET_PX + PILL / 2,
    ]);
    expect(nodes(container)).toHaveLength(0);
  });

  it('dashes the outline and draws no handle or pill while a lasso is drawn', () => {
    const fake = createFakeEngine({ selection: inkSelection({ phase: 'lasso' }) });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    expect(boxOutline(container).getAttribute('class')).toMatch(/lasso/);
    expect(handleRects(container)).toHaveLength(0);
    expect(all(container, 'circle')).toHaveLength(0);
    expect(all(container, 'line')).toHaveLength(0);
  });

  it('shows the degree badge in place of the pill while a rotation previews', () => {
    const fake = createFakeEngine({
      selection: inkSelection({
        phase: 'transform',
        preview: preview(IDENTITY, { angleDeg: 33.4 }),
      }),
    });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    const badge = screen.getByText(t('selection.degrees', { value: 33 }));
    expect([badge.style.left, badge.style.top]).toEqual([
      `${String(BOX.x + BOX.w / 2)}px`,
      `${String(BOX.y - ROTATE_HANDLE_OFFSET_PX)}px`,
    ]);
    expect(pills(container)).toHaveLength(0);
    expect(handleRects(container)).toHaveLength(8);
  });

  it('follows the drag preview matrix, the lifted bitmap and the camera', () => {
    const fake = createFakeEngine({
      selection: inkSelection({
        phase: 'transform',
        preview: preview([1, 0, 0, 1, 10, 20], { image: 'blob:lifted' }),
      }),
    });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    expect(boxOutline(container).getAttribute('points')).toBe('110,220 310,220 310,320 110,320');
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('blob:lifted');
    expect(img?.getAttribute('alt')).toBe('');
    expect(img?.style.transform).toBe('matrix(1, 0, 0, 1, 10, 20)');
    expect([img?.style.width, img?.style.height]).toEqual(['600px', '800px']);
    act(() => {
      fake.scroll(10, -20);
    });
    expect(boxOutline(container).getAttribute('points')).toBe('120,200 320,200 320,300 120,300');
  });

  it('renders nothing for an empty selection and drops every subscription on unmount', () => {
    const fake = createFakeEngine();
    const view = render(<TransformOverlay engine={fake.engine} />);
    expect(view.container.innerHTML).toBe('');
    act(() => {
      fake.set('selection', imageSelection());
    });
    expect(boxOutline(view.container)).toBeTruthy();
    view.unmount();
    for (const topic of ['selection', 'status', 'camera'] as const) {
      expect(fake.listeners(topic)).toBe(0);
    }
  });
});

describe('TransformOverlay vertex nodes (ruling 7)', () => {
  it('draws 12 pt nodes on a triangle’s vertices, none on an ellipse and none in read-only', () => {
    const fake = createFakeEngine({ selection: inkSelection({ shape: TRIANGLE }) });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    const drawn = nodes(container);
    expect(drawn).toHaveLength(3);
    for (const n of drawn) expect(num(n, 'r')).toBe(NODE_SIZE_PT / 2);
    expect(drawn.map((n) => ({ x: num(n, 'cx'), y: num(n, 'cy') }))).toEqual([
      { x: 100, y: 300 },
      { x: 200, y: 200 },
      { x: 300, y: 300 },
    ]);
    expect(drawn.map((n) => n.querySelector('title')?.textContent)).toEqual([
      t('selection.nodeLabel', { index: 1 }),
      t('selection.nodeLabel', { index: 2 }),
      t('selection.nodeLabel', { index: 3 }),
    ]);
    act(() => {
      fake.set('status', READ_ONLY_STATUS);
    });
    expect(nodes(container)).toHaveLength(0);
    act(() => {
      fake.set('status', EDITABLE_STATUS);
      fake.set('selection', inkSelection({ shape: ELLIPSE }));
    });
    expect(nodes(container)).toHaveLength(0);
    expect(handleRects(container)).toHaveLength(8);
  });

  it('draws the shape draft, its snap guide and the draft’s nodes while a vertex is dragged', () => {
    const moved: ShapeFit = { kind: SHAPE_KIND.triangle, params: [100, 300, 200, 150, 300, 300] };
    const fake = createFakeEngine({
      selection: inkSelection({
        phase: 'shape',
        shape: TRIANGLE,
        shapeDraft: {
          fit: moved,
          guide: [
            { x: 200, y: 150 },
            { x: 200, y: 350 },
          ],
        },
      }),
    });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    const draft = all(container, 'polygon').filter((p) => hasClass(p, 'draft'));
    expect(draft.map((p) => p.getAttribute('points'))).toEqual(['100,300 200,150 300,300']);
    const guide = all(container, 'line').find((l) => hasClass(l, 'guide'));
    expect(guide === undefined ? null : [num(guide, 'y1'), num(guide, 'y2')]).toEqual([150, 350]);
    expect(nodes(container).map((n) => num(n, 'cy'))).toEqual([300, 150, 300]);
  });
});

describe('TransformOverlay read-only (ruling 8)', () => {
  it('follows the status topic: the box stays, every handle, node and the pill go, and come back on edit', () => {
    const fake = createFakeEngine({ selection: inkSelection({ shape: TRIANGLE }) });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    expect(handleRects(container)).toHaveLength(8);
    expect(pills(container)).toHaveLength(1);
    act(() => {
      fake.set('status', READ_ONLY_STATUS);
    });
    expect(boxOutline(container).getAttribute('points')).toBe('100,200 300,200 300,300 100,300');
    expect(handleRects(container)).toHaveLength(0);
    expect(all(container, 'circle')).toHaveLength(0);
    expect(all(container, 'line')).toHaveLength(0);
    act(() => {
      fake.set('status', EDITABLE_STATUS);
    });
    expect(handleRects(container)).toHaveLength(8);
    expect(pills(container)).toHaveLength(1);
    expect(nodes(container)).toHaveLength(3);
  });

  it('draws no handle, node or pill when the notebook opens read-only', () => {
    const fake = createFakeEngine({
      selection: inkSelection({ shape: TRIANGLE }),
      status: READ_ONLY_STATUS,
    });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    expect(boxOutline(container)).toBeTruthy();
    expect(handleRects(container)).toHaveLength(0);
    expect(all(container, 'circle')).toHaveLength(0);
  });

  it('draws C4 alignment guides with a selection and also when nothing is selected (focused B5 box)', () => {
    const guides = [
      { axis: 'x' as const, at: 300, from: 0, to: 800, source: 'page' as const },
      { axis: 'y' as const, at: 400, from: 0, to: 600, source: 'page' as const },
    ];
    const fake = createFakeEngine({
      selection: inkSelection({ guides, guidesPageId: 'p1' }),
    });
    const { container } = render(<TransformOverlay engine={fake.engine} />);
    const lines = all(container, 'line[data-guide-axis]');
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.getAttribute('data-guide-axis'))).toEqual(['x', 'y']);
    const firstLine = lines[0];
    if (firstLine === undefined) throw new Error('missing first guide line');
    expect(hasClass(firstLine, 'guide')).toBe(true);
    expect([
      num(firstLine, 'x1'),
      num(firstLine, 'y1'),
      num(firstLine, 'x2'),
      num(firstLine, 'y2'),
    ]).toEqual([300, 0, 300, 800]);

    // Empty selection (e.g. focused B5 text box) still renders guides via guidesPageId
    act(() => {
      fake.set('selection', {
        ...fake.engine.getSnapshot('selection'),
        empty: true,
        pageId: null,
        strokeIds: [],
        itemIds: [],
        bounds: null,
        guides,
        guidesPageId: 'p1',
      });
    });
    expect(container.querySelector('polygon')).toBeNull();
    expect(all(container, 'line[data-guide-axis]')).toHaveLength(2);

    // Clearing guides with empty selection returns null
    act(() => {
      fake.set('selection', {
        ...fake.engine.getSnapshot('selection'),
        guides: [],
        guidesPageId: null,
      });
    });
    expect(container.firstElementChild).toBeNull();
  });
});
