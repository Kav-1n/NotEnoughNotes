/**
 * Template drawing in the export (B7 item 9): the records `recordTemplate.ts` captured from B4's
 * `renderProceduralTemplate` and `renderMarginExtension`, written as vector paths (never rasters). Dots are
 * zero-length round-capped lines, which every viewer paints as discs at a fraction of four Bézier curves' size.
 * Worker code.
 */
import { TEMPLATE_OP, TEMPLATE_OP_SIZE, type ExportTemplateOps } from '../protocol';
import { num, type ContentWriter } from './content';

export interface TemplateNames {
  alpha(alpha: number): string;
}

/** Writes the recorded template into `w` (y-down note space). Unknown or truncated records end the walk. */
export function writeTemplate(
  w: ContentWriter,
  template: ExportTemplateOps,
  names: TemplateNames,
): void {
  const { ops, colors } = template;
  let i = 0;
  w.save();
  while (i < ops.length) {
    const code = ops[i] ?? 0;
    const size = TEMPLATE_OP_SIZE[code] ?? 0;
    if (size === 0 || i + size > ops.length) break;
    const color = colors[ops[i + 1] ?? 0] ?? '#000000';
    const alpha = ops[i + 2] ?? 1;
    const a = (k: number): number => ops[i + 3 + k] ?? 0;
    w.gs(names.alpha(alpha));
    switch (code) {
      case TEMPLATE_OP.rect:
        w.fill(color);
        w.op(`${num(a(0))} ${num(a(1))} ${num(a(2))} ${num(a(3))} re f`);
        break;
      case TEMPLATE_OP.line:
        w.stroke(color);
        w.lineWidth(a(4));
        w.lineCap(0);
        w.dash('');
        w.op(`${num(a(0))} ${num(a(1))} m ${num(a(2))} ${num(a(3))} l S`);
        break;
      case TEMPLATE_OP.strokeRect:
        w.stroke(color);
        w.lineWidth(a(4));
        w.dash('');
        w.op(`${num(a(0))} ${num(a(1))} ${num(a(2))} ${num(a(3))} re S`);
        break;
      case TEMPLATE_OP.circle:
        w.stroke(color);
        w.lineWidth(Math.max(0.01, 2 * a(2)));
        w.lineCap(1);
        w.dash('');
        w.op(`${num(a(0))} ${num(a(1))} m ${num(a(0))} ${num(a(1))} l S`);
        break;
      case TEMPLATE_OP.dashLine:
        w.stroke(color);
        w.lineWidth(a(4));
        w.lineCap(0);
        w.dash(`${num(a(5), 2)} ${num(a(6), 2)}`);
        w.op(`${num(a(0))} ${num(a(1))} m ${num(a(2))} ${num(a(3))} l S`);
        break;
      default:
        break;
    }
    i += size;
  }
  w.restore();
}
