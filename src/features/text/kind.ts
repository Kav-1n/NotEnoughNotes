/** The text `ItemKind` (ARCH §6.5): a DOM item rendered statically inside B1b's host element. */
import type * as Y from 'yjs';
import type { ActionContext } from '@/engine/actions/types';
import type { Engine, ExportEnv, ExportItem, ItemEnv, ItemKind, ItemMount } from '@/engine/types';
import type { ItemRecord, ItemPatch, ItemFrame, TextItemRecord } from '@/model';
import type { Matrix, Point, Rect } from '@/lib/pure/geometry';
import { applyMatrix } from '@/lib/pure/geometry';
import { resolveInkColor } from '@/ink/color';
import { captureText, prepareTextClone } from './clone';
import { taskItemsOf, toggleTask } from './checklist';
import { measureText } from './measure';
import { renderStatic } from './static/render';
import { checkFragment } from './table';
import { clampSize, FACE_VAR, parseTextStyle, writeTextStyle } from './style';
import styles from './text.module.css';

export interface BoxHandle {
  readonly pageId: string;
  readonly itemId: string;
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  /** Re-applies frame, style and tone (called on every record change). */
  readonly env: ItemEnv;
}

const boxes = new WeakMap<Engine, Map<string, BoxHandle>>();
const key = (pageId: string, itemId: string): string => `${pageId}/${itemId}`;

/** The mounted box for an item, or `undefined` when it is virtualised away. */
export function boxHandleOf(engine: Engine, pageId: string, itemId: string): BoxHandle | undefined {
  return boxes.get(engine)?.get(key(pageId, itemId));
}

function asText(item: ItemRecord): TextItemRecord | null {
  return item.kind === 'text' ? (item as TextItemRecord) : null;
}

function corners(f: ItemFrame): Point[] {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const cos = Math.cos(f.rot);
  const sin = Math.sin(f.rot);
  return (
    [
      [-f.w / 2, -f.h / 2],
      [f.w / 2, -f.h / 2],
      [f.w / 2, f.h / 2],
      [-f.w / 2, f.h / 2],
    ] as const
  ).map(([dx, dy]) => ({ x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }));
}

export function textBounds(item: ItemRecord): Rect {
  const pts = corners(item.frame);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function textHitTest(item: ItemRecord, at: Point, tolerancePt: number): boolean {
  const f = item.frame;
  const dx = at.x - (f.x + f.w / 2);
  const dy = at.y - (f.y + f.h / 2);
  const cos = Math.cos(-f.rot);
  const sin = Math.sin(-f.rot);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= f.w / 2 + tolerancePt && Math.abs(ly) <= f.h / 2 + tolerancePt;
}

/** Translate; uniform scale scales frame and size together; rotate writes `frame.rot`; non-uniform: width only. */
export function textTransform(item: ItemRecord, m: Matrix): ItemPatch {
  const f = item.frame;
  const center = applyMatrix(m, { x: f.x + f.w / 2, y: f.y + f.h / 2 });
  const sx = Math.hypot(m[0], m[1]);
  const sy = Math.hypot(m[2], m[3]);
  const uniform = Math.abs(sx - sy) <= 1e-6 * Math.max(sx, sy, 1);
  const rot = f.rot + Math.atan2(m[1], m[0]);
  const text = asText(item);
  const locked = text ? parseTextStyle(text.style).locked : false;
  let w = f.w;
  let h = f.h;
  let autoWidth: boolean | undefined;
  let style: unknown;
  if (uniform && Math.abs(sx - 1) > 1e-9) {
    w = f.w * sx;
    h = f.h * sx;
    if (text && !locked) {
      const size = clampSize(parseTextStyle(text.style).style.size * sx);
      style = writeTextStyle(text.style, { size });
    }
  } else if (!uniform) {
    w = Math.max(1, f.w * sx);
    if (text) autoWidth = false;
  }
  const frame: ItemFrame = { x: center.x - w / 2, y: center.y - h / 2, w, h, rot };
  return {
    frame,
    ...(style !== undefined ? { style } : {}),
    ...(autoWidth !== undefined ? { autoWidth } : {}),
  };
}

function applyBox(handle: BoxHandle, item: TextItemRecord): void {
  const { host, root, env } = handle;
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
  root.dataset.tone = env.tone();
  root.style.fontFamily = FACE_VAR[style.face];
  root.style.fontSize = `${String(style.size)}px`;
  root.style.setProperty('--nen-box-light', style.color);
  root.style.setProperty('--nen-box-dark', resolveInkColor(style.color, 'dark', 'pen'));
}

function mountText(el: HTMLElement, item: ItemRecord, env: ItemEnv): ItemMount {
  const doc = el.ownerDocument;
  const root = doc.createElement('div');
  root.className = styles.root ?? '';
  root.dataset.textRoot = 'true';
  el.append(root);
  const handle: BoxHandle = { pageId: env.pageId, itemId: item.id, host: el, root, env };
  const registry = boxes.get(env.engine) ?? new Map<string, BoxHandle>();
  boxes.set(env.engine, registry);
  registry.set(key(env.pageId, item.id), handle);

  let fragment: Y.XmlFragment | null = null;
  let current = item;
  const rerender = (): void => {
    if (fragment) renderStatic(fragment, root);
  };
  const attach = (): void => {
    const next = env.page.textFragment(item.id);
    if (next === fragment) return;
    fragment?.unobserveDeep(rerender);
    fragment = next;
    fragment?.observeDeep(rerender);
  };
  const apply = (rec: ItemRecord): void => {
    current = rec;
    const text = asText(rec);
    if (!text) return;
    attach();
    applyBox(handle, text);
    rerender();
  };
  const stopEnv = env.subscribe(() => {
    applyBox(handle, current as TextItemRecord);
  });
  apply(item);
  return {
    update: apply,
    unmount(): void {
      stopEnv();
      fragment?.unobserveDeep(rerender);
      fragment = null;
      registry.delete(key(env.pageId, item.id));
      root.remove();
    },
  };
}

function tapCheckbox(item: ItemRecord, at: Point, _ctx: ActionContext, env: ItemEnv): boolean {
  const handle = boxHandleOf(env.engine, env.pageId, item.id);
  const fragment = env.page.textFragment(item.id);
  if (!handle || !fragment || env.readOnly()) return false;
  if (checkFragment(fragment) === 'locked') return false;
  const text = asText(item);
  if (!text || parseTextStyle(text.style).locked) return false;
  const inputs = Array.from(handle.root.querySelectorAll('li[data-type="taskItem"] > label'));
  const index = inputs.findIndex((label) => {
    const r = label.getBoundingClientRect();
    return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
  });
  if (index < 0 || index >= taskItemsOf(fragment).length) return false;
  env.engine.history.run(
    'text.check',
    { pageId: env.pageId, camera: null, selection: null },
    () => {
      toggleTask(fragment, index);
      env.page.markEdited(item.id, 'system');
    },
  );
  return true;
}

export function createTextKind(): ItemKind {
  return {
    kind: 'text',
    layer: 'dom',
    bounds: textBounds,
    hitTest: textHitTest,
    mount: mountText,
    transform: textTransform,
    onTap: tapCheckbox,
    capture: captureText,
    prepareClone: (item, o) => prepareTextClone(item, o.payload),
    async exportPart(item: ItemRecord, env: ExportEnv): Promise<ExportItem> {
      const text = asText(item);
      const fragment = text ? env.page.textFragment(item.id) : null;
      const runs = text && fragment ? await measureText(text, fragment) : [];
      return { kind: 'text', frame: item.frame, runs };
    },
  };
}
