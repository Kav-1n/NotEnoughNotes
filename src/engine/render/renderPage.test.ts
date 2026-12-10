import { describe, expect, it } from 'vitest';
import { encodeStroke, OUTLINE_FILL_RULE, type PathSink } from '@/ink';
import type { ItemRecord, PageAccessor } from '@/model';
import { makeStroke } from '@/test/ink/fixtures';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import { createItemKindRegistry } from '../registries';
import type { Ctx2D, ItemKind, PageBackground, PageRecord } from '../types';
import type { PathFactory } from './path2dCache';
import { RENDER_CHUNK_PX, renderedPageSize, renderPageToCanvas } from './renderPage';

const sink: PathFactory = (): PathSink => ({
  moveTo: () => undefined,
  lineTo: () => undefined,
  quadraticCurveTo: () => undefined,
  closePath: () => undefined,
});

const PAGE: PageRecord = {
  id: 'p1',
  order: 'a',
  size: { w: 600, h: 800 },
  template: null,
  paper: 'white',
  bookmarked: false,
  createdAt: { ms: 1, counter: 0 },
};

function asCtx(rc: RecordingContext2D): Ctx2D {
  return rc as unknown as Ctx2D;
}

function fakeAccessor(strokes: Record<string, Uint8Array | null>): PageAccessor {
  const partial: Partial<PageAccessor> = {
    strokeIds: () => Object.keys(strokes),
    stroke: (id: string) => strokes[id] ?? null,
    items: () => [],
  };
  return partial as PageAccessor;
}

function background(result: 'done' | 'pending', calls: string[]): PageBackground {
  return {
    render: (_ctx, _page, tile) => {
      calls.push(`bg:${String(tile.widthPx)}x${String(tile.heightPx)}`);
      return result;
    },
    tone: () => 'light',
    release: () => undefined,
    destroy: () => undefined,
  };
}

