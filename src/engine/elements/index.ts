/**
 * Pure element extraction and stamping helpers (B3e, INK-10).
 *
 * Lives under `src/engine/elements/`: pure geometry and codec v1 transforms with no React or DOM
 * dependencies, so unit and property tests run in Node.
 */
import {
  bakeTransform,
  canRender,
  decodeStroke,
  encodeStroke,
  isColorHex,
  strokeBounds,
  TOOL,
  union,
  type Matrix,
  type Point,
  type Rect,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import type { IdFactory } from '@/lib/ids';
import {
  ElementLimitError,
  MAX_ELEMENT_BYTES,
  MAX_ELEMENT_STROKES,
  type ElementBounds,
  type ElementRecord,
  type Hlc,
  type PageAccessor,
} from '@/model';

/** Consecutive stamps at the same spot step diagonally by +16 pt (B3e §5). */
export const STAMP_CASCADE_OFFSET_PT = 16;

export interface ExtractedElement {
  readonly bounds: ElementBounds;
  readonly strokes: readonly Uint8Array[];
  readonly skippedNonInk: boolean;
}

export interface StampedStrokes {
  readonly strokeIds: readonly string[];
  readonly encodedStrokes: readonly Uint8Array[];
  readonly bounds: Rect;
}

export interface StampContext {
  readonly ids: Pick<IdFactory, 'newId'>;
  readonly hlc: Pick<Hlc, 'now'>;
}

/** Pure 2D translation matrix `[1, 0, 0, 1, dx, dy]`. */
export function translateMatrix(dx: number, dy: number): Matrix {
  return [1, 0, 0, 1, dx, dy] as const;
}

/** Union of a list of rectangles, or `null` when empty. */
export function unionBounds(rects: readonly Rect[]): Rect | null {
  let acc: Rect | null = null;
  for (const r of rects) {
    acc = acc === null ? r : union(acc, r);
  }
  return acc;
}

/** True for ink and shape tools storable in an Element (tools 1..5; excludes Study Tape). */
export function isElementStrokeTool(tool: ToolCode): boolean {
  return canRender({ tool }) && tool !== TOOL.tape;
}

/**
 * True when at least one selected stroke on `page` is a decodable non-tape ink or shape stroke
 * (tools 1..5). Used to keep "Add to Elements" hidden/disabled for tape-only lassos (Issue 3).
 */
export function selectionHasSavableInk(
  page: Pick<PageAccessor, 'stroke'>,
  strokeIds: readonly string[],
): boolean {
  for (const id of strokeIds) {
    const raw = page.stroke(id);
    if (raw === null) continue;
    const decoded = decodeStroke(raw);
    if (decoded.ok && isElementStrokeTool(decoded.stroke.tool)) {
      return true;
    }
  }
  return false;
}

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo;
  return Math.min(hi, Math.max(lo, v));
}

function stripAudio(stroke: StrokeData): StrokeData {
  if (stroke.audio === undefined) {
    return stroke;
  }
  const { audio: _audio, ...rest } = stroke;
  return rest;
}

/**
 * Normalises a `#RRGGBB` or `#RRGGBBAA` colour override against a stroke's existing colour so the
 * encoded stroke always receives a valid `#RRGGBBAA` hex string. Returns `null` if invalid.
 */
export function normalizeColorOverride(
  override: string | null | undefined,
  baseColor: string,
): string | null {
  if (typeof override !== 'string') {
    return null;
  }
  const trimmed = override.trim();
  if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
    return isColorHex(trimmed) ? trimmed : null;
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    const alpha = /^#[0-9a-fA-F]{8}$/.test(baseColor) ? baseColor.slice(7, 9) : 'ff';
    const candidate = `${trimmed}${alpha}`;
    return isColorHex(candidate) ? candidate : null;
  }
  return null;
}

/**
 * Extracts selected renderable ink and shape strokes from `page`, translates them to origin `(0, 0)`,
 * strips audio links, encodes with codec v1, and enforces per-element stroke/byte caps.
 *
 * Returns `null` if no renderable non-tape ink/shape strokes were found.
 */
