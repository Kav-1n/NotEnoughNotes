/**
 * Ink in the export (B7 item 9, ADR-0005 §3, INK-3): highlighters (tool 4) drawn opaque inside one isolated
 * transparency group per page that is painted with the tone's blend and opacity (`highlighterComposite`), then every
 * other stroke in z order as its own paint (opposite windings of two strokes must never cancel). The constant-width
 * pens, the fineliner and the highlighter, are stroked centrelines (`S`) where the centreline matches the engine's
 * outline (B7f, `strokeCentreline`); every other stroke is its outline as a nonzero fill (`f`). Pencil exports as a
 * solid soft stroke, its outline's body contours without the grain holes (owner decision R9, 2026-12-09);
 * `pencilGrain` writes the full outline with the holes (kept for later, no UI). Tape keeps its stored alpha; both
 * resolve as role `'pen'`. Strokes that do not decode or fail `canRender` are skipped and counted (`D3`). Worker code.
 */
import {
  TOOL,
  canRender,
  decodeStroke,
  highlighterComposite,
  outlineStroke,
  resolveInkColor,
  splitInkHex,
  type Outline,
  type PaperMode,
  type StrokeData,
} from '@/ink';
import type { ExportColor, ExportPagePlan, ExportStyle } from '../protocol';
import { strokeCentreline, type Centreline } from './centreline';
import { ContentWriter } from './content';
import { writeOutlinePath } from './paths';
// region C6
// The export worker bundle is not the editor chunk, so it imports the dash geometry statically (C6 split).
import { styledOutline } from '@/ink/dash';
import { fillComposite, fillPolygon, lineStyleOf } from '@/ink';
import { num } from './content';
// endregion C6

/** Ink of a stroke as exported: adapted to the page tone as shown, the light-paper ink in print style. */
export function exportInk(
  stroke: Pick<StrokeData, 'tool' | 'style'>,
  tone: PaperMode,
  darkPaperHex: string,
  style: ExportStyle,
): ExportColor {
  const role = stroke.tool === TOOL.highlighter ? 'highlighter' : 'pen';
  const paper: PaperMode = style === 'print' ? 'light' : tone;
  let hex: string;
  try {
    hex = resolveInkColor(stroke.style.color, paper, role, darkPaperHex);
  } catch {
    // As the engine does: a colour the codec accepted but the resolver rejects renders as stored.
    hex = stroke.style.color;
  }
  try {
    const { rgb, alpha } = splitInkHex(hex);
    const a = alpha === '' ? 1 : parseInt(alpha, 16) / 255;
    // Highlighters fill opaque inside their group; the group carries the shared opacity.
    return { rgb, alpha: role === 'highlighter' ? 1 : a };
  } catch {
    return { rgb: '#000000', alpha: 1 };
  }
}

interface DecodedStroke {
  readonly stroke: StrokeData;
  readonly index: number;
}

/** Decodes the page's strokes and sorts them like the engine (`compareZ`: created time, counter, then id order). */
export function decodePageStrokes(page: Pick<ExportPagePlan, 'strokes'>): {
  readonly strokes: readonly StrokeData[];
  readonly skipped: number;
} {
  const { bytes, offsets } = page.strokes;
  const out: DecodedStroke[] = [];
  let skipped = 0;
  for (let i = 0; i + 1 < offsets.length; i++) {
    const start = offsets[i] ?? 0;
    const end = offsets[i + 1] ?? start;
    let result: ReturnType<typeof decodeStroke>;
    try {
      result = decodeStroke(bytes.subarray(start, end));
    } catch {
      skipped++;
      continue;
    }
    if (!result.ok || !canRender(result.stroke)) {
      skipped++;
      continue;
    }
    out.push({ stroke: result.stroke, index: i });
  }
  out.sort(
    (a, b) =>
      a.stroke.createdAt.ms - b.stroke.createdAt.ms ||
      a.stroke.createdAt.counter - b.stroke.createdAt.counter ||
      a.index - b.index,
  );
  return { strokes: out.map((d) => d.stroke), skipped };
}

/** How ink is exported. `pencilGrain`: the pencil keeps its grain holes (default off: a solid soft stroke, R9). */
export interface InkExportOptions {
  readonly pencilGrain?: boolean;
}

/** How a stroke is painted: its centreline stroked, or its outline filled. */
export type StrokePaint =
  | { readonly kind: 'line'; readonly line: Centreline }
  | { readonly kind: 'outline'; readonly parts: readonly string[] };

/**
 * The stroke's paint, or null when it draws nothing. The outline is built once: the centreline's check measures
 * against it, and it is the fallback; `bodyOnly` leaves out the pencil's grain holes (other tools have none).
 */
