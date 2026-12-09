/**
 * Ink in the export (B7 item 9, ADR-0005 §3, INK-3): highlighters (tool 4) drawn opaque inside one isolated
 * transparency group per page that is painted with the tone's blend and opacity (`highlighterComposite`), then every
 * other stroke in z order as its own nonzero fill (opposite windings of two strokes must never cancel). Pencil exports
 * as a solid soft stroke, its outline's body contours without the grain holes (owner decision R9, 2026-12-09);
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
  type PaperMode,
  type StrokeData,
} from '@/ink';
import type { ExportColor, ExportPagePlan, ExportStyle } from '../protocol';
import { ContentWriter } from './content';
import { writeOutlinePath } from './paths';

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

/** The stroke's outline as path operators; `bodyOnly` leaves out the pencil's grain holes (other tools have none). */
function strokePath(stroke: StrokeData, bodyOnly = true): string[] {
  const parts: string[] = [];
  try {
    writeOutlinePath(outlineStroke(stroke), parts, { bodyOnly });
  } catch {
    return [];
  }
  return parts;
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
    const parts = strokePath(stroke);
    if (parts.length === 0) continue;
    w.fill(exportInk(stroke, page.tone, page.darkPaperHex, style).rgb);
    for (const p of parts) w.op(p);
    w.op('f');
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

/** Writes every non-highlighter stroke into `w` in z order, each as its own fill. */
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
    const parts = strokePath(stroke, bodyOnly);
    if (parts.length === 0) continue;
    const ink = exportInk(stroke, page.tone, page.darkPaperHex, style);
    w.gs(names.alpha(ink.alpha));
    w.fill(ink.rgb);
    for (const p of parts) w.op(p);
    w.op('f');
  }
}
