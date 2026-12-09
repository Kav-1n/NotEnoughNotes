/**
 * The `'pdf'` page background (B7 item 4): the paper's surface first, the PDF page's raster over the page's base area
 * (never inverted, tinted or composited), then B4's `+50 %` margin divider; tone, release and destroy go to the
 * shared raster service with one owner per background instance.
 */
import { describe, expect, it, vi, type Mock } from 'vitest';
import type { BackgroundEnv, Ctx2D, PageRecord, TileView } from '@/engine';
import { paperTokensFor } from '@/features/templates';
import { createPdfBackgroundFactory, pdfTargetOf } from './background';
import type { RasterOwner, RasterService, RasterTarget, RasterTile } from './raster';

function pageOf(over: Partial<Record<string, unknown>> = {}): PageRecord {
  return {
    id: 'p1',
    order: 'a0',
    size: { w: 612, h: 792 },
    template: null,
    paper: 'white',
    ...over,
  } as unknown as PageRecord;
}

const PDF = { blob: 'sha-1', pageIndex: 3, rotation: 90 };

function tileOf(rect = { x: 0, y: 0, w: 612, h: 792 }, scale = 2): TileView {
  return {
    pageId: 'p1',
    rect,
    zoom: 1,
    dpr: scale,
    scale,
    widthPx: rect.w * scale,
    heightPx: rect.h * scale,
  };
}

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
}

/** Records method calls and property writes, so a test can assert that nothing inverts or composites the PDF. */
function recordingCtx() {
  const calls: Call[] = [];
  const writes: [string, unknown][] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, key) {
      if (typeof key !== 'string') return undefined;
      if (key in t) return t[key];
      return (...args: unknown[]) => {
        calls.push({ name: key, args });
      };
    },
    set(t, key, value): boolean {
      writes.push([String(key), value]);
      t[String(key)] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as Ctx2D, calls, writes };
}

interface FakeRaster {
  readonly service: RasterService;
  readonly draw: Mock<
    (ctx: Ctx2D, target: RasterTarget, tile: RasterTile, owner: RasterOwner) => 'done' | 'pending'
  >;
  readonly tone: Mock<(target: Pick<RasterTarget, 'hash' | 'pageIndex'>) => 'light' | 'dark'>;
  readonly release: Mock<(owner: RasterOwner, pageId: string) => void>;
  readonly detach: Mock<(owner: RasterOwner) => void>;
}

function fakeRaster(status: 'done' | 'pending' = 'pending'): FakeRaster {
  const draw = vi.fn<
    (ctx: Ctx2D, target: RasterTarget, tile: RasterTile, owner: RasterOwner) => 'done' | 'pending'
  >(() => status);
  const tone = vi.fn<(target: Pick<RasterTarget, 'hash' | 'pageIndex'>) => 'light' | 'dark'>(
    () => 'light',
  );
  const release = vi.fn<(owner: RasterOwner, pageId: string) => void>();
  const detach = vi.fn<(owner: RasterOwner) => void>();
  const service = {
    draw,
    tone,
    release,
    detach,
    setWindow: vi.fn(),
    stats: vi.fn(),
    destroy: vi.fn(),
  } as unknown as RasterService;
  return { service, draw, tone, release, detach };
}

function envOf(): { env: BackgroundEnv; invalidate: Mock<(pageId?: string) => void> } {
  const invalidate = vi.fn<(pageId?: string) => void>();
  return { env: { invalidate, paperVar: () => '' }, invalidate };
}

describe('pdfTargetOf', () => {
  it('is null for a page without a PDF page', () => {
    expect(pdfTargetOf(pageOf())).toBeNull();
  });

  it('targets the whole page when no margin is extended', () => {
    expect(pdfTargetOf(pageOf({ pdf: PDF }))).toEqual({
      pageId: 'p1',
      hash: 'sha-1',
      pageIndex: 3,
      rotation: 90,
      widthPt: 612,
      heightPt: 792,
    });
  });

  it('targets only the base area left of a +50 % margin', () => {
    const page = pageOf({
      pdf: PDF,
      size: { w: 918, h: 792 },
      template: { marginRight50: true, baseWidthPt: 612 },
    });
    expect(pdfTargetOf(page)).toMatchObject({ widthPt: 612, heightPt: 792 });
  });
});