export function extractElementFromSelection(
  page: Pick<PageAccessor, 'stroke'>,
  strokeIds: readonly string[],
  itemIds: readonly string[],
): ExtractedElement | null {
  const kept: StrokeData[] = [];
  let skippedNonInk = itemIds.length > 0;

  for (const id of strokeIds) {
    const raw = page.stroke(id);
    if (raw === null) {
      continue;
    }
    const decoded = decodeStroke(raw);
    if (!decoded.ok || !isElementStrokeTool(decoded.stroke.tool)) {
      skippedNonInk = true;
      continue;
    }
    kept.push(decoded.stroke);
  }

  if (kept.length === 0) {
    return null;
  }

  if (kept.length > MAX_ELEMENT_STROKES) {
    throw new ElementLimitError(
      'tooLarge',
      `Selection has ${String(kept.length)} strokes, exceeding max ${String(MAX_ELEMENT_STROKES)}.`,
    );
  }

  const box = unionBounds(kept.map((s) => strokeBounds(s)));
  if (box === null) {
    return null;
  }

  const bounds: ElementBounds = {
    w: Math.max(1, box.w),
    h: Math.max(1, box.h),
  };

  const toOrigin = translateMatrix(-box.x, -box.y);
  const encoded: Uint8Array[] = [];
  let totalBytes = 0;

  for (const stroke of kept) {
    const translated = stripAudio(bakeTransform(stroke, toOrigin, { scaleWidth: false }));
    const bytes = encodeStroke(translated);
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_ELEMENT_BYTES) {
      throw new ElementLimitError(
        'tooLarge',
        `Encoded selection exceeds max ${String(MAX_ELEMENT_BYTES)} bytes.`,
      );
    }
    encoded.push(bytes);
  }

  return {
    bounds,
    strokes: encoded,
    skippedNonInk,
  };
}

/**
 * Prepares fresh page strokes for stamping `element` centred at `targetCenterPt`, clamped to
 * `pageSize`, with fresh stroke IDs and monotonic HLC timestamps.
 *
 * Unknown/corrupt stroke records are skipped without throwing (D3).
 * When `colorOverride` is set, non-highlighter pen/shape strokes (tools 1..3 and 5) are recoloured;
 * highlighter strokes keep their original colour (E3).
 */
export function buildStampedStrokes(
  element: Pick<ElementRecord, 'bounds' | 'strokes'>,
  targetCenterPt: Point,
  pageSize: { readonly w: number; readonly h: number },
  ctx: StampContext,
  colorOverride?: string | null,
): StampedStrokes {
  const bw = Math.max(1, Number.isFinite(element.bounds.w) ? element.bounds.w : 1);
  const bh = Math.max(1, Number.isFinite(element.bounds.h) ? element.bounds.h : 1);
  const pw = Math.max(1, Number.isFinite(pageSize.w) ? pageSize.w : 1);
  const ph = Math.max(1, Number.isFinite(pageSize.h) ? pageSize.h : 1);

  const rawX = targetCenterPt.x - bw / 2;
  const rawY = targetCenterPt.y - bh / 2;
  const tx = bw <= pw ? clamp(rawX, 0, pw - bw) : clamp(rawX, 0, pw);
  const ty = bh <= ph ? clamp(rawY, 0, ph - bh) : clamp(rawY, 0, ph);

  const toTarget = translateMatrix(tx, ty);
  const strokeIds: string[] = [];
  const encodedStrokes: Uint8Array[] = [];

  for (const raw of element.strokes) {
    const decoded = decodeStroke(raw);
    if (!decoded.ok || !canRender(decoded.stroke)) {
      continue;
    }
    const baked = stripAudio(bakeTransform(decoded.stroke, toTarget, { scaleWidth: false }));
    const overrideHex =
      baked.tool !== TOOL.highlighter && baked.tool !== TOOL.tape
        ? normalizeColorOverride(colorOverride, baked.style.color)
        : null;
    const stamped: StrokeData = {
      ...baked,
      createdAt: ctx.hlc.now(),
      style: overrideHex !== null ? { ...baked.style, color: overrideHex } : baked.style,
    };
    strokeIds.push(ctx.ids.newId());
    encodedStrokes.push(encodeStroke(stamped));
  }

  return {
    strokeIds,
    encodedStrokes,
    bounds: { x: tx, y: ty, w: bw, h: bh },
  };
}
