import { describe, expect, it } from 'vitest';
import { encodeStroke, OUTLINE_FILL_RULE, type PathSink } from '@/ink';
import type { PageAccessor } from '@/model';
import { makeStroke } from '@/test/ink/fixtures';
import { createRecordingContext, type RecordingContext2D } from '@/test/recordingContext';
import type { Ctx2D, PageBackground, PageRecord } from '../types';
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
});
