/**
 * Template lines for the export (B7 item 9, ADR-0005 §3): B4's own `renderProceduralTemplate` and
 * `renderMarginExtension` draw into recording sinks, so the exported lines are exactly the editor's, and the records
 * travel to the worker as one `Float64Array` (the worker graph never imports `@/features/templates`). Main thread.
 *
 * Print style records B4's lighter lines on white paper (`lineTint: 'subtle'`, paper `'white'`).
 */
import {
  parseTemplateSpec,
  renderMarginExtension,
  renderProceduralTemplate,
  type TemplatePathSink,
} from '@/features/templates';
import { TEMPLATE_OP, type ExportStyle, type ExportTemplateOps } from './protocol';

type MarginContext = Parameters<typeof renderMarginExtension>[0];

/** What the recorders read from a page record. */
export interface TemplatePage {
  readonly size: { readonly w: number; readonly h: number };
  readonly paper: string;
  readonly template: unknown;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** `#RGB`, `#RRGGBB` or `#RRGGBBAA` → `#RRGGBB` plus its alpha; anything else is opaque black. */
export function splitColor(color: string): { readonly hex: string; readonly alpha: number } {
  const m = HEX.exec(color.trim());
  const digits = m?.[1];
  if (digits === undefined) return { hex: '#000000', alpha: 1 };
  if (digits.length === 3) {
    const [r = '0', g = '0', b = '0'] = digits;
    return { hex: `#${r}${r}${g}${g}${b}${b}`.toUpperCase(), alpha: 1 };
  }
  const hex = `#${digits.slice(0, 6)}`.toUpperCase();
  return { hex, alpha: digits.length === 8 ? parseInt(digits.slice(6), 16) / 255 : 1 };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}

class OpsRecorder {
  private readonly colors: string[] = [];
  private readonly index = new Map<string, number>();
  private readonly values: number[] = [];

  push(code: number, color: string, alpha: number | undefined, args: readonly number[]): void {
    if (!args.every(Number.isFinite)) return;
    const split = splitColor(color);
    let idx = this.index.get(split.hex);
    if (idx === undefined) {
      idx = this.colors.length;
      this.colors.push(split.hex);
      this.index.set(split.hex, idx);
    }
    this.values.push(code, idx, clamp01((alpha ?? 1) * split.alpha), ...args);
  }

  result(): ExportTemplateOps | null {
    if (this.values.length === 0) return null;
    return { colors: [...this.colors], ops: new Float64Array(this.values) };
  }
}

function recordingSink(rec: OpsRecorder): TemplatePathSink {
  return {
    fillRect(x, y, w, h, color, alpha) {
      rec.push(TEMPLATE_OP.rect, color, alpha, [x, y, w, h]);
    },
    strokeLine(x1, y1, x2, y2, widthPt, color, alpha) {
      rec.push(TEMPLATE_OP.line, color, alpha, [x1, y1, x2, y2, widthPt]);
    },
    strokeRect(x, y, w, h, widthPt, color, alpha) {
      rec.push(TEMPLATE_OP.strokeRect, color, alpha, [x, y, w, h, widthPt]);
    },
    fillCircle(cx, cy, rPt, color, alpha) {
      rec.push(TEMPLATE_OP.circle, color, alpha, [cx, cy, rPt]);
    },
  };
}

interface MarginState {
  readonly strokeStyle: MarginContext['strokeStyle'];
  readonly lineWidth: number;
  readonly dash: readonly number[];
}

/** A `MarginRenderContext` that turns each stroked segment into a line (dashed when a dash is set) record. */
function recordingMarginContext(rec: OpsRecorder): MarginContext {
  let dash: readonly number[] = [];
  let segments: [number, number, number, number][] = [];
  let at: [number, number] | null = null;
  const stack: MarginState[] = [];
  const ctx: MarginContext = {
    strokeStyle: '#000000',
    lineWidth: 1,
    save() {
      stack.push({ strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, dash });
    },
    restore() {
      const prev = stack.pop();
      if (prev === undefined) return;
      ctx.strokeStyle = prev.strokeStyle;
      ctx.lineWidth = prev.lineWidth;
      dash = prev.dash;
    },
    beginPath() {
      segments = [];
      at = null;
    },
    moveTo(x, y) {
      at = [x, y];
    },
    lineTo(x, y) {
      if (at !== null) segments.push([at[0], at[1], x, y]);
      at = [x, y];
    },
    stroke() {
      const color = typeof ctx.strokeStyle === 'string' ? ctx.strokeStyle : '#000000';
      const [on, off] = dash;
      for (const s of segments) {
        if (on !== undefined && off !== undefined && on > 0) {
          rec.push(TEMPLATE_OP.dashLine, color, 1, [...s, ctx.lineWidth, on, off]);
        } else {
          rec.push(TEMPLATE_OP.line, color, 1, [...s, ctx.lineWidth]);
        }
      }
    },
    setLineDash(next) {
      dash = [...next];
    },
  };
  return ctx;
}

/**
 * The page's procedural template (surface fill included) as export records; null for custom templates, which export
 * as their image. The caller skips this for PDF pages and when `includeLines` is off.
 */
export function recordTemplate(page: TemplatePage, style: ExportStyle): ExportTemplateOps | null {
  const spec = parseTemplateSpec(page.template);
  if (spec.kind === 'custom') return null;
  const rec = new OpsRecorder();
  const print = style === 'print';
  renderProceduralTemplate(
    recordingSink(rec),
    { size: page.size, paper: print ? 'white' : page.paper, template: page.template },
    print ? { ...spec, lineTint: 'subtle' } : spec,
  );
  return rec.result();
}

/** The extended margin's dashed divider as export records, or null when the page has no extended margin. */
export function recordDivider(page: TemplatePage, style: ExportStyle): ExportTemplateOps | null {
  const rec = new OpsRecorder();
  renderMarginExtension(recordingMarginContext(rec), {
    size: page.size,
    template: page.template,
    paper: style === 'print' ? 'white' : page.paper,
  });
  return rec.result();
}