describe('createPdfBackgroundFactory', () => {
  it('fills the paper, then draws the raster over the base area, and returns the raster status', () => {
    const raster = fakeRaster('pending');
    const background = createPdfBackgroundFactory(raster.service).create(envOf().env);
    const { ctx, calls, writes } = recordingCtx();
    const page = pageOf({ pdf: PDF, paper: 'ivory' });
    const tile = tileOf({ x: 0, y: 256, w: 256, h: 256 });

    expect(background.render(ctx, page, tile)).toBe('pending');
    expect(calls.map((c) => c.name)).toEqual(['save', 'fillRect', 'restore']);
    expect(calls[1]?.args).toEqual([0, 256, 256, 256]);
    expect(writes).toEqual([['fillStyle', paperTokensFor('ivory').surface]]);
    expect(raster.draw).toHaveBeenCalledTimes(1);
    const [drawCtx, target, drawTile] = raster.draw.mock.calls[0] ?? [];
    expect(drawCtx).toBe(ctx);
    expect(target).toEqual(pdfTargetOf(page));
    expect(drawTile).toBe(tile);
  });

  it('never sets a filter or composite operation, on light or dark paper', () => {
    const raster = fakeRaster('done');
    const background = createPdfBackgroundFactory(raster.service).create(envOf().env);
    for (const paper of ['white', 'dark', 'oled']) {
      const { ctx, writes } = recordingCtx();
      expect(background.render(ctx, pageOf({ pdf: PDF, paper }), tileOf())).toBe('done');
      const keys = writes.map(([key]) => key);
      expect(keys).not.toContain('filter');
      expect(keys).not.toContain('globalCompositeOperation');
      expect(keys).not.toContain('globalAlpha');
    }
  });

  it('draws only the paper for a page that lost its PDF page', () => {
    const raster = fakeRaster();
    const background = createPdfBackgroundFactory(raster.service).create(envOf().env);
    const { ctx, calls } = recordingCtx();
    expect(background.render(ctx, pageOf({ paper: 'dark' }), tileOf())).toBe('done');
    expect(raster.draw).not.toHaveBeenCalled();
    expect(calls.map((c) => c.name)).toEqual(['save', 'fillRect', 'restore']);
  });

  it('draws the +50 % margin divider after the raster', () => {
    const raster = fakeRaster('done');
    const background = createPdfBackgroundFactory(raster.service).create(envOf().env);
    const { ctx, calls } = recordingCtx();
    const page = pageOf({
      pdf: PDF,
      size: { w: 918, h: 792 },
      template: { marginRight50: true, baseWidthPt: 612 },
    });
    background.render(ctx, page, tileOf({ x: 512, y: 0, w: 256, h: 256 }));
    const names = calls.map((c) => c.name);
    expect(names).toContain('setLineDash');
    expect(calls.find((c) => c.name === 'moveTo')?.args).toEqual([612, 0]);
    expect(calls.find((c) => c.name === 'lineTo')?.args).toEqual([612, 256]);
  });

  it('reports the raster’s tone for a PDF page and the paper’s tone otherwise', () => {
    const raster = fakeRaster();
    raster.tone.mockReturnValue('dark');
    const background = createPdfBackgroundFactory(raster.service).create(envOf().env);
    expect(background.tone(pageOf({ pdf: PDF, paper: 'white' }))).toBe('dark');
    expect(raster.tone).toHaveBeenCalledWith({ hash: 'sha-1', pageIndex: 3 });
    expect(background.tone(pageOf({ paper: 'oled' }))).toBe('dark');
    expect(background.tone(pageOf({ paper: 'ivory' }))).toBe('light');
    expect(raster.tone).toHaveBeenCalledTimes(1);
  });

  it('gives each background one owner that invalidates through its env, releases pages and detaches', () => {
    const raster = fakeRaster();
    const factory = createPdfBackgroundFactory(raster.service);
    const a = envOf();
    const b = envOf();
    const first = factory.create(a.env);
    const second = factory.create(b.env);
    first.render(recordingCtx().ctx, pageOf({ pdf: PDF }), tileOf());
    second.render(recordingCtx().ctx, pageOf({ pdf: PDF }), tileOf());
    const ownerA = raster.draw.mock.calls[0]?.[3];
    const ownerB = raster.draw.mock.calls[1]?.[3];
    expect(ownerA).toBeDefined();
    expect(ownerA).not.toBe(ownerB);
    expect(ownerA?.attached).toBe(true);

    ownerA?.invalidate('p9');
    expect(a.invalidate).toHaveBeenCalledWith('p9');
    expect(b.invalidate).not.toHaveBeenCalled();

    first.release('p1');
    expect(raster.release).toHaveBeenCalledWith(ownerA, 'p1');
    first.destroy();
    expect(raster.detach).toHaveBeenCalledWith(ownerA);
    expect(raster.detach).toHaveBeenCalledTimes(1);
  });
});
