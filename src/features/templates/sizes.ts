import type { Rect } from '@/lib/pure/geometry';
import { paperTokensFor } from './paper';

export interface PageSizePt {
  readonly w: number;
  readonly h: number;
}

export type FixedPageSizePresetId = 'a4' | 'letter' | 'a5' | 'square' | 'widescreen';
export type PageSizePresetId = FixedPageSizePresetId | 'custom';
export type Orientation = 'portrait' | 'landscape';
export type PageUnit = 'mm' | 'in' | 'pt';

export const PT_PER_INCH = 72;
export const PT_PER_MM = 72 / 25.4;
export const MIN_CUSTOM_SIZE_PT = 72;
export const MAX_CUSTOM_SIZE_PT = 2880;
export const MARGIN_TOLERANCE_PT = 0.5;

/**
 * Built-in page size presets in PDF points (1 in = 72 pt, 1 mm = 72 / 25.4 pt).
 * Portrait by default except `widescreen` (16:9), whose default orientation is landscape (768 x 432 pt).
 */
export const PAGE_SIZE_PRESETS: Readonly<Record<FixedPageSizePresetId, PageSizePt>> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
  a5: { w: 419.53, h: 595.28 },
  square: { w: 600, h: 600 },
  widescreen: { w: 768, h: 432 },
};

export const PAGE_SIZE_PRESET_IDS: readonly PageSizePresetId[] = [
  'a4',
  'letter',
  'a5',
  'square',
  'widescreen',
  'custom',
] as const;

export function resolvePageSize(
  preset: FixedPageSizePresetId,
  orientation?: Orientation,
): PageSizePt {
  const base = PAGE_SIZE_PRESETS[preset];
  const target: Orientation = orientation ?? (preset === 'widescreen' ? 'landscape' : 'portrait');
  if (base.w === base.h) {
    return { w: base.w, h: base.h };
  }
  const minDim = Math.min(base.w, base.h);
  const maxDim = Math.max(base.w, base.h);
  return target === 'portrait' ? { w: minDim, h: maxDim } : { w: maxDim, h: minDim };
}

export function unitToPt(value: number, unit: PageUnit): number {
  if (unit === 'in') return value * PT_PER_INCH;
  if (unit === 'mm') return value * PT_PER_MM;
  return value;
}

export function ptToUnit(pt: number, unit: PageUnit): number {
  if (unit === 'in') return pt / PT_PER_INCH;
  if (unit === 'mm') return pt / PT_PER_MM;
  return pt;
}

export interface CustomPageSizeInput {
  readonly width: number;
  readonly height: number;
  readonly unit: PageUnit;
}

export type CustomPageSizeValidation =
  | { readonly ok: true; readonly size: PageSizePt }
  | { readonly ok: false; readonly errorKey: 'pageSize.invalidDimension' };

export function validateCustomPageSize(input: CustomPageSizeInput): CustomPageSizeValidation {
  const wPt = unitToPt(input.width, input.unit);
  const hPt = unitToPt(input.height, input.unit);
  if (
    !Number.isFinite(wPt) ||
    !Number.isFinite(hPt) ||
    wPt < MIN_CUSTOM_SIZE_PT ||
    wPt > MAX_CUSTOM_SIZE_PT ||
    hPt < MIN_CUSTOM_SIZE_PT ||
    hPt > MAX_CUSTOM_SIZE_PT
  ) {
    return { ok: false, errorKey: 'pageSize.invalidDimension' };
  }
  return {
    ok: true,
    size: {
      w: Math.round(wPt * 100) / 100,
      h: Math.round(hPt * 100) / 100,
    },
  };
}

export function detectPageSizePreset(size: PageSizePt): {
  readonly preset: PageSizePresetId;
  readonly orientation: Orientation;
} {
  const orientation: Orientation = size.w > size.h ? 'landscape' : 'portrait';
  const fixedIds: readonly FixedPageSizePresetId[] = ['a4', 'letter', 'a5', 'square', 'widescreen'];
  for (const id of fixedIds) {
    const candidate = resolvePageSize(id, orientation);
    if (Math.abs(candidate.w - size.w) <= 0.5 && Math.abs(candidate.h - size.h) <= 0.5) {
      return { preset: id, orientation };
    }
  }
  return { preset: 'custom', orientation };
}

