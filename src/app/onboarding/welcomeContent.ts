import { buildTextContent } from '@/features/text';
import {
  encodeStroke,
  INK_ALGORITHM_VERSION,
  SHAPE_KIND,
  shapeSamples,
  TOOL,
  type ShapeFit,
  type StrokeData,
} from '@/ink';
import {
  libraryOf,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
  type HlcTimestamp,
  type ModelContext,
  type WriteOrigin,
} from '@/model';
import { t } from '@/ui/strings';
import { tOnboarding } from './strings';
import {
  WELCOME_LAYOUT,
  WELCOME_PAGE_SIZE,
  WELCOME_SEED_CREATED_AT,
  type ZoneRect,
} from './welcomeLayout';

type ModelDoc = Parameters<typeof libraryOf>[0];

export interface PopulateWelcomeOptions {
  readonly notebookId: string;
  readonly pageIds: readonly [string, string, string];
  readonly model: ModelContext;
  readonly origin: WriteOrigin;
  readonly openDoc: (docId: `lib` | `nb:${string}` | `pg:${string}`) => ModelDoc;
  readonly createdAt?: HlcTimestamp;
}

function makeStrokeBytes(
  xs: readonly number[],
  ys: readonly number[],
  opts: {
    readonly color: string;
    readonly width: number;
    readonly dashed?: boolean;
    readonly createdAt: HlcTimestamp;
    readonly shape?: StrokeData['shape'];
  },
): Uint8Array {
  const n = xs.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const ts = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = xs[i] ?? 0;
    y[i] = ys[i] ?? 0;
    ts[i] = i * 8;
  }
  const stroke: StrokeData = {
    tool: TOOL.ballpoint,
    style: {
      color: opts.color,
      width: opts.width,
      stabiliser: 0,
      dashed: opts.dashed ?? false,
      nibAngle: 0,
    },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: opts.createdAt.ms, counter: opts.createdAt.counter },
    ...(opts.shape !== undefined ? { shape: opts.shape } : {}),
    pressureMode: 'none',
    samples: { x, y, t: ts },
  };
  return encodeStroke(stroke);
}

function makeFittedStrokeBytes(
  fit: ShapeFit,
  rawXs: readonly number[],
  rawYs: readonly number[],
  opts: {
    readonly color: string;
    readonly width: number;
    readonly dashed?: boolean;
    readonly createdAt: HlcTimestamp;
  },
): Uint8Array {
  const n = rawXs.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const ts = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = rawXs[i] ?? 0;
    y[i] = rawYs[i] ?? 0;
    ts[i] = i * 100;
  }
  const raw: StrokeData = {
    tool: TOOL.ballpoint,
    style: {
      color: opts.color,
      width: opts.width,
      stabiliser: 0,
      dashed: opts.dashed ?? false,
      nibAngle: 0,
    },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: opts.createdAt.ms, counter: opts.createdAt.counter },
    pressureMode: 'none',
    samples: { x, y, t: ts },
  };
  const fitted = shapeSamples(fit, raw);
  if (!fitted) {
    throw new Error('Failed to generate fitted Welcome stroke');
  }
  return encodeStroke(fitted);
}

function makeZoneBorderStroke(zone: ZoneRect, createdAt: HlcTimestamp): Uint8Array {
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  return makeFittedStrokeBytes(
    { kind: SHAPE_KIND.rectangle, params: [cx, cy, zone.w, zone.h, 0] },
    [zone.x, zone.x + zone.w],
    [zone.y, zone.y + zone.h],
    {
      color: '#BCA5F2FF',
      width: 1.5,
      dashed: true,
      createdAt,
    },
  );
}

function makeSquiggleStroke(zone: ZoneRect, createdAt: HlcTimestamp): Uint8Array {
  const xs: number[] = [];
  const ys: number[] = [];
  const startX = zone.x + 48;
  const width = zone.w - 96;
  const midY = zone.y + zone.h / 2;
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    xs.push(startX + u * width);
    ys.push(midY + Math.sin(u * Math.PI * 4) * 26);
  }
  return makeStrokeBytes(xs, ys, {
    color: '#9373D1FF',
    width: 3,
    createdAt,
  });
}

export interface WelcomeTypoStrokeSpec {
  readonly dx: readonly number[];
  readonly dy: readonly number[];
  readonly width: number;
}

/**
 * Placeholder non-letterform strokes for Exercise 3 ("Erase a mistake").
 * Kept behind a single exported constant so Kavin's recorded word drops in with no code change.
 */
