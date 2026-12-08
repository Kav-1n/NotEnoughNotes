import type { Rect } from '@/lib/pure/geometry';
import { paperTokensFor } from './paper';
import { getPageMarginGeometry, type PageSizePt } from './sizes';

export type ProceduralTemplateId =
  'blank' | 'lined' | 'grid' | 'dot' | 'cornell' | 'isometric' | 'music' | 'planner';

export const PROCEDURAL_TEMPLATE_IDS: readonly ProceduralTemplateId[] = [
  'blank',
  'lined',
  'grid',
  'dot',
  'cornell',
  'isometric',
  'music',
  'planner',
] as const;

export const TEMPLATE_LABEL_KEYS = {
  blank: 'template.blank',
  lined: 'template.lined',
  grid: 'template.grid',
  dot: 'template.dot',
  cornell: 'template.cornell',
  isometric: 'template.isometric',
  music: 'template.music',
  planner: 'template.planner',
} as const satisfies Readonly<Record<ProceduralTemplateId, string>>;

export type LineSpacingPreset = 'narrow' | 'college' | 'wide';

export const LINE_SPACING_PT: Readonly<Record<LineSpacingPreset, number>> = {
  narrow: 28,
  college: 34,
  wide: 42,
};

export type TemplateLineTint = 'default' | 'subtle' | 'strong';

export interface ProceduralTemplateSpec {
  readonly kind: ProceduralTemplateId;
  readonly spacing?: LineSpacingPreset | undefined;
  readonly showMargin?: boolean | undefined;
  readonly lineTint?: TemplateLineTint | undefined;
  readonly baseWidthPt?: number | undefined;
  readonly marginRight50?: boolean | undefined;
}

export interface CustomTemplateSpec {
  readonly kind: 'custom';
  readonly customId: string;
  readonly name: string;
  readonly blob: string;
  readonly mime: string;
  readonly bytes: number;
  readonly sourceKind: 'image' | 'pdf';
  readonly naturalSize: PageSizePt;
  readonly baseWidthPt?: number | undefined;
  readonly marginRight50?: boolean | undefined;
}

export type TemplateSpec = ProceduralTemplateSpec | CustomTemplateSpec;

export const DEFAULT_PROCEDURAL_SPEC: ProceduralTemplateSpec = {
  kind: 'lined',
  spacing: 'college',
  showMargin: true,
  lineTint: 'default',
};

const PROCEDURAL_SET: ReadonlySet<string> = new Set(PROCEDURAL_TEMPLATE_IDS);

function isProceduralKind(value: unknown): value is ProceduralTemplateId {
  return typeof value === 'string' && PROCEDURAL_SET.has(value);
}

function parseSpacing(raw: unknown): LineSpacingPreset {
  return raw === 'narrow' || raw === 'college' || raw === 'wide' ? raw : 'college';
}

function parseLineTint(raw: unknown): TemplateLineTint {
  return raw === 'default' || raw === 'subtle' || raw === 'strong' ? raw : 'default';
}

function readMarginFields(rec: Record<string, unknown>): {
  readonly baseWidthPt?: number;
  readonly marginRight50?: boolean;
} {
  const out: { baseWidthPt?: number; marginRight50?: boolean } = {};
  if (
    typeof rec.baseWidthPt === 'number' &&
    Number.isFinite(rec.baseWidthPt) &&
    rec.baseWidthPt > 0
  ) {
    out.baseWidthPt = rec.baseWidthPt;
  }
  if (typeof rec.marginRight50 === 'boolean') {
    out.marginRight50 = rec.marginRight50;
  }
  return out;
}

/**
 * Pure parser for `PageEntry.template` (never writes on read).
 * Accepts B9/B2 shorthand strings/objects (`'lined'`, `{ kind: 'lined' }`), full
 * `ProceduralTemplateSpec`, or `CustomTemplateSpec`, falling back to lined college.
 */
