// @vitest-environment jsdom
/**
 * The `'scribble'` stroke-end filter (B12 item 5, `INK-6`): one `pages.edit` (one `history.run`) per erase plus one
 * `scribbleErase` gesture event; every refusal commits the stroke as written; the fade lasts exactly `scribbleFadeMs`
 * and is skipped under reduced motion.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findScribbleEraseTargets,
  highlighterComposite,
  isScribbleStroke,
  outlineStroke,
  resolveInkColor,
  SCRIBBLE_CONFIG,
  strokeBounds,
  TOOL,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import { intersects, type Rect } from '@/lib/pure/geometry';
import { createFakeClock, type FakeClock } from '@/test/data/fakeClock';
import { makeStroke } from '@/test/ink/fixtures';
import { INPUT_CONFIG } from '../input/config';
import type { GestureEvent, StrokeEndCandidate, StrokeEndFilter, ToolContext } from '../types';
import {
  createScribbleFilter,
  SCRIBBLE_FADE_CLASS,
  SCRIBBLE_FILTER_CONFIG,
  SCRIBBLE_FILTER_ID,
  type ScribbleFilterDeps,
} from './scribbleFilter';
// region C6
import { dashKit, loadDashKit, withLineStyle } from '@/ink';
// endregion C6

type P = readonly [number, number];

function at<T>(a: readonly T[], i: number): T {
  const v = a[i];
  if (v === undefined) throw new Error(`no item ${String(i)}`);
  return v;
}

/** Samples a polyline every pt, one ms per pt (a brisk pen). */
function polyline(points: readonly P[], tool: ToolCode = TOOL.ballpoint, width = 2): StrokeData {
  const x: number[] = [];
  const y: number[] = [];
  const t: number[] = [];
  let time = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = at(points, i);
    const [bx, by] = at(points, i + 1);
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len));
    for (let k = 0; k < n; k++) {
      x.push(ax + ((bx - ax) * k) / n);
      y.push(ay + ((by - ay) * k) / n);
      t.push(time);
      time += len / n;
    }
  }
  const [lx, ly] = at(points, points.length - 1);
  x.push(lx);
  y.push(ly);
  t.push(time);
  return makeStroke({ tool, style: { width }, x, y, t });
}

/** A written "word": a wave across x 20–60 around y 50. */
function word(tool: ToolCode = TOOL.ballpoint, color?: string): StrokeData {
  const pts: P[] = [];
  for (let x = 20; x <= 60; x++) pts.push([x, 50 + 4 * Math.sin(x / 3)]);
  const s = polyline(pts, tool);
  return color === undefined ? s : { ...s, style: { ...s.style, color } };
}

/** A dense zigzag over x 15–66, legs from y 36 to y 64: crosses the word mid-leg, tips clear of it. */
function scribble(tool: ToolCode = TOOL.ballpoint): StrokeData {
  const pts: P[] = [];
  for (let i = 0; i <= 17; i++) pts.push([15 + i * 3, i % 2 === 0 ? 36 : 64]);
  return polyline(pts, tool);
}

interface Harness {
  readonly ctx: ToolContext;
  readonly filter: StrokeEndFilter;
  readonly strokes: Map<string, StrokeData>;
  readonly overlay: HTMLElement;
  readonly clock: FakeClock;
  readonly edits: string[];
  readonly deleted: string[];
  readonly gestures: GestureEvent[];
  readonly strokesInRect: ReturnType<typeof vi.fn>;
  readonly strokeLookup: ReturnType<typeof vi.fn>;
  setEditRefused(refused: boolean): void;
}

interface HarnessOptions {
  readonly deps?: Partial<ScribbleFilterDeps>;
  readonly reducedMotion?: boolean;
  readonly paper?: string;
  readonly readOnly?: boolean;
  readonly toClient?: ToolContext['camera']['toClient'];
}