describe('renderPageToCanvas', () => {
  it('sizes the page in device px at zoom × dpr', () => {
    expect(renderedPageSize(PAGE, 1, 2)).toEqual({ widthPx: 1200, heightPx: 1600 });
    expect(renderedPageSize(PAGE, 0.1)).toEqual({ widthPx: 60, heightPx: 80 });
  });

  it('draws the background in 512 px chunks with device-px offsets', () => {
    const rc = createRecordingContext();
    const calls: string[] = [];
    const result = renderPageToCanvas(asCtx(rc), PAGE, 1, {
      accessor: null,
      background: background('done', calls),
      dpr: 1,
      makePath: sink,
    });
    expect(result).toBe('done');
    // 600 × 800 at scale 1: 2 columns × 2 rows.
    expect(calls).toEqual(['bg:512x512', 'bg:88x512', 'bg:512x288', 'bg:88x288']);
    // Each chunk clips to its device-px box inside the one target context.
    const clips = rc.calls('rect').map((entry) => (entry.args as number[]).join(','));
    expect(clips).toContain(`${String(RENDER_CHUNK_PX)},0,88,512`);
    expect(clips).toContain(`0,${String(RENDER_CHUNK_PX)},512,288`);
  });

  it('propagates pending from the background', () => {
    const rc = createRecordingContext();
    const result = renderPageToCanvas(asCtx(rc), PAGE, 0.5, {
      accessor: null,
      background: background('pending', []),
      makePath: sink,
    });
    expect(result).toBe('pending');
  });

  it('fills committed strokes after the base and skips undecodable bytes', () => {
    const rc = createRecordingContext();
    const calls: string[] = [];
    const bytes = encodeStroke(makeStroke({ x: [10, 50, 90], y: [10, 40, 10] }));
    const accessor = fakeAccessor({ good: bytes, bad: new Uint8Array([1, 2, 3]) });
    const result = renderPageToCanvas(asCtx(rc), PAGE, 0.5, {
      accessor,
      background: background('done', calls),
      makePath: sink,
    });
    expect(result).toBe('done');
    expect(calls).toHaveLength(1);
    expect(rc.calls('fill').length).toBe(1);
  });

  it('seam 2026-12-07 fill rule: one Path2D per stroke from traceOutline, filled once with OUTLINE_FILL_RULE', () => {
    const rc = createRecordingContext();
    const made: PathSink[] = [];
    const factory: PathFactory = () => {
      const p = sink();
      made.push(p);
      return p;
    };
    const accessor = fakeAccessor({
      a: encodeStroke(makeStroke({ x: [10, 50, 90], y: [10, 40, 10] })),
      b: encodeStroke(makeStroke({ x: [20, 60, 100], y: [30, 60, 30] })),
    });
    renderPageToCanvas(asCtx(rc), PAGE, 1, { accessor, background: null, makePath: factory });
    const fills = rc.calls('fill');
    expect(made).toHaveLength(2);
    expect(fills.map((f) => f.args)).toEqual([
      [made[0], OUTLINE_FILL_RULE],
      [made[1], OUTLINE_FILL_RULE],
    ]);
  });

  it('renders nothing for a degenerate zoom', () => {
    const rc = createRecordingContext();
    expect(renderPageToCanvas(asCtx(rc), PAGE, 0, { accessor: null, background: null })).toBe(
      'done',
    );
    expect(rc.log).toHaveLength(0);
  });

  it('C2b: draws the prepared flat renders of DOM items over the ink, in z-order, in page pt', () => {
    const rc = createRecordingContext();
    const items = createItemKindRegistry();
    const dom: ItemKind = {
      kind: 'note',
      layer: 'dom',
      bounds: (item) => item.frame,
      hitTest: () => true,
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('unused')),
    };
    items.register(dom);
    const record = (id: string, z: string): ItemRecord => ({
      id,
      kind: 'note',
      frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
      z,
      createdAt: { ms: 1, counter: 0 },
      edits: {},
    });
    const accessor = {
      ...fakeAccessor({ ink: encodeStroke(makeStroke({ x: [10, 50, 90], y: [10, 40, 10] })) }),
      items: () => [record('top', 'c'), record('bottom', 'a'), record('unprepared', 'b')],
    };
    const painted: string[] = [];
    const painter = (id: string) => (ctx: Ctx2D) => {
      const { a, d, e, f } = ctx.getTransform();
      painted.push(`${id}@${String(a)},${String(d)},${String(e)},${String(f)}`);
      ctx.fillText(id, 0, 0);
    };
    renderPageToCanvas(asCtx(rc), PAGE, 1.5, {
      accessor,
      background: null,
      makePath: sink,
      items,
      dpr: 2,
      flat: new Map([
        ['top', painter('top')],
        ['bottom', painter('bottom')],
      ]),
    });
    // Bottom first, as the DOM layer stacks them; an item with no painter is skipped; pt → device px at zoom × dpr.
    expect(painted).toEqual(['bottom@3,3,0,0', 'top@3,3,0,0']);
    const order = rc.calls().map((c) => c.method);
    expect(order.indexOf('fillText')).toBeGreaterThan(order.lastIndexOf('fill'));
    expect(rc.getTransform()).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });

  it('C2b: never draws a DOM item without a prepared flat render (live tiles, thumbnails)', () => {
    const rc = createRecordingContext();
    const items = createItemKindRegistry();
    const flatRender = () => Promise.reject(new Error('never called'));
    items.register({
      kind: 'note',
      layer: 'dom',
      bounds: (item) => item.frame,
      hitTest: () => true,
      transform: () => ({}),
      exportPart: () => Promise.reject(new Error('unused')),
      flatRender,
    });
    const accessor = {
      ...fakeAccessor({}),
      items: (): ItemRecord[] => [
        {
          id: 'n',
          kind: 'note',
          frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
          z: 'a',
          createdAt: { ms: 1, counter: 0 },
          edits: {},
        },
      ],
    };
    renderPageToCanvas(asCtx(rc), PAGE, 1, { accessor, background: null, makePath: sink, items });
    expect(rc.calls('fillText')).toHaveLength(0);
    expect(rc.calls('save')).toHaveLength(rc.calls('restore').length);
  });
});