export function strokePaint(stroke: StrokeData, bodyOnly: boolean): StrokePaint | null {
  // region C6
  // A dashed or dotted stroke exports its dash sub-paths: one filled contour per dash or dot (C6 item 8), and one per
  // head of a dashed or dotted arrow, which the export worker's arrow kit draws whole (C6b T14m).
  if (lineStyleOf(stroke) !== 'solid') {
    const dashParts: string[] = [];
    try {
      writeOutlinePath(styledOutline(stroke), dashParts, { bodyOnly });
    } catch {
      return null;
    }
    return dashParts.length === 0 ? null : { kind: 'outline', parts: dashParts };
  }
  // endregion C6
  let outline: Outline;
  try {
    outline = outlineStroke(stroke);
  } catch {
    return null;
  }
  let line: Centreline | null = null;
  try {
    line = strokeCentreline(stroke, outline);
  } catch {
    // The outline below is the fallback for anything the centreline cannot take.
  }
  if (line !== null) return { kind: 'line', line };
  const parts: string[] = [];
  try {
    writeOutlinePath(outline, parts, { bodyOnly });
  } catch {
    return null;
  }
  return parts.length === 0 ? null : { kind: 'outline', parts };
}

/** Writes the paint in `rgb`: `S` with the line's width, cap and a round join, or `f`. */
function writePaint(w: ContentWriter, paint: StrokePaint, rgb: string): void {
  if (paint.kind === 'line') {
    w.stroke(rgb);
    w.lineWidth(paint.line.lineWidth);
    w.lineCap(paint.line.cap);
    w.lineJoin(1);
    for (const p of paint.line.parts) w.op(p);
    w.op('S');
    return;
  }
  w.fill(rgb);
  for (const p of paint.parts) w.op(p);
  w.op('f');
}

export interface InkNames {
  /** ExtGState name for opacity `alpha`. */
  alpha(alpha: number): string;
}

/**
 * The highlighter group's content (y-down note space, no resources), or null when the page has none. Paint it with
 * `highlighterBlend(tone)`.
 */
export function highlighterGroupContent(
  strokes: readonly StrokeData[],
  page: Pick<ExportPagePlan, 'tone' | 'darkPaperHex'>,
  style: ExportStyle,
): Uint8Array<ArrayBuffer> | null {
  const w = new ContentWriter();
  for (const stroke of strokes) {
    if (stroke.tool !== TOOL.highlighter) continue;
    const paint = strokePaint(stroke, true);
    if (paint === null) continue;
    writePaint(w, paint, exportInk(stroke, page.tone, page.darkPaperHex, style).rgb);
  }
  return w.length === 0 ? null : w.bytes();
}

/** The blend and opacity of the highlighter group (`/Multiply` α 0.48 on light pages, `/Screen` α 0.42 on dark). */
export function highlighterBlend(
  tone: PaperMode,
  style: ExportStyle,
): { readonly mode: 'Multiply' | 'Screen'; readonly alpha: number } {
  const spec = highlighterComposite(style === 'print' ? 'light' : tone);
  return { mode: spec.blend === 'screen' ? 'Screen' : 'Multiply', alpha: spec.alpha };
}
// region C6
/** The resource names the fill group needs: an ExtGState with a blend mode and an opacity. */
export interface FillNames {
  blend(mode: 'Multiply' | 'Screen', alpha: number): string;
}

/**
 * The page's shape fills (C6 item 3), written between the images and the highlighter group inside one `q … Q`: each
 * `fillPolygon` in z order as its own `f`, in the stroke's ink, through an ExtGState with the highlighter's blend
 * (`/Multiply` on light pages, `/Screen` on dark) at `SHAPE_FILL_ALPHA` times the ink's alpha, so overlapping fills
 * stack as they do on screen.
 */
export function writeFills(
  w: ContentWriter,
  strokes: readonly StrokeData[],
  page: Pick<ExportPagePlan, 'tone' | 'darkPaperHex'>,
  style: ExportStyle,
  names: FillNames,
): void {
  const spec = fillComposite(style === 'print' ? 'light' : page.tone);
  const mode = spec.blend === 'screen' ? 'Screen' : 'Multiply';
  let open = false;
  for (const stroke of strokes) {
    const poly = fillPolygon(stroke);
    if (poly === null) continue;
    const ink = exportInk(stroke, page.tone, page.darkPaperHex, style);
    if (!open) {
      w.save();
      open = true;
    }
    w.gs(names.blend(mode, spec.alpha * ink.alpha));
    w.fill(ink.rgb);
    poly.forEach((pt, i) => {
      w.op(`${num(pt.x, 2)} ${num(pt.y, 2)} ${i === 0 ? 'm' : 'l'}`);
    });
    w.op('h');
    w.op('f');
  }
  if (open) w.restore();
}
// endregion C6

/** Writes every non-highlighter stroke into `w` in z order, each as its own paint. */
export function writePens(
  w: ContentWriter,
  strokes: readonly StrokeData[],
  page: Pick<ExportPagePlan, 'tone' | 'darkPaperHex'>,
  style: ExportStyle,
  names: InkNames,
  options: InkExportOptions = {},
): void {
  const bodyOnly = options.pencilGrain !== true;
  for (const stroke of strokes) {
    if (stroke.tool === TOOL.highlighter) continue;
    const paint = strokePaint(stroke, bodyOnly);
    if (paint === null) continue;
    const ink = exportInk(stroke, page.tone, page.darkPaperHex, style);
    w.gs(names.alpha(ink.alpha));
    writePaint(w, paint, ink.rgb);
  }
}
