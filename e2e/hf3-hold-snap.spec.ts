/**
 * HF3: the draw-and-hold snap replaces only clear shapes bigger than handwriting (`src/engine/tools/holdGate.ts`), and
 * on the web, where there are no haptics, a snap shows one lavender pulse at the Pencil tip
 * (`src/engine/overlay/tipPulse.ts`) that is gone within `PULSE_GONE_MS` (2 s).
 *
 * The glyphs are copied from the HF3 unit corpus (`src/test/ink/handwritingCorpus.ts`, itself built on table (c) of the
 * O1 investigation): that module imports the recogniser through the `@/` alias, so the spec carries its own copy.
 * Sizes are on-screen CSS px, which is what the gate measures, so the same strokes are drawn at both zooms.
 */
import { editorViewport, openNotebook, strokeCount } from './support/editor.ts';
import { fingerPinch } from './support/fingers.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import { expect, test, type Locator, type Page, type TestInfo } from './support/test.ts';

const TARGET_PROJECTS = ['chromium-landscape', 'webkit-landscape', 'webkit-portrait'] as const;

function onlyOnTargetProjects(testInfo: TestInfo): void {
  test.skip(
    !(TARGET_PROJECTS as readonly string[]).includes(testInfo.project.name),
    'HF3 hold-snap checks run on chromium-landscape, webkit-landscape and webkit-portrait',
  );
}

type Vertex = readonly [number, number];

const D = Math.PI / 180;

function ellipseArc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  n = 48,
): Vertex[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  });
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 48): Vertex[] {
  return ellipseArc(cx, cy, r, r, a0, a1, n);
}

interface Glyph {
  readonly name: string;
  readonly vs: readonly Vertex[];
}

/** Corpus units per x-height (x-height 8 units, capitals and ascenders 16, y grows downward). */
const UNITS_PER_X_HEIGHT = 8;

/** Single-stroke letters, digits and capitals from the HF3 corpus that snapped on 68f6943 when held. */
const GLYPHS: readonly Glyph[] = [
  {
    name: 'l (ascender)',
    vs: [
      [0, 0],
      [1, 16],
    ],
  },
  { name: 'o', vs: arc(4, 4, 4, -90 * D, 285 * D) },
  {
    name: 'v',
    vs: [
      [0, 0],
      [3, 8],
      [6, 0],
    ],
  },
  {
    name: 'w',
    vs: [
      [0, 0],
      [2, 8],
      [4, 2],
      [6, 8],
      [8, 0],
    ],
  },
  {
    name: 'z',
    vs: [
      [0, 0],
      [7, 0],
      [0, 8],
      [7, 8],
    ],
  },
  {
    name: 's',
    vs: [...arc(4, 2.5, 2.5, -20 * D, -270 * D, 24), ...arc(4, 7.5, 2.5, -90 * D, 160 * D, 24)],
  },
  {
    name: '4',
    vs: [
      [6, 16],
      [6, 0],
      [0, 11],
      [10, 11],
    ],
  },
  { name: 'D', vs: [[0, 0], [0, 16], ...ellipseArc(0, 8, 9, 8, 90 * D, -90 * D, 32).slice(1)] },
  {
    name: 'N',
    vs: [
      [0, 16],
      [0, 0],
      [11, 16],
      [11, 0],
    ],
  },
  { name: 'O', vs: ellipseArc(6, 8, 6, 8, -90 * D, -465 * D, 64) },
];

function glyph(name: string): Glyph {
  const found = GLYPHS.find((g) => g.name === name);
  if (!found) throw new Error(`unknown glyph ${name}`);
  return found;
}

/** Deliberate shapes in CSS px (corpus sizes or larger), each with its tip at the last vertex. */
const LINE_200_AT_30: readonly Vertex[] = [
  [0, 0],
  [200 * Math.cos(30 * D), 200 * Math.sin(30 * D)],
];
const BOX_140_BY_80: readonly Vertex[] = [
  [0, 0],
  [140, 0],
  [140, 80],
  [0, 80],
  [0, 0],
  [4, 0],
];
const CIRCLE_100: readonly Vertex[] = arc(50, 50, 50, -90 * D, 280 * D, 72);

