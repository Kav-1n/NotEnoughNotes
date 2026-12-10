/* v8 ignore file -- @preserve: a benchmark, never part of coverage. */
/**
 * Alignment guide benchmarks (C4, PRD §7.1: ≤ 4 ms per-pointer-event JS budget). Not part of `ci`. Run locally:
 *
 *   npx vitest bench --run src/engine/selection/guides.bench.ts --project "node*"
 */
// eslint-disable-next-line nen/import-boundaries -- a Vitest benchmark (`vitest bench` only), never shipped
import { describe, expect, test } from 'vitest';
import { INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import { intersects, type Rect } from '@/lib/pure/geometry';
import type { HitTestApi, ItemKindRegistry, PagesApi } from '../types';
import {
  collectSnapCandidates,
  snapBoxCornerResize,
  snapBoxMove,
  type SnapCandidates,
} from './guides';

const RUN = { time: 500, warmupTime: 100 } as const;
const STROKE_COUNT = 3_000;
const SAMPLES_PER_STROKE = 60;
const PAGE_W = 595;
const PAGE_H = 842;
const MOVE_BUDGET_MS = 4;
const COLLECT_P99_BUDGET_MS = 8;

function buildFixture(): {
  readonly pages: PagesApi;
  readonly hit: HitTestApi;
  readonly items: ItemKindRegistry;
  readonly startBox: Rect;
  readonly candidates: SnapCandidates;
} {
  const decoded = new Map<string, StrokeData>();
  const rects = new Map<string, Rect>();
  // 3,000 realistic 60-sample handwriting strokes laid out across a dense A4 page (60 rows × 50 strokes)
  for (let i = 0; i < STROKE_COUNT; i += 1) {
    const col = i % 50;
    const row = Math.floor(i / 50);
    const x0 = 28 + col * 10.5;
    const y0 = 28 + row * 13;
    const xs = new Float64Array(SAMPLES_PER_STROKE);
    const ys = new Float64Array(SAMPLES_PER_STROKE);
    const ts = new Float64Array(SAMPLES_PER_STROKE);
    const ps = new Float64Array(SAMPLES_PER_STROKE);
    for (let k = 0; k < SAMPLES_PER_STROKE; k += 1) {
      xs[k] = x0 + (k / (SAMPLES_PER_STROKE - 1)) * 6;
      ys[k] = y0 + Math.sin(k / 6) * 2.5 + 2.5;
      ts[k] = k * 4;
      ps[k] = 0.5;
    }
    const stroke: StrokeData = {
      tool: TOOL.ballpoint,
      style: { color: '#1B1B1FFF', width: 2, stabiliser: 0, dashed: false, nibAngle: 'auto' },
      algorithmVersion: INK_ALGORITHM_VERSION,
      createdAt: { ms: 1_700_000_000_000 + i, counter: 0 },
      pressureMode: 'measured',
      samples: { x: xs, y: ys, t: ts, pressure: ps },
    };
    const id = `s-${String(i)}`;
    decoded.set(id, stroke);
    rects.set(id, { x: x0 - 1, y: y0 - 1, w: 8, h: 7 });
  }

  const pages = {
    record: () => ({
      id: 'p1',
      order: 0,
      size: { w: PAGE_W, h: PAGE_H },
      template: { kind: 'lined' },
      pdfPage: null,
      createdAt: { ms: 0, counter: 0 },
    }),
    page: () => ({
      items: () => [],
      isDeleted: () => false,
    }),
  } as unknown as PagesApi;

  const hit = {
    strokesInRect: (_pageId: string, rect: Rect) => {
      const out: string[] = [];
      for (const [id, r] of rects) {
        if (intersects(r, rect)) out.push(id);
      }
      return out;
    },
    stroke: (_pageId: string, id: string) => decoded.get(id) ?? null,
    strokeBounds: (_pageId: string, id: string) => rects.get(id) ?? null,
  } as unknown as HitTestApi;

  const items = { get: () => undefined } as unknown as ItemKindRegistry;
  const startBox: Rect = { x: 250, y: 380, w: 80, h: 40 };
  const candidates = collectSnapCandidates({
    pageId: 'p1',
    startBox,
    pages,
    hit,
    items,
    excludeStrokeIds: ['s-0'],
  });
  return { pages, hit, items, startBox, candidates };
}

describe('C4 alignment guides — 3,000-stroke (60-sample) page with cached strokeBounds', () => {
  test('collectSnapCandidates (once per drag) and snapBoxMove / snapBoxCornerResize (per pointermove)', async ({
    bench,
  }) => {
    const fixture = buildFixture();

    const collectRes = await bench(
      'collectSnapCandidates (3,000 × 60-sample, cached bounds)',
      () => {
        collectSnapCandidates({
          pageId: 'p1',
          startBox: fixture.startBox,
          pages: fixture.pages,
          hit: fixture.hit,
          items: fixture.items,
          excludeStrokeIds: ['s-0'],
        });
      },
    ).run(RUN);

    const moveRes = await bench('snapBoxMove (per pointermove)', () => {
      snapBoxMove({ x: 258, y: 398, w: 80, h: 40 }, fixture.candidates, 5);
    }).run(RUN);

    const resizeRes = await bench('snapBoxCornerResize (per pointermove)', () => {
      snapBoxCornerResize(fixture.startBox, 'se', 1.15, fixture.candidates, 5);
    }).run(RUN);

    console.info(
      `[bench] C4 3,000-stroke (60-sample, cached bounds): collectSnapCandidates mean=${collectRes.latency.mean.toFixed(3)} ms p99=${collectRes.latency.p99.toFixed(3)} ms; ` +
        `snapBoxMove mean=${moveRes.latency.mean.toFixed(4)} ms p99=${moveRes.latency.p99.toFixed(4)} ms; ` +
        `snapBoxCornerResize mean=${resizeRes.latency.mean.toFixed(4)} ms p99=${resizeRes.latency.p99.toFixed(4)} ms`,
    );

    expect(collectRes.latency.p99).toBeLessThan(COLLECT_P99_BUDGET_MS);
    expect(moveRes.latency.p99).toBeLessThan(MOVE_BUDGET_MS);
    expect(resizeRes.latency.p99).toBeLessThan(MOVE_BUDGET_MS);
  });
});
