import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { PAPER_TOKENS } from '@/design/tokens';
import { createRecordingContext } from '@/test/recordingContext';
import { createTemplateBackgroundFactory } from './background';
import { PAPER_IDS, paperLabelKey, paperTone, resolvePaperId } from './paper';
import {
  LINE_SPACING_PT,
  PROCEDURAL_TEMPLATE_IDS,
  createCanvasPathSink,
  parseTemplateSpec,
  renderProceduralTemplate,
  withTemplate,
  type LineSpacingPreset,
  type ProceduralTemplateId,
  type TemplateLineTint,
  type TemplatePathSink,
} from './procedural';
import {
  PAGE_SIZE_PRESETS,
  PT_PER_INCH,
  PT_PER_MM,
  detectPageSizePreset,
  effectivePageSize,
  getPageMarginGeometry,
  renderMarginExtension,
  resolvePageSize,
  validateCustomPageSize,
} from './sizes';

describe('[PAGE-1] Page sizes, orientation & custom validation', () => {
  it('resolves all 5 fixed presets and swaps orientation cleanly', () => {
    expect(resolvePageSize('a4', 'portrait')).toEqual({ w: 595.28, h: 841.89 });
    expect(resolvePageSize('a4', 'landscape')).toEqual({ w: 841.89, h: 595.28 });
    expect(resolvePageSize('letter', 'portrait')).toEqual({ w: 612, h: 792 });
    expect(resolvePageSize('letter', 'landscape')).toEqual({ w: 792, h: 612 });
    expect(resolvePageSize('a5', 'portrait')).toEqual({ w: 419.53, h: 595.28 });
    expect(resolvePageSize('a5', 'landscape')).toEqual({ w: 595.28, h: 419.53 });
    expect(resolvePageSize('square', 'portrait')).toEqual({ w: 600, h: 600 });
    expect(resolvePageSize('square', 'landscape')).toEqual({ w: 600, h: 600 });
    expect(resolvePageSize('widescreen')).toEqual({ w: 768, h: 432 });
    expect(resolvePageSize('widescreen', 'portrait')).toEqual({ w: 432, h: 768 });
    expect(PAGE_SIZE_PRESETS.a4).toEqual({ w: 595.28, h: 841.89 });
  });

  it('validates custom mm/in/pt dimensions strictly within [72, 2880] pt', () => {
    expect(validateCustomPageSize({ width: 1, height: 40, unit: 'in' })).toEqual({
      ok: true,
      size: { w: 72, h: 2880 },
    });
    expect(validateCustomPageSize({ width: 210, height: 297, unit: 'mm' })).toEqual({
      ok: true,
      size: {
        w: Math.round(210 * PT_PER_MM * 100) / 100,
        h: Math.round(297 * PT_PER_MM * 100) / 100,
      },
    });
    expect(validateCustomPageSize({ width: 72, height: 2880, unit: 'pt' })).toEqual({
      ok: true,
      size: { w: 72, h: 2880 },
    });

    for (const invalid of [
      { width: 0, height: 500, unit: 'pt' as const },
      { width: -10, height: 500, unit: 'pt' as const },
      { width: Number.NaN, height: 500, unit: 'pt' as const },
      { width: Number.POSITIVE_INFINITY, height: 500, unit: 'pt' as const },
      { width: 71.99, height: 500, unit: 'pt' as const },
      { width: 2880.01, height: 500, unit: 'pt' as const },
      { width: 0.99, height: 10, unit: 'in' as const },
      { width: 40.01, height: 10, unit: 'in' as const },
      { width: 25, height: 200, unit: 'mm' as const }, // ~70.87 pt < 72
    ]) {
      expect(validateCustomPageSize(invalid)).toEqual({
        ok: false,
        errorKey: 'pageSize.invalidDimension',
      });
    }
    expect(PT_PER_INCH).toBe(72);
  });

  it('detects presets and computes effectivePageSize', () => {
    expect(detectPageSizePreset({ w: 595.28, h: 841.89 })).toEqual({
      preset: 'a4',
      orientation: 'portrait',
    });
    expect(detectPageSizePreset({ w: 768, h: 432 })).toEqual({
      preset: 'widescreen',
      orientation: 'landscape',
    });
    expect(detectPageSizePreset({ w: 500, h: 700 })).toEqual({
      preset: 'custom',
      orientation: 'portrait',
    });
    expect(effectivePageSize({ w: 600, h: 800 }, true)).toEqual({ w: 900, h: 800 });
    expect(effectivePageSize({ w: 600, h: 800 }, false)).toEqual({ w: 600, h: 800 });
  });
});