/** Highlighter strokes in CSS px (corpus `HIGHLIGHTER_NEVER`). */
const HL_CIRCLE_70: readonly Vertex[] = arc(35, 35, 35, -90 * D, 280 * D, 72);
const HL_ZIGZAG_120: readonly Vertex[] = [
  [0, 0],
  [15, 25],
  [30, 0],
  [45, 25],
  [60, 0],
  [75, 25],
  [90, 0],
  [105, 25],
  [120, 0],
];
const HL_CHECK_95: readonly Vertex[] = [
  [0, 40],
  [25, 65],
  [95, 0],
];
const HL_SHORT_56: readonly Vertex[] = [
  [0, 0],
  [56, 0],
];
const HL_STRAIGHT_120: readonly Vertex[] = [
  [0, 0],
  [120, 0],
];

/** Pen points are about this far apart (CSS px) and this far apart in time (ms), like a hand at 500 px/s. */
const STEP_PX = 3;
const POINT_DELAY_MS = 6;

function vertexAt(vs: readonly Vertex[], i: number): Vertex {
  const v = vs[i];
  if (v === undefined) throw new RangeError(`vertex ${String(i)} is outside the polyline`);
  return v;
}

/** Deterministic uniform numbers in [0, 1) (mulberry32, as in `src/test/ink/shapeCorpus.ts`). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface At {
  readonly x: number;
  readonly y: number;
}

/**
 * The polyline `vs` at `scale` CSS px per unit from `origin` (relative to `.viewport`), as pen points about `STEP_PX`
 * apart, each with uniform `jitter` px. The last point is the last vertex exactly (the tip, where the pulse shows).
 */
function penPoints(vs: readonly Vertex[], scale: number, origin: At, jitter = 0): PenStrokePoint[] {
  const rand = mulberry32(0x4f3);
  const j = (): number => (jitter > 0 ? (rand() * 2 - 1) * jitter : 0);
  const at = (v: Vertex): At => ({ x: origin.x + v[0] * scale, y: origin.y + v[1] * scale });
  const first = at(vertexAt(vs, 0));
  const out: PenStrokePoint[] = [{ x: first.x, y: first.y, pressure: 0.5 }];
  for (let i = 1; i < vs.length; i++) {
    const a = at(vertexAt(vs, i - 1));
    const b = at(vertexAt(vs, i));
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP_PX));
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      const last = i === vs.length - 1 && s === steps;
      out.push({
        x: a.x + (b.x - a.x) * f + (last ? 0 : j()),
        y: a.y + (b.y - a.y) * f + (last ? 0 : j()),
        pressure: 0.5,
        delayMs: POINT_DELAY_MS,
      });
    }
  }
  return out;
}

function lastPoint(points: readonly PenStrokePoint[]): PenStrokePoint {
  const last = points.at(-1);
  if (!last) throw new Error('empty stroke');
  return last;
}

/** The pen rests `holdMs` on the last point, then lifts. */
function holdAtEnd(points: readonly PenStrokePoint[], holdMs: number): PenStrokePoint[] {
  const last = lastPoint(points);
  return [...points, { x: last.x, y: last.y, pressure: last.pressure ?? 0.5, delayMs: holdMs }];
}

/** The pen rests `holdMs` half way along the stroke, then goes on and lifts. */
function holdInMiddle(points: readonly PenStrokePoint[], holdMs: number): PenStrokePoint[] {
  const mid = Math.floor(points.length / 2);
  const p = points[mid];
  if (!p) throw new Error('empty stroke');
  return [
    ...points.slice(0, mid + 1),
    { x: p.x, y: p.y, pressure: p.pressure ?? 0.5, delayMs: holdMs },
    ...points.slice(mid + 1),
  ];
}