function harness(initial: Record<string, StrokeData>, options: HarnessOptions = {}): Harness {
  const strokes = new Map(Object.entries(initial));
  const clock = createFakeClock();
  const overlay = document.createElement('div');
  document.body.append(overlay);
  const edits: string[] = [];
  const deleted: string[] = [];
  const gestures: GestureEvent[] = [];
  let refused = false;
  const strokesInRect = vi.fn((_pageId: string, rect: Rect) =>
    [...strokes].filter(([, s]) => intersects(strokeBounds(s), rect)).map(([id]) => id),
  );
  const strokeLookup = vi.fn((_pageId: string, id: string) => strokes.get(id) ?? null);
  const ctx = {
    readOnly: () => options.readOnly ?? false,
    clock,
    hit: { strokesInRect, stroke: strokeLookup },
    pages: {
      edit<T>(_pageId: string, label: string, fn: (page: never) => T) {
        if (refused) return null;
        edits.push(label);
        const page = {
          deleteStroke(id: string) {
            strokes.delete(id);
            deleted.push(id);
          },
        };
        return { value: fn(page as never) };
      },
      record: () => ({ paper: options.paper ?? 'white' }),
    },
    camera: {
      toClient:
        options.toClient ??
        ((_pageId: string, p: { x: number; y: number }) => ({ x: 100 + 2 * p.x, y: 50 + 2 * p.y })),
      reducedMotion: options.reducedMotion ?? false,
    },
    overlay: { element: overlay, request: () => undefined },
    emitGesture: (event: GestureEvent) => {
      gestures.push(event);
    },
  } as unknown as ToolContext;
  const filter = createScribbleFilter({
    enabled: () => true,
    label: () => 'scribble erase',
    ...options.deps,
  })(ctx);
  return {
    ctx,
    filter,
    strokes,
    overlay,
    clock,
    edits,
    deleted,
    gestures,
    strokesInRect,
    strokeLookup,
    setEditRefused(next) {
      refused = next;
    },
  };
}

function end(data: StrokeData, toolId = 'ballpoint'): StrokeEndCandidate {
  return { pageId: 'p1', toolId, data, bounds: strokeBounds(data) };
}

function fades(h: Harness): NodeListOf<SVGSVGElement> {
  return h.overlay.querySelectorAll<SVGSVGElement>(`svg.${SCRIBBLE_FADE_CLASS}`);
}