export function parseTemplateSpec(raw: unknown): TemplateSpec {
  if (typeof raw === 'string') {
    if (isProceduralKind(raw)) {
      return {
        kind: raw,
        spacing: 'college',
        showMargin: raw === 'lined',
        lineTint: 'default',
      };
    }
    return DEFAULT_PROCEDURAL_SPEC;
  }

  if (typeof raw !== 'object' || raw === null) {
    return DEFAULT_PROCEDURAL_SPEC;
  }

  const rec = raw as Record<string, unknown>;
  const margin = readMarginFields(rec);

  if (rec.kind === 'custom') {
    const ns = rec.naturalSize as Record<string, unknown> | null | undefined;
    if (
      typeof rec.customId === 'string' &&
      rec.customId.length > 0 &&
      typeof rec.name === 'string' &&
      typeof rec.blob === 'string' &&
      rec.blob.length > 0 &&
      typeof rec.mime === 'string' &&
      typeof rec.bytes === 'number' &&
      Number.isFinite(rec.bytes) &&
      rec.bytes >= 0 &&
      (rec.sourceKind === 'image' || rec.sourceKind === 'pdf') &&
      typeof ns === 'object' &&
      ns !== null &&
      typeof ns.w === 'number' &&
      Number.isFinite(ns.w) &&
      ns.w > 0 &&
      typeof ns.h === 'number' &&
      Number.isFinite(ns.h) &&
      ns.h > 0
    ) {
      return {
        kind: 'custom',
        customId: rec.customId,
        name: rec.name,
        blob: rec.blob,
        mime: rec.mime,
        bytes: rec.bytes,
        sourceKind: rec.sourceKind,
        naturalSize: { w: ns.w, h: ns.h },
        ...margin,
      };
    }
    return DEFAULT_PROCEDURAL_SPEC;
  }

  if (isProceduralKind(rec.kind)) {
    return {
      kind: rec.kind,
      spacing: parseSpacing(rec.spacing),
      showMargin: typeof rec.showMargin === 'boolean' ? rec.showMargin : true,
      lineTint: parseLineTint(rec.lineTint),
      ...margin,
    };
  }

  return DEFAULT_PROCEDURAL_SPEC;
}

/**
 * Every template write (`This page`, `All pages`, `New page default`) goes through `withTemplate`,
 * preserving `marginRight50` and `baseWidthPt` from `page.template` unless explicitly overridden (N6).
 */
export function withTemplate(
  page: { readonly template: unknown },
  next: TemplateSpec,
): TemplateSpec {
  const existing =
    typeof page.template === 'object' && page.template !== null
      ? readMarginFields(page.template as Record<string, unknown>)
      : {};
  const nextMarginRight50 = next.marginRight50 ?? existing.marginRight50;
  const nextBaseWidthPt = next.baseWidthPt ?? existing.baseWidthPt;

  return {
    ...next,
    ...(nextBaseWidthPt !== undefined ? { baseWidthPt: nextBaseWidthPt } : {}),
    ...(nextMarginRight50 !== undefined ? { marginRight50: nextMarginRight50 } : {}),
  };
}

/**
 * Vector drawing sink for `renderProceduralTemplate`.
 * Implemented over 2D canvas contexts in the editor/thumbs worker and over PDF operators in B7 (ADR-0005 §3).
 */
export interface TemplatePathSink {
  fillRect(x: number, y: number, w: number, h: number, color: string, alpha?: number): void;
  strokeLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    widthPt: number,
    color: string,
    alpha?: number,
  ): void;
  strokeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    widthPt: number,
    color: string,
    alpha?: number,
  ): void;
  fillCircle(cx: number, cy: number, rPt: number, color: string, alpha?: number): void;
}

export interface TemplateCanvas2D {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
}

export function createCanvasPathSink(ctx: TemplateCanvas2D, minLineWidthPt = 0): TemplatePathSink {
  const clampWidth = (widthPt: number): number =>
    minLineWidthPt > 0 ? Math.max(widthPt, minLineWidthPt) : widthPt;
  return {
    fillRect(x, y, w, h, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    },
    strokeLine(x1, y1, x2, y2, widthPt, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.strokeStyle = color;
      ctx.lineWidth = clampWidth(widthPt);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    },
    strokeRect(x, y, w, h, widthPt, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.strokeStyle = color;
      ctx.lineWidth = clampWidth(widthPt);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    },
    fillCircle(cx, cy, rPt, color, alpha = 1) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, rPt, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    },
  };
}