interface GestureSnapshotView {
  readonly seq: number;
  readonly last: { readonly kind: string } | null;
}

interface HookBridge {
  readonly services?: {
    readonly services: {
      readonly prefs: { readonly accessor: { get(key: string): unknown } };
    };
  };
  readonly editor?: { snapshot(topic: 'gesture'): GestureSnapshotView };
}

/** Copied from `e2e/hf2-ink-sharpness.spec.ts:119`: the gesture topic (`holdShape` events and their counter). */
async function gestureSnapshot(page: Page): Promise<GestureSnapshotView> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __nen?: HookBridge }).__nen?.editor?.snapshot('gesture') ?? {
        seq: 0,
        last: null,
      },
  );
}

/** The live `snap.delayMs` preference (as in `e2e/b3-ink.spec.ts`). */
async function readSnapDelayMs(page: Page): Promise<number> {
  const delayMs = await page.evaluate(() => {
    const nen = (globalThis as unknown as { __nen?: HookBridge }).__nen;
    const g = nen?.services?.services.prefs.accessor.get('gestures') as
      { readonly 'snap.delayMs'?: number } | undefined;
    return g?.['snap.delayMs'];
  });
  if (typeof delayMs !== 'number') {
    throw new Error(`Expected gestures['snap.delayMs'] to be a number, got ${String(delayMs)}`);
  }
  return delayMs;
}

async function selectTool(page: Page, name: string): Promise<void> {
  const btn = page.getByRole('button', { name, exact: true });
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    return;
  }
  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('menuitem', { name }).click();
}

/** One tip pulse as the page saw it: centre in client px, when it was added and removed (`performance.now()`). */
interface PulseRecord {
  readonly x: number;
  readonly y: number;
  readonly added: number;
  readonly removed: number | null;
  readonly ariaHidden: string | null;
  readonly pointerEvents: string;
}

const PULSE_CLASS = 'nen-tip-pulse';

/** Records every tip pulse added to or removed from `.viewport .overlay` from now on. */
async function watchPulses(page: Page): Promise<void> {
  await page.evaluate((className) => {
    interface PulseEl {
      readonly classList: { contains(c: string): boolean };
      getBoundingClientRect(): { left: number; top: number; width: number; height: number };
      getAttribute(name: string): string | null;
    }
    interface Mutation {
      readonly addedNodes: Iterable<unknown>;
      readonly removedNodes: Iterable<unknown>;
    }
    interface Rec {
      x: number;
      y: number;
      added: number;
      removed: number | null;
      ariaHidden: string | null;
      pointerEvents: string;
    }
    const g = globalThis as unknown as {
      document: { querySelector(sel: string): unknown };
      MutationObserver: new (cb: (mutations: readonly Mutation[]) => void) => {
        observe(target: unknown, options: { childList: boolean }): void;
        disconnect(): void;
      };
      getComputedStyle(el: unknown): { pointerEvents: string };
      performance: { now(): number };
      __hf3Pulses?: { records: Rec[]; stop(): void };
    };
    const host = g.document.querySelector('.viewport .overlay');
    if (host === null) throw new Error('Missing .viewport .overlay');
    const records: Rec[] = [];
    const index = new WeakMap<object, number>();
    const isPulse = (n: unknown): n is PulseEl =>
      typeof n === 'object' &&
      n !== null &&
      'classList' in n &&
      (n as PulseEl).classList.contains(className);
    const observer = new g.MutationObserver((mutations) => {
      const now = g.performance.now();
      for (const m of mutations) {
        for (const n of m.addedNodes) {
          if (!isPulse(n)) continue;
          const r = n.getBoundingClientRect();
          index.set(n, records.length);
          records.push({
            x: r.left + r.width / 2,
            y: r.top + r.height / 2,
            added: now,
            removed: null,
            ariaHidden: n.getAttribute('aria-hidden'),
            pointerEvents: g.getComputedStyle(n).pointerEvents,
          });
        }
        for (const n of m.removedNodes) {
          if (!isPulse(n)) continue;
          const i = index.get(n);
          const rec = i === undefined ? undefined : records[i];
          if (rec) rec.removed = now;
        }
      }
    });
    observer.observe(host, { childList: true });
    g.__hf3Pulses?.stop();
    g.__hf3Pulses = {
      records,
      stop: () => {
        observer.disconnect();
      },
    };
  }, PULSE_CLASS);
}