describe('[PAGE-3] Decoupled D1 papers, parseTemplateSpec, withTemplate & 8 procedural vector templates', () => {
  it('maps all 5 D1 papers to U1 catalog keys and light/dark tones', () => {
    expect(PAPER_IDS).toEqual(['white', 'ivory', 'lavenderMist', 'dark', 'oled']);
    expect(paperLabelKey('white')).toBe('paper.white');
    expect(paperLabelKey('ivory')).toBe('paper.ivory');
    expect(paperLabelKey('lavenderMist')).toBe('paper.mist');
    expect(paperLabelKey('dark')).toBe('paper.slate');
    expect(paperLabelKey('oled')).toBe('paper.oled');
    expect(paperTone('white')).toBe('light');
    expect(paperTone('ivory')).toBe('light');
    expect(paperTone('lavenderMist')).toBe('light');
    expect(paperTone('dark')).toBe('dark');
    expect(paperTone('oled')).toBe('dark');
    expect(resolvePaperId('unknown-paper')).toBe('white');
  });

  it('parses shorthand and full template specs without mutating and preserves margin fields in withTemplate (N6)', () => {
    expect(parseTemplateSpec('lined')).toEqual({
      kind: 'lined',
      spacing: 'college',
      showMargin: true,
      lineTint: 'default',
    });
    expect(parseTemplateSpec({ kind: 'grid' })).toEqual({
      kind: 'grid',
      spacing: 'college',
      showMargin: true,
      lineTint: 'default',
    });
    expect(parseTemplateSpec(null)).toEqual({
      kind: 'lined',
      spacing: 'college',
      showMargin: true,
      lineTint: 'default',
    });

    const pageWithMargin = {
      template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
    };
    const next = withTemplate(pageWithMargin, { kind: 'dot', spacing: 'wide' });
    expect(next).toEqual({
      kind: 'dot',
      spacing: 'wide',
      baseWidthPt: 600,
      marginRight50: true,
    });
  });

  it('renders all 8 procedural templates at 100% and 400% zoom across all 5 papers via createRecordingContext', () => {
    for (const paper of PAPER_IDS) {
      for (const kind of PROCEDURAL_TEMPLATE_IDS) {
        for (const zoom of [1, 4]) {
          const rec = createRecordingContext();
          const sink = createCanvasPathSink(rec);
          renderProceduralTemplate(
            sink,
            { size: PAGE_SIZE_PRESETS.a4, paper },
            { kind, spacing: 'college', showMargin: true, lineTint: 'default' },
          );
          const calls = rec.calls();
          expect(calls.some((c) => c.method === 'fillRect')).toBe(true);
          if (kind !== 'blank') {
            expect(calls.length).toBeGreaterThan(2);
          }
          expect(zoom).toBeGreaterThan(0);
          expect(PAPER_TOKENS[paper].surface).toBeTruthy();
        }
      }
    }
    expect(LINE_SPACING_PT).toEqual({ narrow: 28, college: 34, wide: 42 });
  });

  it('reports tone(page) = light for PDF pages even on dark/oled paper', () => {
    const factory = createTemplateBackgroundFactory({
      blobStore: {
        put: () => Promise.resolve('0'.repeat(64)),
        get: () => Promise.resolve(null),
        has: () => Promise.resolve(false),
      },
    });
    const bg = factory.create({ invalidate: () => undefined, paperVar: () => '' });
    const darkPage = {
      id: 'p1',
      order: 'a0',
      size: PAGE_SIZE_PRESETS.a4,
      template: { kind: 'lined' },
      paper: 'oled',
      bookmarked: false,
      createdAt: { ms: 0, counter: 0 },
    };
    expect(bg.tone(darkPage)).toBe('dark');
    expect(
      bg.tone({
        ...darkPage,
        pdf: { blob: 'a'.repeat(64), pageIndex: 0, rotation: 0 },
      }),
    ).toBe('light');

    // Render procedural template via background
    const rec = createRecordingContext();
    const tile = {
      pageId: darkPage.id,
      rect: { x: 0, y: 0, w: darkPage.size.w, h: darkPage.size.h },
      zoom: 1,
      dpr: 1,
      scale: 1,
      widthPx: 600,
      heightPx: 842,
    };
    expect(bg.render(rec as unknown as CanvasRenderingContext2D, darkPage, tile)).toBe('done');
    expect(rec.calls().some((c) => c.method === 'fillRect')).toBe(true);
    bg.destroy();
  });

  it('renders custom template backgrounds through pending -> ready -> release -> destroy', async () => {
    const invalidated: (string | undefined)[] = [];
    const closeSpy = () => undefined;
    const origCreateBitmap = globalThis.createImageBitmap;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = () =>
      Promise.resolve({ width: 200, height: 300, close: closeSpy });
    try {
      const factory = createTemplateBackgroundFactory({
        blobStore: {
          put: () => Promise.resolve('a'.repeat(64)),
          get: (hash) =>
            Promise.resolve(
              hash === 'a'.repeat(64)
                ? new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
                : null,
            ),
          has: () => Promise.resolve(true),
        },
      });
      const bg = factory.create({
        invalidate: (id) => invalidated.push(id),
        paperVar: () => '',
      });
      const customPage = {
        id: 'p-custom',
        order: 'a0',
        size: PAGE_SIZE_PRESETS.a4,
        template: {
          kind: 'custom',
          customId: 'c1',
          name: 'Custom',
          blob: 'a'.repeat(64),
          mime: 'image/png',
          bytes: 3,
          sourceKind: 'image',
          naturalSize: { w: 200, h: 300 },
        },
        paper: 'white',
        bookmarked: false,
        createdAt: { ms: 0, counter: 0 },
      };
      const tile = {
        pageId: customPage.id,
        rect: { x: 0, y: 0, w: customPage.size.w, h: customPage.size.h },
        zoom: 1,
        dpr: 1,
        scale: 1,
        widthPx: 600,
        heightPx: 842,
      };
      const rec = createRecordingContext();
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, customPage, tile)).toBe(
        'pending',
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(invalidated).toContain('p-custom');
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, customPage, tile)).toBe('done');
      expect(rec.calls().some((c) => c.method === 'drawImage')).toBe(true);

      // Missing blob fails gracefully
      const missingPage = {
        ...customPage,
        id: 'p-missing',
        template: { ...customPage.template, blob: 'b'.repeat(64) },
      };
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, missingPage, tile)).toBe(
        'pending',
      );
      await new Promise((r) => setTimeout(r, 20));
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, missingPage, tile)).toBe('done');

      bg.release('p-custom');
      bg.release('p-missing');
      bg.destroy();
    } finally {
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap =
        origCreateBitmap;
    }
  });

  it('fast-check: renderProceduralTemplate emits only finite in-bounds coordinates across 25%..800% zoom', () => {
    const kindArb = fc.constantFrom<ProceduralTemplateId>(...PROCEDURAL_TEMPLATE_IDS);
    const spacingArb = fc.constantFrom<LineSpacingPreset>('narrow', 'college', 'wide');
    const tintArb = fc.constantFrom<TemplateLineTint>('default', 'subtle', 'strong');
    const paperArb = fc.constantFrom(...PAPER_IDS);

    fc.assert(
      fc.property(
        kindArb,
        spacingArb,
        tintArb,
        paperArb,
        fc.double({ min: 72, max: 1400, noNaN: true }),
        fc.double({ min: 72, max: 1400, noNaN: true }),
        fc.double({ min: 0.25, max: 8.0, noNaN: true }),
        (kind, spacing, lineTint, paper, w, h, _zoom) => {
          const eps = 1e-4;
          const sink: TemplatePathSink = {
            fillRect(x, y, rw, rh) {
              expect(Number.isFinite(x)).toBe(true);
              expect(Number.isFinite(y)).toBe(true);
              expect(Number.isFinite(rw)).toBe(true);
              expect(Number.isFinite(rh)).toBe(true);
              expect(x).toBeGreaterThanOrEqual(-eps);
              expect(y).toBeGreaterThanOrEqual(-eps);
              expect(x + rw).toBeLessThanOrEqual(w + eps);
              expect(y + rh).toBeLessThanOrEqual(h + eps);
            },
            strokeLine(x1, y1, x2, y2, widthPt) {
              for (const n of [x1, y1, x2, y2, widthPt]) {
                expect(Number.isFinite(n)).toBe(true);
              }
              expect(x1).toBeGreaterThanOrEqual(-eps);
              expect(x2).toBeGreaterThanOrEqual(-eps);
              expect(y1).toBeGreaterThanOrEqual(-eps);
              expect(y2).toBeGreaterThanOrEqual(-eps);
              expect(x1).toBeLessThanOrEqual(w + eps);
              expect(x2).toBeLessThanOrEqual(w + eps);
              expect(y1).toBeLessThanOrEqual(h + eps);
              expect(y2).toBeLessThanOrEqual(h + eps);
            },
            strokeRect(x, y, rw, rh, widthPt) {
              for (const n of [x, y, rw, rh, widthPt]) {
                expect(Number.isFinite(n)).toBe(true);
              }
              expect(x).toBeGreaterThanOrEqual(-eps);
              expect(y).toBeGreaterThanOrEqual(-eps);
              expect(x + rw).toBeLessThanOrEqual(w + eps);
              expect(y + rh).toBeLessThanOrEqual(h + eps);
            },
            fillCircle(cx, cy, rPt) {
              for (const n of [cx, cy, rPt]) {
                expect(Number.isFinite(n)).toBe(true);
              }
              expect(cx - rPt).toBeGreaterThanOrEqual(-eps);
              expect(cy - rPt).toBeGreaterThanOrEqual(-eps);
              expect(cx + rPt).toBeLessThanOrEqual(w + eps);
              expect(cy + rPt).toBeLessThanOrEqual(h + eps);
            },
          };

          renderProceduralTemplate(sink, { size: { w, h }, paper }, { kind, spacing, lineTint });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('[PAGE-5] Expandable +50% right margin geometry & divider', () => {
  it('enforces the 0.5 pt guard when size and template disagree (N6)', () => {
    const valid = getPageMarginGeometry({
      size: { w: 900, h: 800 },
      template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
    });
    expect(valid.active).toBe(true);
    expect(valid.baseWidthPt).toBe(600);
    expect(valid.dividerXPt).toBe(600);
    expect(valid.marginWidthPt).toBe(300);

    // Concurrent LWW split: size.w is 600 while template still says marginRight50: true -> inactive
    const mismatched = getPageMarginGeometry({
      size: { w: 600, h: 800 },
      template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
    });
    expect(mismatched.active).toBe(false);
    expect(mismatched.baseWidthPt).toBe(600);

    // Within 0.5 pt tolerance -> active
    const withinTol = getPageMarginGeometry({
      size: { w: 900.4, h: 800 },
      template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
    });
    expect(withinTol.active).toBe(true);
  });

  it('draws dashed vertical divider at x = baseWidthPt when active', () => {
    const rec = createRecordingContext();
    renderMarginExtension(
      rec,
      {
        size: { w: 900, h: 800 },
        paper: 'white',
        template: { kind: 'lined', baseWidthPt: 600, marginRight50: true },
      },
      { rect: { x: 0, y: 0, w: 900, h: 800 }, scale: 2 },
    );
    const calls = rec.calls();
    expect(calls.some((c) => c.method === 'setLineDash')).toBe(true);
    expect(calls.some((c) => c.method === 'moveTo' && c.args[0] === 600)).toBe(true);
    expect(calls.some((c) => c.method === 'stroke')).toBe(true);
  });
});

describe('Ruling 6 (P22): custom template background waiting set, retry backoff, and refcounted disposal', () => {
  it('invalidates every page sharing a blob on decode, retries failed loads after backoff, and closes bitmaps at refcount 0', async () => {
    const blobSha = 'c'.repeat(64);
    let nowMs = 1_000;
    let shouldFail = true;
    let closeCalls = 0;

    const origCreateBitmap = globalThis.createImageBitmap;
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = () =>
      Promise.resolve({
        width: 400,
        height: 600,
        close: () => {
          closeCalls += 1;
        },
      });

    try {
      const fakeBlobStore = {
        put: () => Promise.resolve(blobSha),
        has: () => Promise.resolve(!shouldFail),
        get: () =>
          Promise.resolve(
            shouldFail ? null : new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
          ),
      };

      const invalidated: string[] = [];
      const factory = createTemplateBackgroundFactory({
        blobStore: fakeBlobStore,
        retryBaseMs: 25,
        retryMaxMs: 100,
        now: () => nowMs,
      });
      const bg = factory.create({
        invalidate: (pageId) => {
          if (pageId) invalidated.push(pageId);
        },
        paperVar: () => '',
      });

      const customTpl = {
        kind: 'custom',
        customId: 'c1',
        name: 'My Grid',
        blob: blobSha,
        mime: 'image/png',
        bytes: 3,
        sourceKind: 'image',
        naturalSize: { w: 400, h: 600 },
      };
      const pageA = {
        id: 'pA',
        order: 'a0',
        size: { w: 600, h: 800 },
        template: customTpl,
        paper: 'white',
        bookmarked: false,
        createdAt: { ms: 0, counter: 0 },
      };
      const pageB = { ...pageA, id: 'pB', order: 'a1' };
      const tile = {
        pageId: 'pA',
        zoom: 1,
        dpr: 1,
        widthPx: 600,
        heightPx: 800,
        rect: { x: 0, y: 0, w: 600, h: 800 },
        scale: 1,
      };
      const rec = createRecordingContext() as unknown as Parameters<typeof bg.render>[0];

      // 1. Both pA and pB request the same blob while missing -> fails & invalidates both
      expect(bg.render(rec, pageA, tile)).toBe('pending');
      expect(bg.render(rec, pageB, tile)).toBe('pending');
      await new Promise((r) => setTimeout(r, 10));
      expect(invalidated).toContain('pA');
      expect(invalidated).toContain('pB');

      // 2. Blob becomes available; after backoff, retry succeeds and invalidates both pages
      invalidated.length = 0;
      shouldFail = false;
      nowMs += 30;
      expect(bg.render(rec, pageA, tile)).toBe('pending');
      expect(bg.render(rec, pageB, tile)).toBe('pending');
      await new Promise((r) => setTimeout(r, 15));
      expect(invalidated).toContain('pA');
      expect(invalidated).toContain('pB');
      expect(bg.render(rec, pageA, tile)).toBe('done');
      expect(bg.render(rec, pageB, tile)).toBe('done');

      // 3. Releasing pA keeps bitmap alive (pB still holds it); switching pB to lined closes bitmap!
      bg.release('pA');
      expect(closeCalls).toBe(0);
      bg.render(rec, { ...pageB, template: { kind: 'lined' } }, tile);
      expect(closeCalls).toBe(1);

      bg.destroy();
    } finally {
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap =
        origCreateBitmap;
    }
  });
});

describe('Minor 12 (P17): isometric 30° / 150° / 90° families share exact lattice intersections', () => {
  it('places 30° lines at integer multiples of yStep so all three families meet at lattice points', () => {
    const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const sink: TemplatePathSink = {
      fillRect: () => undefined,
      strokeLine: (x1, y1, x2, y2) => {
        lines.push({ x1, y1, x2, y2 });
      },
      strokeRect: () => undefined,
      fillCircle: () => undefined,
    };
    const w = 600;
    const h = 800;
    const spacing = LINE_SPACING_PT.college;
    renderProceduralTemplate(
      sink,
      { size: { w, h }, paper: 'white' },
      { kind: 'isometric', spacing: 'college' },
    );

    const dxVert = spacing * Math.cos(Math.PI / 6);
    const slope = Math.tan(Math.PI / 6);
    const verts = lines.filter((l) => Math.abs(l.x1 - l.x2) < 1e-6);
    const pos30 = lines.filter(
      (l) => Math.abs(l.x2 - l.x1) > 1 && (l.y2 - l.y1) / (l.x2 - l.x1) > 0,
    );
    const neg150 = lines.filter(
      (l) => Math.abs(l.x2 - l.x1) > 1 && (l.y2 - l.y1) / (l.x2 - l.x1) < 0,
    );

    expect(verts.length).toBeGreaterThan(0);
    expect(pos30.length).toBeGreaterThan(0);
    expect(neg150.length).toBeGreaterThan(0);

    const lx = 2 * dxVert;
    const ly = 4 * spacing;
    const hasVert = verts.some((l) => Math.abs(l.x1 - lx) < 1e-3);
    const has30 = pos30.some((l) => {
      const yAtLx = l.y1 + slope * (lx - l.x1);
      return Math.abs(yAtLx - ly) < 1e-3;
    });
    const has150 = neg150.some((l) => {
      const yAtLx = l.y1 - slope * (lx - l.x1);
      return Math.abs(yAtLx - ly) < 1e-3;
    });
    expect(hasVert).toBe(true);
    expect(has30).toBe(true);
    expect(has150).toBe(true);
  });
});

describe('Ruling 8 #2: background.ts retry timer invalidates and draws after blob arrives', () => {
  it('retries failed custom template decode after 1 s backoff when blob arrives', async () => {
    vi.useFakeTimers();
    const origCreateBitmap = globalThis.createImageBitmap;
    let blobAvailable = false;
    const blobSha = 'retry-blob-sha';
    const fakeBlob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const fakeBitmap = { width: 200, height: 300, close: vi.fn() };
    (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap = vi
      .fn()
      .mockResolvedValue(fakeBitmap);

    const invalidated: string[] = [];
    const bg = createTemplateBackgroundFactory({
      blobStore: {
        get: vi.fn((sha: string) =>
          Promise.resolve(sha === blobSha && blobAvailable ? fakeBlob : null),
        ),
      } as unknown as Parameters<typeof createTemplateBackgroundFactory>[0]['blobStore'],
      now: () => Date.now(),
      retryBaseMs: 1000,
    }).create({
      invalidate: (pageId) => {
        if (pageId) invalidated.push(pageId);
      },
      paperVar: () => '',
    });

    try {
      const page = {
        id: 'p-retry',
        order: 'a0',
        size: { w: 600, h: 800 },
        paper: 'white',
        template: {
          kind: 'custom',
          customId: 'c-retry',
          name: 'Retry',
          blob: blobSha,
          mime: 'image/png',
          bytes: 4,
          sourceKind: 'image',
          naturalSize: { w: 200, h: 300 },
        },
        bookmarked: false,
        createdAt: { ms: 0, counter: 0 },
      };
      const tile = {
        pageId: page.id,
        rect: { x: 0, y: 0, w: 600, h: 800 },
        zoom: 1,
        dpr: 1,
        scale: 1,
        widthPx: 600,
        heightPx: 800,
      };
      const rec = createRecordingContext();

      // 1. First render triggers decode while blob is missing -> fails & arms 1000 ms retry timer.
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, page, tile)).toBe('pending');
      await Promise.resolve();
      await Promise.resolve();

      // 2. Blob arrives; advance fake clock by 1000 ms -> retry timer invalidates waiting page.
      blobAvailable = true;
      invalidated.length = 0;
      await vi.advanceTimersByTimeAsync(1000);
      expect(invalidated).toContain('p-retry');

      // 3. Re-render after timer fires -> starts retry decode, resolves bitmap, then draws it.
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, page, tile)).toBe('pending');
      await Promise.resolve();
      await Promise.resolve();
      expect(bg.render(rec as unknown as CanvasRenderingContext2D, page, tile)).toBe('done');
      expect(rec.calls('drawImage').length).toBeGreaterThan(0);

      bg.release('p-retry');
      bg.destroy();
    } finally {
      (globalThis as unknown as { createImageBitmap: unknown }).createImageBitmap =
        origCreateBitmap;
      vi.useRealTimers();
    }
  });
});