beforeEach(() => {
  document.body.replaceChildren();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('[INK-6] fixtures', () => {
  it('the zigzag is a scribble that targets the word; the word is not a scribble', () => {
    const s = scribble();
    expect(isScribbleStroke(s)).toBe(true);
    expect(isScribbleStroke(word())).toBe(false);
    expect(
      findScribbleEraseTargets({ stroke: s, outline: outlineStroke(s), bounds: strokeBounds(s) }, [
        { id: 'w', stroke: word() },
      ]),
    ).toEqual(['w']);
  });
});

describe('[INK-6][HIST-1] scribble filter', () => {
  it('registers as "scribble" with the INPUT_CONFIG thresholds (equal to ink SCRIBBLE_CONFIG)', () => {
    expect(SCRIBBLE_FILTER_ID).toBe('scribble');
    expect(SCRIBBLE_FILTER_CONFIG).toEqual(SCRIBBLE_CONFIG);
  });

  it('erases the crossed word in one edit, emits scribbleErase once and consumes the stroke', () => {
    const h = harness({
      w: word(),
      far: polyline([
        [300, 300],
        [340, 310],
      ]),
    });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect(h.edits).toEqual(['scribble erase']);
    expect(h.deleted).toEqual(['w']);
    expect([...h.strokes.keys()]).toEqual(['far']);
    expect(h.gestures).toEqual([
      { kind: 'scribbleErase', at: h.clock.now(), detail: { count: 1 } },
    ]);
  });

  it('erases with the fountain pen, fineliner and pencil; a pencil target fades with its grain (B1p outline)', () => {
    for (const tool of [TOOL.fountain, TOOL.fineliner, TOOL.pencil] as const) {
      const h = harness({ w: word(TOOL.pencil) });
      expect(h.filter.onStrokeEnd(end(scribble(tool))), `tool ${String(tool)}`).toBe(true);
      expect(h.deleted).toEqual(['w']);
      expect(fades(h)).toHaveLength(1);
      // The grain holes are opposite-wound contours: nonzero fill shows paper through them, as on the canvas.
      expect(fades(h)[0]?.querySelector('path')?.getAttribute('fill-rule')).toBe('nonzero');
    }
  });

  it('commits the stroke when the setting is off, without querying the page', () => {
    const h = harness({ w: word() }, { deps: { enabled: () => false } });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.strokesInRect).not.toHaveBeenCalled();
    expect(h.edits).toEqual([]);
    expect(h.gestures).toEqual([]);
  });

  it('reads the setting at every stroke end', () => {
    let on = false;
    const h = harness({ w: word() }, { deps: { enabled: () => on } });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    on = true;
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
  });

  it('commits the stroke on a read-only notebook', () => {
    const h = harness({ w: word() }, { readOnly: true });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.edits).toEqual([]);
  });

  it('commits handwriting without decoding any neighbour', () => {
    const h = harness({ w: word() });
    expect(h.filter.onStrokeEnd(end(word()))).toBe(false);
    expect(h.strokesInRect).not.toHaveBeenCalled();
    expect(h.strokeLookup).not.toHaveBeenCalled();
  });

  it('commits a scribble on empty paper as ink', () => {
    const h = harness({
      far: polyline([
        [300, 300],
        [340, 310],
      ]),
    });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.strokeLookup).not.toHaveBeenCalled();
    expect(h.edits).toEqual([]);
  });

  it('commits a scribble whose neighbours fail the target rules (a long rule mostly outside the box)', () => {
    const h = harness({
      rule: polyline([
        [0, 50],
        [400, 50],
      ]),
    });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.strokeLookup).toHaveBeenCalledWith('p1', 'rule');
    expect(h.edits).toEqual([]);
    expect(h.strokes.has('rule')).toBe(true);
  });

  it('skips a neighbour whose record is gone between the query and the decode', () => {
    const h = harness({ w: word() });
    h.strokeLookup.mockReturnValueOnce(null);
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.edits).toEqual([]);
  });

  it('commits the stroke when the page refuses the edit: no fade, no event', () => {
    const h = harness({ w: word() });
    h.setEditRefused(true);
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(false);
    expect(h.strokes.has('w')).toBe(true);
    expect(fades(h)).toHaveLength(0);
    expect(h.gestures).toEqual([]);
  });

  it('never erases with the highlighter or tape', () => {
    for (const tool of [TOOL.highlighter, TOOL.tape] as const) {
      const h = harness({ w: word() });
      expect(h.filter.onStrokeEnd(end(scribble(tool)))).toBe(false);
      expect(h.edits).toEqual([]);
    }
  });
});