async function readPulses(page: Page): Promise<PulseRecord[]> {
  return page.evaluate(() => {
    const g = globalThis as unknown as { __hf3Pulses?: { records: PulseRecord[] } };
    return (g.__hf3Pulses?.records ?? []).map((r) => ({ ...r }));
  });
}

interface Context {
  readonly page: Page;
  readonly viewport: Locator;
}

/** Draws `points` and checks the stroke stayed freehand: one more stroke, no `holdShape` event, no pulse. */
async function expectStaysAsDrawn(
  ctx: Context,
  label: string,
  points: readonly PenStrokePoint[],
): Promise<void> {
  const { page, viewport } = ctx;
  const strokes = await strokeCount(page);
  const gesture = await gestureSnapshot(page);
  const pulses = (await readPulses(page)).length;
  await drawPenStroke(page, viewport, points);
  await expect.poll(() => strokeCount(page), { message: label }).toBe(strokes + 1);
  expect((await gestureSnapshot(page)).seq, `${label}: no holdShape event`).toBe(gesture.seq);
  expect((await readPulses(page)).length, `${label}: no pulse`).toBe(pulses);
}

/**
 * Upper bound for "the pulse goes away". The pulse lives 280 ms (it is removed when its Web Animation finishes, `tipPulse.ts:143-152`; the clock timer at `:123-128` is only the fallback without the Web Animations API), but both stamps come
 * from page timers and MutationObserver callbacks, which run hundreds of ms late under load (train 13's CI saw 607 ms on
 * webkit-landscape). 2 s is still about 7x the lifetime, so a pulse that lingers or is never removed fails here (and in
 * the 5 s poll above), while one that is merely late does not.
 */
const PULSE_GONE_MS = 2_000;

/**
 * Draws `points` (held at the end) and checks the snap: one more stroke, exactly one `holdShape` event and exactly one
 * pulse, centred within 2 px of the tip, removed within `PULSE_GONE_MS`, `aria-hidden` and `pointer-events: none`.
 */
async function expectSnapsWithPulse(
  ctx: Context,
  label: string,
  points: readonly PenStrokePoint[],
): Promise<void> {
  const { page, viewport } = ctx;
  const box = await viewport.boundingBox();
  if (!box) throw new Error('Missing .viewport');
  const tip = lastPoint(points);
  const strokes = await strokeCount(page);
  const gesture = await gestureSnapshot(page);
  const pulsesBefore = (await readPulses(page)).length;
  await drawPenStroke(page, viewport, points);
  await expect.poll(() => strokeCount(page), { message: label }).toBe(strokes + 1);
  const after = await gestureSnapshot(page);
  expect(after.seq, `${label}: one holdShape event`).toBe(gesture.seq + 1);
  expect(after.last?.kind, label).toBe('holdShape');
  await expect
    .poll(
      async () => (await readPulses(page)).slice(pulsesBefore).every((r) => r.removed !== null),
      {
        message: `${label}: pulse removed`,
        timeout: 5_000,
      },
    )
    .toBe(true);
  const pulses = (await readPulses(page)).slice(pulsesBefore);
  expect(pulses, `${label}: one pulse`).toHaveLength(1);
  const [pulse] = pulses;
  if (!pulse) throw new Error('unreachable');
  expect(Math.abs(pulse.x - (box.x + tip.x)), `${label}: pulse x at the tip`).toBeLessThanOrEqual(
    2,
  );
  expect(Math.abs(pulse.y - (box.y + tip.y)), `${label}: pulse y at the tip`).toBeLessThanOrEqual(
    2,
  );
  expect((pulse.removed ?? Infinity) - pulse.added, `${label}: pulse gone`).toBeLessThanOrEqual(
    PULSE_GONE_MS,
  );
  expect(pulse.ariaHidden, label).toBe('true');
  expect(pulse.pointerEvents, label).toBe('none');
  await expect(page.locator(`.viewport .overlay > .${PULSE_CLASS}`)).toHaveCount(0);
}

