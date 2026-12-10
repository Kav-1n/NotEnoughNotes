/**
 * A text box's host and root styles (ARCH §6.5): one function for the live mount and the flat render (C2b), so the
 * selection PNG wraps, sizes and colours the text exactly as the editor lays it out.
 */
import type { PageTone } from '@/engine/types';
import type { TextItemRecord } from '@/model';
import { resolveInkColor } from '@/ink/color';
import { FACE_VAR, parseTextStyle } from './style';

export function styleBox(
  host: HTMLElement,
  root: HTMLElement,
  item: TextItemRecord,
  tone: PageTone,
): void {
  const { style } = parseTextStyle(item.style);
  const f = item.frame;
  host.style.position = 'absolute';
  host.style.left = `${String(f.x)}px`;
  host.style.top = `${String(f.y)}px`;
  host.style.boxSizing = 'border-box';
  host.style.minHeight = `${String(f.h)}px`;
  host.style.transformOrigin = 'center';
  host.style.transform = f.rot === 0 ? '' : `rotate(${String(f.rot)}rad)`;
  if (item.autoWidth) {
    host.style.width = 'max-content';
    host.style.maxWidth = `calc(100% - ${String(f.x)}px)`;
  } else {
    host.style.width = `${String(f.w)}px`;
    host.style.maxWidth = '';
  }
  root.dataset.tone = tone;
  root.style.fontFamily = FACE_VAR[style.face];
  root.style.fontSize = `${String(style.size)}px`;
  root.style.setProperty('--nen-box-light', style.color);
  root.style.setProperty('--nen-box-dark', resolveInkColor(style.color, 'dark', 'pen'));
}