describe('[INK-6] scribble fade', () => {
  it('draws the erased outlines under the camera transform for exactly scribbleFadeMs (149 ms stays, 150 ms goes)', () => {
    const h = harness({ w: word() });
    expect(INPUT_CONFIG.scribbleFadeMs.value).toBe(150);
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    const [svg] = fades(h);
    expect(svg).toBeDefined();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.style.pointerEvents).toBe('none');
    const group = svg?.querySelector('g');
    expect(group?.getAttribute('transform')).toBe('matrix(2 0 0 2 100 50)');
    const paths = svg?.querySelectorAll('path') ?? [];
    expect(paths).toHaveLength(1);
    expect(paths[0]?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+/);
    expect(paths[0]?.getAttribute('fill')).toBe(
      resolveInkColor(word().style.color, 'light', 'pen'),
    );
    expect(paths[0]?.getAttribute('fill-opacity')).toBeNull();
    h.clock.advance(149);
    expect(fades(h)).toHaveLength(1);
    h.clock.advance(1);
    expect(fades(h)).toHaveLength(0);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  it('places the layer relative to the overlay box', () => {
    const h = harness({ w: word() });
    vi.spyOn(h.overlay, 'getBoundingClientRect').mockReturnValue({
      left: 30,
      top: 20,
      right: 830,
      bottom: 620,
      width: 800,
      height: 600,
      x: 30,
      y: 20,
      toJSON: () => ({}),
    });
    h.filter.onStrokeEnd(end(scribble()));
    expect(fades(h)[0]?.querySelector('g')?.getAttribute('transform')).toBe(
      'matrix(2 0 0 2 70 30)',
    );
  });

  it('is skipped under reduced motion (the erase still happens)', () => {
    const h = harness({ w: word() }, { reducedMotion: true });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect(h.deleted).toEqual(['w']);
    expect(fades(h)).toHaveLength(0);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  it('is skipped for a page that is off screen', () => {
    const h = harness({ w: word() }, { toClient: () => null });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect(fades(h)).toHaveLength(0);
  });

  it('is skipped with a zero fade length', () => {
    const h = harness({ w: word() }, { deps: { fadeMs: 0 } });
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect(fades(h)).toHaveLength(0);
  });

  it('adapts the colours to dark paper and keeps the highlighter translucent', () => {
    const h = harness(
      { w: word(TOOL.ballpoint, '#1A1A1AFF'), hl: word(TOOL.highlighter, '#FFE066FF') },
      { paper: 'dark' },
    );
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect([...h.deleted].sort()).toEqual(['hl', 'w']);
    const fills = [...(fades(h)[0]?.querySelectorAll('path') ?? [])].map((p) => [
      p.getAttribute('fill'),
      p.getAttribute('fill-opacity'),
    ]);
    expect(fills).toContainEqual([resolveInkColor('#1A1A1AFF', 'dark', 'pen'), null]);
    expect(fills).toContainEqual([
      resolveInkColor('#FFE066FF', 'dark', 'highlighter'),
      String(highlighterComposite('dark').alpha),
    ]);
  });

  it('a fade that cannot draw keeps the erase consumed', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = harness(
      { w: word() },
      {
        toClient: () => {
          throw new Error('camera gone');
        },
      },
    );
    expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
    expect(h.deleted).toEqual(['w']);
    expect(h.gestures).toHaveLength(1);
    expect(error).toHaveBeenCalledWith('[scribble] fade failed', expect.any(Error));
  });

  it('destroy removes live fades and cancels their timers', () => {
    const h = harness({
      w: word(),
      w2: polyline([
        [400, 400],
        [401, 401],
      ]),
    });
    h.filter.onStrokeEnd(end(scribble()));
    expect(fades(h)).toHaveLength(1);
    h.filter.destroy?.();
    expect(fades(h)).toHaveLength(0);
    expect(h.clock.pendingTimers()).toBe(0);
    h.filter.destroy?.();
  });
});

// region C6
/** The `d` of each path in the fade a scribble over `target` starts (one fade, one path per erased stroke). */
function c6FadePaths(target: StrokeData): string[] {
  const h = harness({ w: target });
  expect(h.filter.onStrokeEnd(end(scribble()))).toBe(true);
  expect(h.deleted).toEqual(['w']);
  const [svg] = fades(h);
  h.filter.destroy?.();
  return [...(svg?.querySelectorAll('path') ?? [])].map((p) => p.getAttribute('d') ?? '');
}

const c6Moves = (d: string): number => (d.match(/M/g) ?? []).length;

// Loads the dash kit for the rest of this file: keep it last.
describe('[C6 item 8] the scribble fade of a dashed or dotted stroke', () => {
  it('is solid before the dash kit loads (C6 split) and traces the dashes or dots once it has', async () => {
    const solid = word(TOOL.fineliner);
    const looks = (['dashed', 'dotted'] as const).map((look): StrokeData => ({
      ...solid,
      style: withLineStyle(solid.style, look),
    }));
    expect(dashKit()).toBeNull();
    const plain = c6FadePaths(solid);
    expect(plain).toHaveLength(1);
    for (const s of looks) expect(c6FadePaths(s)).toEqual(plain);

    expect(await loadDashKit()).not.toBeNull();
    expect(c6FadePaths(solid)).toEqual(plain);
    for (const s of looks) {
      const [d = ''] = c6FadePaths(s);
      expect(d).not.toBe(plain[0]);
      expect(c6Moves(d)).toBeGreaterThan(c6Moves(plain[0] ?? '') + 1);
    }
  });
});
// endregion C6