export interface PageMarginGeometry {
  readonly active: boolean;
  readonly baseWidthPt: number;
  readonly totalWidthPt: number;
  readonly heightPt: number;
  readonly marginWidthPt: number;
  readonly dividerXPt: number;
}

export interface PageMarginInput {
  readonly size: PageSizePt;
  readonly template: unknown;
}

/**
 * Computes `+50%` right-margin geometry (PAGE-5, N6).
 * Trusts `marginRight50` only when `baseWidthPt` is finite, positive, and `size.w` is within
 * `0.5 pt` of `baseWidthPt * 1.5` (concurrent LWW writes to `size` and `template` can split them).
 */
export function getPageMarginGeometry(page: PageMarginInput): PageMarginGeometry {
  const raw = page.template;
  if (typeof raw === 'object' && raw !== null) {
    const rec = raw as Record<string, unknown>;
    const marginRight50 = rec.marginRight50 === true;
    const baseWidthPt =
      typeof rec.baseWidthPt === 'number' && Number.isFinite(rec.baseWidthPt) && rec.baseWidthPt > 0
        ? rec.baseWidthPt
        : null;
    if (
      marginRight50 &&
      baseWidthPt !== null &&
      Math.abs(page.size.w - baseWidthPt * 1.5) <= MARGIN_TOLERANCE_PT
    ) {
      return {
        active: true,
        baseWidthPt,
        totalWidthPt: page.size.w,
        heightPt: page.size.h,
        marginWidthPt: page.size.w - baseWidthPt,
        dividerXPt: baseWidthPt,
      };
    }
  }
  return {
    active: false,
    baseWidthPt: page.size.w,
    totalWidthPt: page.size.w,
    heightPt: page.size.h,
    marginWidthPt: 0,
    dividerXPt: page.size.w,
  };
}

/**
 * Returns the effective rendered page size: if passed a page entry, returns its current size;
 * if passed a base size and `marginRight50`, expands width by 1.5x when active.
 */
export function effectivePageSize(
  pageOrSize: PageSizePt | PageMarginInput,
  marginRight50?: boolean,
): PageSizePt {
  if ('size' in pageOrSize) {
    return { w: pageOrSize.size.w, h: pageOrSize.size.h };
  }
  return marginRight50 === true
    ? { w: Math.round(pageOrSize.w * 1.5 * 100) / 100, h: pageOrSize.h }
    : { w: pageOrSize.w, h: pageOrSize.h };
}

export interface MarginRenderContext {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
}

export interface MarginTileLike {
  readonly rect: Rect;
  readonly scale: number;
}

/**
 * Draws the `1.5 px` vertical dashed divider at `x = baseWidthPt` when `+50%` right margin is active.
 * Exported for B7 PDF export (`PDF-2`) and shared by the background renderer and thumbnail worker.
 */
export function renderMarginExtension(
  ctx: MarginRenderContext,
  page: PageMarginInput & { readonly paper: string },
  tile?: MarginTileLike,
): void {
  const geom = getPageMarginGeometry(page);
  if (!geom.active) return;

  const scale = tile && Number.isFinite(tile.scale) && tile.scale > 0 ? tile.scale : 1;
  const lineWidthPt = 1.5 / scale;
  const dividerX = geom.dividerXPt;

  if (tile) {
    const pad = lineWidthPt * 2;
    if (dividerX < tile.rect.x - pad || dividerX > tile.rect.x + tile.rect.w + pad) {
      return;
    }
  }

  const yStart = tile ? Math.max(0, tile.rect.y) : 0;
  const yEnd = tile ? Math.min(geom.heightPt, tile.rect.y + tile.rect.h) : geom.heightPt;
  if (yEnd <= yStart) return;

  const tokens = paperTokensFor(page.paper);
  ctx.save();
  ctx.strokeStyle = tokens.borderControl;
  ctx.lineWidth = lineWidthPt;
  ctx.setLineDash([6 / scale, 4 / scale]);
  ctx.beginPath();
  ctx.moveTo(dividerX, yStart);
  ctx.lineTo(dividerX, yEnd);
  ctx.stroke();
  ctx.restore();
}