function tintParams(tint: TemplateLineTint | undefined): { alpha: number; widthScale: number } {
  if (tint === 'subtle') return { alpha: 0.65, widthScale: 1 };
  if (tint === 'strong') return { alpha: 1, widthScale: 1.25 };
  return { alpha: 1, widthScale: 1 };
}

/**
 * Clips a line segment to `[minX, maxX] x [minY, maxY]` using Liang-Barsky.
 * Returns `null` if outside; guarantees all returned coordinates are finite and in-bounds.
 */
function clipSegment(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): readonly [number, number, number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - minX, maxX - x0, y0 - minY, maxY - y0];

  for (let i = 0; i < 4; i++) {
    const pi = p[i] ?? 0;
    const qi = q[i] ?? 0;
    if (pi === 0) {
      if (qi < 0) return null;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

export interface ProceduralRenderPage {
  readonly size: PageSizePt;
  readonly paper: string;
  readonly template?: unknown;
}

/**
 * Renders any of the 8 procedural vector templates into `sink` in page points.
 * Vector-sharp at 400% zoom and reused directly by B7's vector PDF exporter (ADR-0005 §3).
 */
export function renderProceduralTemplate(
  sink: TemplatePathSink,
  page: ProceduralRenderPage,
  spec: ProceduralTemplateSpec,
  clipRect?: Rect,
): void {
  const totalW = page.size.w;
  const h = page.size.h;
  if (!(totalW > 0) || !(h > 0) || !Number.isFinite(totalW) || !Number.isFinite(h)) return;

  const geom = getPageMarginGeometry({
    size: page.size,
    template: page.template !== undefined ? page.template : spec,
  });
  const baseW = Math.min(totalW, Math.max(0, geom.baseWidthPt));
  const tokens = paperTokensFor(page.paper);

  // Clip region intersected with full page for surface fill
  const fillMinX = clipRect ? Math.max(0, Math.min(totalW, clipRect.x)) : 0;
  const fillMinY = clipRect ? Math.max(0, Math.min(h, clipRect.y)) : 0;
  const fillMaxX = clipRect ? Math.max(0, Math.min(totalW, clipRect.x + clipRect.w)) : totalW;
  const fillMaxY = clipRect ? Math.max(0, Math.min(h, clipRect.y + clipRect.h)) : h;

  if (fillMaxX > fillMinX && fillMaxY > fillMinY) {
    sink.fillRect(fillMinX, fillMinY, fillMaxX - fillMinX, fillMaxY - fillMinY, tokens.surface, 1);
  }

  if (spec.kind === 'blank' || baseW <= 0) return;

  const spacing = LINE_SPACING_PT[spec.spacing ?? 'college'];
  const { alpha, widthScale } = tintParams(spec.lineTint);

  // Template drawing clip region intersected with [0, baseW] x [0, h]
  const minX = clipRect ? Math.max(0, Math.min(baseW, clipRect.x)) : 0;
  const minY = clipRect ? Math.max(0, Math.min(h, clipRect.y)) : 0;
  const maxX = clipRect ? Math.max(0, Math.min(baseW, clipRect.x + clipRect.w)) : baseW;
  const maxY = clipRect ? Math.max(0, Math.min(h, clipRect.y + clipRect.h)) : h;
  if (maxX <= minX || maxY <= minY) return;

  const drawHLine = (x1: number, x2: number, y: number, wPt: number, color: string): void => {
    if (y < minY - wPt || y > maxY + wPt) return;
    const cx1 = Math.max(minX, Math.min(baseW, x1));
    const cx2 = Math.max(minX, Math.min(baseW, x2));
    if (cx2 <= cx1) return;
    sink.strokeLine(cx1, y, cx2, y, wPt * widthScale, color, alpha);
  };

  const drawVLine = (x: number, y1: number, y2: number, wPt: number, color: string): void => {
    if (x < minX - wPt || x > maxX + wPt) return;
    const cy1 = Math.max(minY, Math.min(h, y1));
    const cy2 = Math.max(minY, Math.min(h, y2));
    if (cy2 <= cy1) return;
    sink.strokeLine(x, cy1, x, cy2, wPt * widthScale, color, alpha);
  };

  switch (spec.kind) {
    case 'lined': {
      const startY = 72;
      const endY = h - 48;
      if (endY >= startY) {
        const firstIdx = Math.max(0, Math.floor((minY - startY) / spacing));
        for (let i = firstIdx; ; i++) {
          const y = startY + i * spacing;
          if (y > endY || y > maxY + 2) break;
          drawHLine(0, baseW, y, 1, tokens.ruleLine);
        }
      }
      if (spec.showMargin !== false && 54 < baseW) {
        drawVLine(54, 0, h, 1, tokens.marginLine);
      }
      break;
    }

    case 'grid': {
      const step = spacing / 2;
      const startCol = Math.max(1, Math.floor(minX / step));
      const endCol = Math.min(Math.floor(baseW / step), Math.ceil(maxX / step));
      for (let col = startCol; col <= endCol; col++) {
        const x = col * step;
        if (x <= 0 || x >= baseW) continue;
        const major = col % 5 === 0;
        drawVLine(x, 0, h, major ? 1 : 0.75, major ? tokens.gridMajor : tokens.gridMinor);
      }
      const startRow = Math.max(1, Math.floor(minY / step));
      const endRow = Math.min(Math.floor(h / step), Math.ceil(maxY / step));
      for (let row = startRow; row <= endRow; row++) {
        const y = row * step;
        if (y <= 0 || y >= h) continue;
        const major = row % 5 === 0;
        drawHLine(0, baseW, y, major ? 1 : 0.75, major ? tokens.gridMajor : tokens.gridMinor);
      }
      break;
    }

    case 'dot': {
      const step = spacing / 2;
      const radius = 0.75;
      const startCol = Math.max(1, Math.floor((minX - radius) / step));
      const endCol = Math.min(
        Math.floor((baseW - radius) / step),
        Math.ceil((maxX + radius) / step),
      );
      const startRow = Math.max(1, Math.floor((minY - radius) / step));
      const endRow = Math.min(Math.floor((h - radius) / step), Math.ceil((maxY + radius) / step));
      for (let row = startRow; row <= endRow; row++) {
        const y = row * step;
        if (y < radius || y > h - radius) continue;
        for (let col = startCol; col <= endCol; col++) {
          const x = col * step;
          if (x < radius || x > baseW - radius) continue;
          sink.fillCircle(x, y, radius, tokens.dotGrid, alpha);
        }
      }
      break;
    }

    case 'cornell': {
      const headerY = Math.min(72, h);
      const summaryY = Math.max(headerY, h - 108);
      const cueX = Math.min(162, baseW);
      if (headerY > 0 && headerY < h) {
        drawHLine(0, baseW, headerY, 1, tokens.ruleLine);
      }
      if (summaryY > headerY && summaryY < h) {
        drawHLine(0, baseW, summaryY, 1, tokens.ruleLine);
      }
      if (cueX > 0 && cueX < baseW && summaryY > headerY) {
        drawVLine(cueX, headerY, summaryY, 1, tokens.marginLine);
      }
      if (summaryY > headerY && cueX < baseW) {
        for (let y = headerY + spacing; y < summaryY; y += spacing) {
          drawHLine(cueX, baseW, y, 1, tokens.ruleLine);
        }
      }
      break;
    }

    case 'isometric': {
      // 90 deg (vertical), 30 deg (slope +tan(30°)), 150 deg (slope -tan(30°)) at `spacing` step
      const dxVert = spacing * Math.cos(Math.PI / 6); // spacing * sqrt(3)/2
      if (dxVert > 0) {
        const startCol = Math.max(0, Math.floor(minX / dxVert));
        const endCol = Math.min(Math.floor(baseW / dxVert), Math.ceil(maxX / dxVert));
        for (let col = startCol; col <= endCol; col++) {
          const x = col * dxVert;
          if (x > 0 && x < baseW) {
            drawVLine(x, 0, h, 0.75, tokens.gridMinor);
          }
        }
      }
      const slope = Math.tan(Math.PI / 6); // 1 / sqrt(3)
      const yStep = spacing; // vertical intercept step
      const spanY = baseW * slope;
      // 30 deg lines: y(x) = b + slope * x (Minor 12: integer multiple of yStep so all 3 families share lattice points)
      for (let b = -Math.ceil(spanY / yStep) * yStep; b <= h + spanY; b += yStep) {
        const seg = clipSegment(0, b, baseW, b + spanY, minX, minY, maxX, maxY);
        if (seg) {
          sink.strokeLine(
            seg[0],
            seg[1],
            seg[2],
            seg[3],
            0.75 * widthScale,
            tokens.gridMinor,
            alpha,
          );
        }
      }
      // 150 deg lines: y(x) = b - slope * x
      for (let b = 0; b <= h + spanY; b += yStep) {
        const seg = clipSegment(0, b, baseW, b - spanY, minX, minY, maxX, maxY);
        if (seg) {
          sink.strokeLine(
            seg[0],
            seg[1],
            seg[2],
            seg[3],
            0.75 * widthScale,
            tokens.gridMinor,
            alpha,
          );
        }
      }
      break;
    }

    case 'music': {
      const margin = 36;
      const lineStep = 6;
      const staffHeight = lineStep * 4; // 24 pt (5 lines)
      const staffGap = 36;
      const stride = staffHeight + staffGap;
      if (baseW > margin * 2 && h > margin * 2) {
        for (let top = margin; top + staffHeight <= h - margin; top += stride) {
          if (top + staffHeight < minY - 2) continue;
          if (top > maxY + 2) break;
          for (let line = 0; line < 5; line++) {
            drawHLine(margin, baseW - margin, top + line * lineStep, 0.75, tokens.ruleLine);
          }
        }
      }
      break;
    }

    case 'planner': {
      const margin = 36;
      const headerY = Math.min(64, h);
      const bottomY = Math.max(headerY, h - margin);
      const splitX = baseW * 0.52;
      if (headerY > 0 && headerY < h) {
        drawHLine(margin, Math.max(margin, baseW - margin), headerY, 1, tokens.gridMajor);
      }
      if (splitX > margin && splitX < baseW - margin && bottomY > headerY) {
        drawVLine(splitX, headerY, bottomY, 1, tokens.gridMajor);
      }
      // Left schedule column
      const leftEnd = Math.max(margin, splitX - 12);
      if (leftEnd > margin) {
        for (let y = headerY + spacing; y <= bottomY; y += spacing) {
          drawHLine(margin, leftEnd, y, 0.75, tokens.ruleLine);
        }
      }
      // Right top priority checklist (6 rows with 10x10 pt checkboxes)
      const rightStart = Math.min(baseW - margin, splitX + 12);
      const rightEnd = baseW - margin;
      const boxSize = 10;
      const rowStep = Math.max(24, spacing * 0.85);
      let cursorY = headerY + rowStep;
      if (rightEnd > rightStart + boxSize + 6) {
        for (let i = 0; i < 6 && cursorY <= bottomY; i++) {
          const boxY = cursorY - boxSize;
          if (
            boxY <= maxY &&
            cursorY >= minY &&
            rightStart <= maxX &&
            rightStart + boxSize >= minX
          ) {
            sink.strokeRect(
              rightStart,
              boxY,
              boxSize,
              boxSize,
              0.75 * widthScale,
              tokens.gridMajor,
              alpha,
            );
          }
          drawHLine(rightStart + boxSize + 8, rightEnd, cursorY, 0.75, tokens.ruleLine);
          cursorY += rowStep;
        }
        // Bottom notes section
        const notesDividerY = cursorY + 8;
        if (notesDividerY < bottomY) {
          drawHLine(rightStart, rightEnd, notesDividerY, 1, tokens.gridMajor);
          for (let y = notesDividerY + spacing; y <= bottomY; y += spacing) {
            drawHLine(rightStart, rightEnd, y, 0.75, tokens.ruleLine);
          }
        }
      }
      break;
    }
  }
}