export const WELCOME_TYPO_STROKES: readonly WelcomeTypoStrokeSpec[] = Object.freeze([
  {
    dx: [0, 20, 35, 55, 75, 95, 120, 145, 170, 195, 220, 245],
    dy: [0, -28, 4, -22, 8, -18, 2, -20, 4, -18, 4, -14],
    width: 3,
  },
  {
    dx: [-8, 28],
    dy: [-18, -20],
    width: 2.5,
  },
]);

function makeTypoStrokes(zone: ZoneRect, createdAt: HlcTimestamp): readonly Uint8Array[] {
  const baseX = zone.x + 120;
  const baseY = zone.y + zone.h / 2 + 8;
  return WELCOME_TYPO_STROKES.map((spec) =>
    makeStrokeBytes(
      spec.dx.map((x) => baseX + x),
      spec.dy.map((y) => baseY + y),
      {
        color: '#191820FF',
        width: spec.width,
        createdAt,
      },
    ),
  );
}

function makeCircleGuideStroke(zone: ZoneRect, createdAt: HlcTimestamp): Uint8Array {
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  const r = 64;
  return makeFittedStrokeBytes(
    { kind: SHAPE_KIND.ellipse, params: [cx, cy, r, r, 0] },
    [cx - r, cx + r],
    [cy, cy],
    {
      color: '#BCA5F2FF',
      width: 1.5,
      dashed: true,
      createdAt,
    },
  );
}

/**
 * Populates the Welcome notebook (lib entry, notebook doc, and 3 interactive exercise pages)
 * using only model accessors, `buildTextContent`, and `encodeStroke` (B13 §10.2).
 */
