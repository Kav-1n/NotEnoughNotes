/** `measureText` (ARCH §6.5, §7.8): renders the static DOM off-screen at scale 1 and reads per-run boxes. */
import type * as Y from 'yjs';
import type { Rect } from '@/lib/pure/geometry';
import type { TextItemRecord } from '@/model';
import { renderStatic } from './static/render';
import { FACE_FONT, FACE_VAR, parseTextStyle, type NoteFace } from './style';

export interface MeasuredTextRun {
  readonly text: string;
  readonly face: NoteFace;
  readonly weight: 400 | 700;
  readonly style: 'normal' | 'italic';
  readonly sizePt: number;
  /** Stored hex. */
  readonly color: string;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly highlight: string | null;
  readonly link: string | null;
  readonly marker?: 'bullet' | 'number' | 'check';
  readonly markerText?: string;
  readonly checked?: boolean;
  /** Frame-local pt, unrotated. */
  readonly boxes: readonly Rect[];
  /** Compat with the pre-B5 `MeasuredTextRun` in `engine/types.ts` (the face id). */
  readonly font: string;
}

function ancestors(node: Node, root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let n = node.parentElement; n && n !== root; n = n.parentElement) out.push(n);
  return out;
}

export async function measureText(
  item: TextItemRecord,
  fragment: Y.XmlFragment,
): Promise<MeasuredTextRun[]> {
  const { style } = parseTextStyle(item.style);
  const doc = document;
  const root = doc.createElement('div');
  root.style.cssText = `position:fixed;left:-100000px;top:0;visibility:hidden;width:${item.autoWidth ? 'max-content' : `${String(item.frame.w)}px`};`;
  root.style.fontFamily = FACE_VAR[style.face];
  root.style.fontSize = `${String(style.size)}px`;
  root.style.lineHeight = '1.45';
  root.style.whiteSpace = 'pre-wrap';
  doc.body.append(root);
  try {
    renderStatic(fragment, root);
    await (doc as Partial<Document>).fonts?.load(
      `${String(style.size)}px ${FACE_FONT[style.face]}`,
    );
    const origin = root.getBoundingClientRect();
    const runs: MeasuredTextRun[] = [];
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? '';
      if (text === '') continue;
      const chain = ancestors(n, root);
      const cs = getComputedStyle(chain[0] ?? root);
      const range = doc.createRange();
      range.selectNodeContents(n);
      const boxes = Array.from(range.getClientRects()).map((r) => ({
        x: r.left - origin.left,
        y: r.top - origin.top,
        w: r.width,
        h: r.height,
      }));
      const tag = (t: string): boolean => chain.some((e) => e.tagName.toLowerCase() === t);
      const colored = chain.find((e) => e.tagName === 'SPAN' && e.dataset.color);
      const hl = chain.find((e) => e.tagName === 'MARK');
      const anchor = chain.find((e) => e.tagName === 'A');
      const li = chain.find((e) => e.tagName === 'LI');
      const weight = Number.parseInt(cs.fontWeight, 10) >= 600 || tag('strong') ? 700 : 400;
      const marker: Pick<MeasuredTextRun, 'marker' | 'checked'> =
        li?.dataset.type === 'taskItem'
          ? { marker: 'check', checked: li.dataset.checked === 'true' }
          : li
            ? { marker: li.parentElement?.tagName === 'OL' ? 'number' : 'bullet' }
            : {};
      runs.push({
        text,
        face: style.face,
        weight,
        style: tag('em') || cs.fontStyle === 'italic' ? 'italic' : 'normal',
        sizePt: Number.parseFloat(cs.fontSize) || style.size,
        color: colored?.dataset.color ?? style.color,
        underline: tag('u'),
        strike: tag('s'),
        highlight: hl?.dataset.color ?? null,
        link: anchor?.getAttribute('href') ?? null,
        ...marker,
        boxes,
        font: style.face,
      });
    }
    return runs;
  } finally {
    root.remove();
  }
}
