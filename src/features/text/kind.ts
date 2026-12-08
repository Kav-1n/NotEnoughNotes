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
import { isSafeLinkHref } from './link';
import { textControllerOf } from './state';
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
    if (text && !locked) autoWidth = false;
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
      // Item 6: a page or item unmount (virtualisation) ends the edit first, with the usual stamp and write-back.
      const controller = textControllerOf(env.engine);
      const editing = controller?.editing();
      // A deleted item is the controller's own observer's business (it voids a remote delete during a burst).
      if (
        editing?.pageId === env.pageId &&
        editing.itemId === item.id &&
        !env.page.isDeleted(item.id)
      )
        controller?.stopEditing('page');
      stopEnv();
      fragment?.unobserveDeep(rerender);
      fragment = null;
      registry.delete(key(env.pageId, item.id));
      root.remove();
    },
  };
}

function containing<T extends Element>(els: Iterable<T>, p: Point): T | undefined {
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) return el;
  }
  return undefined;
}

function linkLabel(href: string): string {
  try {
    const u = new URL(href.trim());
    return u.protocol === 'mailto:' ? u.pathname : u.host;
  } catch {
    return href;
  }
}

/** Item 12: link chip, checkbox, then "sole selection starts editing"; never for the Pencil. */
function tapText(item: ItemRecord, _at: Point, ctx: ActionContext, env: ItemEnv): boolean {
  if (ctx.source === 'pencil') return false;
  const handle = boxHandleOf(env.engine, env.pageId, item.id);
  const fragment = env.page.textFragment(item.id);
  const controller = textControllerOf(env.engine);
  const text = asText(item);
  if (!handle || !fragment || !text || !controller) return false;
  const editing = controller.editing();
  if (editing?.itemId === item.id && editing.pageId === env.pageId) return false;
  const p = ctx.point;
  if (!p) return false;
  const locked = checkFragment(fragment) === 'locked' || parseTextStyle(text.style).locked;
  const link = containing(handle.root.querySelectorAll('a[href]'), p);
  if (link) {
    const href = link.getAttribute('href');
    if (isSafeLinkHref(href)) {
      const r = link.getBoundingClientRect();
      controller.setLinkPrompt({
        href: href.trim(),
        label: linkLabel(href),
        anchor: { x: r.left, y: r.top, w: r.width, h: r.height },
      });
    }
    return true;
  }
  if (!env.readOnly() && !locked) {
    const labels = Array.from(handle.root.querySelectorAll('li[data-type="taskItem"] > label'));
    const label = containing(labels, p);
    const index = label ? labels.indexOf(label) : -1;
    if (index >= 0 && index < taskItemsOf(fragment).length) {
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
  }
  const sel = env.engine.getSnapshot('selection');
  if (
    sel.pageId === env.pageId &&
    sel.itemIds.length === 1 &&
    sel.itemIds[0] === item.id &&
    sel.strokeIds.length === 0 &&
    !env.readOnly()
  ) {
    void controller.startEditing(env.pageId, item.id, p);
    return true;
  }
  return false;
}

export function createTextKind(): ItemKind {
  return {
    kind: 'text',
    layer: 'dom',
    bounds: textBounds,
    hitTest: textHitTest,
    mount: mountText,
    transform: textTransform,
    onTap: tapText,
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