export function populateWelcomeNotebook(options: PopulateWelcomeOptions): void {
  const { notebookId, pageIds, model, origin, openDoc } = options;
  const createdAt = options.createdAt ?? WELCOME_SEED_CREATED_AT;
  const [p1Id, p2Id, p3Id] = pageIds;

  const libDoc = openDoc('lib');
  const lib = libraryOf(libDoc, model);
  lib.notebooks.create(
    {
      id: notebookId,
      title: t('onboarding.welcomeTitle'),
      cover: { kind: 'color', value: '#9373D1' },
      createdAt,
    },
    origin,
  );

  const nbDoc = openDoc(notebookDocId(notebookId));
  const nb = notebookOf(nbDoc, model);
  nb.ensureMeta(
    {
      notebookId,
      defaults: {
        size: WELCOME_PAGE_SIZE,
        template: { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' },
        paper: 'white',
      },
    },
    origin,
  );

  const pageOrder = ['a0', 'a1', 'a2'] as const;
  pageIds.forEach((pid, index) => {
    const order = pageOrder[index] ?? `a${String(index)}`;
    nb.pages.create(
      {
        id: pid,
        order,
        size: WELCOME_PAGE_SIZE,
        template: { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' },
        paper: 'white',
        createdAt,
      },
      origin,
    );
  });

  // Page 1: Masthead + Exercise 1 (Write) + Exercise 2 (Undo & Redo)
  const p1 = pageOf(openDoc(pageDocId(p1Id)), model);
  p1.ensureMeta({ pageId: p1Id, notebookId }, origin);
  p1.createItem(
    {
      id: `${p1Id}-masthead-title`,
      kind: 'text',
      frame: WELCOME_LAYOUT.mastheadTitle,
      z: 'a0',
      createdAt,
      content: buildTextContent(t('brand.name')),
      style: { face: 'inter', size: 22, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p1.createItem(
    {
      id: `${p1Id}-masthead-byline`,
      kind: 'text',
      frame: WELCOME_LAYOUT.mastheadByline,
      z: 'a1',
      createdAt,
      content: buildTextContent(t('brand.subtitle')),
      style: { face: 'inter', size: 14, color: '#565169' },
      autoWidth: false,
    },
    origin,
  );
  p1.createItem(
    {
      id: `${p1Id}-masthead-sub`,
      kind: 'text',
      frame: WELCOME_LAYOUT.mastheadSub,
      z: 'a2',
      createdAt,
      content: buildTextContent(tOnboarding('onboarding.mastheadSubtitle')),
      style: { face: 'inter', size: 13, color: '#565169' },
      autoWidth: false,
    },
    origin,
  );
  p1.createItem(
    {
      id: `${p1Id}-ex1-prompt`,
      kind: 'text',
      frame: WELCOME_LAYOUT.ex1Prompt,
      z: 'a3',
      createdAt,
      content: buildTextContent(`1. ${t('onboarding.ex1Title')}`),
      style: { face: 'inter', size: 15, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p1.setStroke(`${p1Id}-ex1-zone`, makeZoneBorderStroke(WELCOME_LAYOUT.ex1Zone, createdAt), origin);

  p1.createItem(
    {
      id: `${p1Id}-ex2-prompt`,
      kind: 'text',
      frame: WELCOME_LAYOUT.ex2Prompt,
      z: 'a4',
      createdAt,
      content: buildTextContent(`2. ${t('onboarding.ex2Title')}\n${t('onboarding.ex2Hint')}`),
      style: { face: 'inter', size: 14, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p1.setStroke(`${p1Id}-ex2-zone`, makeZoneBorderStroke(WELCOME_LAYOUT.ex2Zone, createdAt), origin);
  p1.setStroke(
    `${p1Id}-ex2-squiggle`,
    makeSquiggleStroke(WELCOME_LAYOUT.ex2Zone, createdAt),
    origin,
  );

  // Page 2: Exercise 3 (Scribble to erase) + Exercise 4 (Draw & hold circle)
  const p2 = pageOf(openDoc(pageDocId(p2Id)), model);
  p2.ensureMeta({ pageId: p2Id, notebookId }, origin);
  p2.createItem(
    {
      id: `${p2Id}-ex3-prompt`,
      kind: 'text',
      frame: WELCOME_LAYOUT.ex3Prompt,
      z: 'a0',
      createdAt,
      content: buildTextContent(
        `3. ${t('onboarding.ex3Title')} (${tOnboarding('onboarding.typoWord')})\n${t('onboarding.ex3Hint')}`,
      ),
      style: { face: 'inter', size: 14, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p2.setStroke(`${p2Id}-ex3-zone`, makeZoneBorderStroke(WELCOME_LAYOUT.ex3Zone, createdAt), origin);
  const typoStrokes = makeTypoStrokes(WELCOME_LAYOUT.ex3Zone, createdAt);
  typoStrokes.forEach((bytes, idx) => {
    p2.setStroke(`${p2Id}-ex3-typo-${String(idx)}`, bytes, origin);
  });

  p2.createItem(
    {
      id: `${p2Id}-ex4-prompt`,
      kind: 'text',
      frame: WELCOME_LAYOUT.ex4Prompt,
      z: 'a1',
      createdAt,
      // Frozen welcome-v1 seed text, not the live card copy (ADR-0003 §1; see ./strings.ts).
      content: buildTextContent(
        `4. ${tOnboarding('onboarding.seedV1Ex4Title')}\n${tOnboarding('onboarding.seedV1Ex4Hint')}`,
      ),
      style: { face: 'inter', size: 14, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p2.setStroke(`${p2Id}-ex4-zone`, makeZoneBorderStroke(WELCOME_LAYOUT.ex4Zone, createdAt), origin);
  p2.setStroke(
    `${p2Id}-ex4-guide`,
    makeCircleGuideStroke(WELCOME_LAYOUT.ex4Zone, createdAt),
    origin,
  );

  // Page 3: Exercise 5 (Pinch to zoom) + miniature secret note
  const p3 = pageOf(openDoc(pageDocId(p3Id)), model);
  p3.ensureMeta({ pageId: p3Id, notebookId }, origin);
  p3.createItem(
    {
      id: `${p3Id}-ex5-prompt`,
      kind: 'text',
      frame: WELCOME_LAYOUT.ex5Prompt,
      z: 'a0',
      createdAt,
      content: buildTextContent(`5. ${t('onboarding.ex5Title')}\n${t('onboarding.ex5Hint')}`),
      style: { face: 'inter', size: 14, color: '#191820' },
      autoWidth: false,
    },
    origin,
  );
  p3.setStroke(`${p3Id}-ex5-zone`, makeZoneBorderStroke(WELCOME_LAYOUT.ex5Zone, createdAt), origin);
  p3.createItem(
    {
      id: `${p3Id}-ex5-secret`,
      kind: 'text',
      frame: WELCOME_LAYOUT.secretNote,
      z: 'a1',
      createdAt,
      content: buildTextContent(tOnboarding('onboarding.secretNote')),
      style: { face: 'inter', size: 6, color: '#7151B8' },
      autoWidth: false,
    },
    origin,
  );
}