/** Handwriting at on-screen `xHeightPx`, laid out in cells from `origin`, `perRow` to a row. */
function handwritingStrokes(
  names: readonly string[],
  xHeightPx: number,
  origin: At,
  perRow: number,
): { label: string; points: PenStrokePoint[] }[] {
  const scale = xHeightPx / UNITS_PER_X_HEIGHT;
  const cellW = 3.2 * xHeightPx;
  const cellH = 3.4 * xHeightPx;
  return names.map((name, i) => ({
    label: `${name} at x-height ${String(xHeightPx)} px`,
    points: penPoints(glyph(name).vs, scale, {
      x: origin.x + (i % perRow) * cellW,
      y: origin.y + Math.floor(i / perRow) * cellH,
    }),
  }));
}

async function undoAll(page: Page, times: number): Promise<void> {
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).first();
  for (let i = 0; i < times; i++) await undo.click();
}

test.describe('HF3 hold snap only for real shapes, with a tip pulse', () => {
  test('[HF3-1] handwriting-size strokes held past the delay stay freehand: no holdShape event, no pulse', async ({
    page,
  }, testInfo) => {
    onlyOnTargetProjects(testInfo);
    await openNotebook(page, 1);
    const viewport = page.locator('.viewport');
    await watchPulses(page);
    const holdMs = (await readSnapDelayMs(page)) + 250;
    const ctx: Context = { page, viewport };
    const names = GLYPHS.map((g) => g.name);

    const strokes = [
      ...handwritingStrokes(names, 18, { x: 80, y: 90 }, 5),
      ...handwritingStrokes(names, 26, { x: 80, y: 230 }, 5),
    ];
    for (const s of strokes) {
      await expectStaysAsDrawn(ctx, `${s.label}, held at the end`, holdAtEnd(s.points, holdMs));
    }
    // A pause inside a letter (the hand stops, then finishes the letter).
    const middle = handwritingStrokes(['l (ascender)', 'o', 'w', 'O'], 26, { x: 80, y: 470 }, 5);
    for (const s of middle) {
      await expectStaysAsDrawn(
        ctx,
        `${s.label}, held in the middle`,
        holdInMiddle(s.points, holdMs),
      );
    }

    // Freehand proof: one undo per stroke empties the page (a snapped stroke takes two: the shape, then the raw ink).
    const total = strokes.length + middle.length;
    await expect.poll(() => strokeCount(page)).toBe(total);
    await undoAll(page, total);
    await expect.poll(() => strokeCount(page)).toBe(0);
  });

  test('[HF3-2] a deliberate line, box and circle still snap with one pulse at the tip; the highlighter straightens only long straight strokes', async ({
    page,
  }, testInfo) => {
    onlyOnTargetProjects(testInfo);
    await openNotebook(page, 1);
    const viewport = page.locator('.viewport');
    await watchPulses(page);
    const holdMs = (await readSnapDelayMs(page)) + 250;
    const ctx: Context = { page, viewport };

    await expectSnapsWithPulse(
      ctx,
      'line 200 px at 30°',
      holdAtEnd(penPoints(LINE_200_AT_30, 1, { x: 80, y: 100 }), holdMs),
    );
    await expectSnapsWithPulse(
      ctx,
      'box 140 × 80 px',
      holdAtEnd(penPoints(BOX_140_BY_80, 1, { x: 330, y: 100 }), holdMs),
    );
    await expectSnapsWithPulse(
      ctx,
      'circle 100 px',
      holdAtEnd(penPoints(CIRCLE_100, 1, { x: 540, y: 90 }), holdMs),
    );

    await selectTool(page, 'Highlighter');
    await expectSnapsWithPulse(
      ctx,
      'highlighter 120 px, 0.5 px jitter',
      holdAtEnd(penPoints(HL_STRAIGHT_120, 1, { x: 80, y: 300 }, 0.5), holdMs),
    );
    const never: { label: string; vs: readonly Vertex[]; origin: At }[] = [
      { label: 'highlighter held circle 70 px', vs: HL_CIRCLE_70, origin: { x: 260, y: 280 } },
      { label: 'highlighter zigzag 120 px', vs: HL_ZIGZAG_120, origin: { x: 400, y: 300 } },
      { label: 'highlighter check mark 95 px', vs: HL_CHECK_95, origin: { x: 80, y: 400 } },
      { label: 'highlighter 56 px (under the floor)', vs: HL_SHORT_56, origin: { x: 260, y: 440 } },
    ];
    for (const n of never) {
      await expectStaysAsDrawn(ctx, n.label, holdAtEnd(penPoints(n.vs, 1, n.origin), holdMs));
    }
  });

  test('[HF3-3] at a second zoom, held handwriting stays and a deliberate line, box and circle snap with the pulse at the tip', async ({
    page,
  }, testInfo) => {
    onlyOnTargetProjects(testInfo);
    await openNotebook(page, 1);
    const viewport = page.locator('.viewport');
    const box = await viewport.boundingBox();
    if (!box) throw new Error('Missing .viewport');
    const zoomBefore = (await editorViewport(page))?.zoom ?? 0;
    expect(zoomBefore).toBeGreaterThan(0);
    await fingerPinch(viewport, {
      center: { x: box.width / 2, y: box.height / 2 },
      startDistance: 200,
      endDistance: 290,
      steps: 8,
    });
    await expect
      .poll(async () => ((await editorViewport(page))?.zoom ?? 0) / zoomBefore)
      .toBeGreaterThan(1.2);
    // Let the camera settle before drawing.
    let zoom = 0;
    await expect
      .poll(async () => {
        const before = zoom;
        zoom = (await editorViewport(page))?.zoom ?? 0;
        return zoom > 0 && Math.abs(zoom - before) < 1e-6;
      })
      .toBe(true);
    test.info().annotations.push({
      type: 'zoom',
      description: `${zoomBefore.toFixed(3)} -> ${zoom.toFixed(3)}`,
    });

    await watchPulses(page);
    const holdMs = (await readSnapDelayMs(page)) + 250;
    const ctx: Context = { page, viewport };

    const strokes = handwritingStrokes(
      ['l (ascender)', 'o', 'w', '4', 'O'],
      22,
      { x: 80, y: 90 },
      5,
    );
    for (const s of strokes) {
      await expectStaysAsDrawn(ctx, `${s.label}, held at the end`, holdAtEnd(s.points, holdMs));
    }
    await expectSnapsWithPulse(
      ctx,
      'line 200 px at 30°',
      holdAtEnd(penPoints(LINE_200_AT_30, 1, { x: 80, y: 220 }), holdMs),
    );
    await expectSnapsWithPulse(
      ctx,
      'box 140 × 80 px',
      holdAtEnd(penPoints(BOX_140_BY_80, 1, { x: 330, y: 220 }), holdMs),
    );
    await expectSnapsWithPulse(
      ctx,
      'circle 100 px',
      holdAtEnd(penPoints(CIRCLE_100, 1, { x: 540, y: 210 }), holdMs),
    );

    await selectTool(page, 'Highlighter');
    await expectSnapsWithPulse(
      ctx,
      'highlighter 120 px, 0.5 px jitter',
      holdAtEnd(penPoints(HL_STRAIGHT_120, 1, { x: 80, y: 420 }, 0.5), holdMs),
    );
    await expectStaysAsDrawn(
      ctx,
      'highlighter held circle 70 px',
      holdAtEnd(penPoints(HL_CIRCLE_70, 1, { x: 260, y: 400 }), holdMs),
    );
  });
});
