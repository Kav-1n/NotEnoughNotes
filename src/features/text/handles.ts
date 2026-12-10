/** In-box handles (item 11, 04 §2.1): focused frame, move grip and two width pills; pointer drag or arm-then-tap. */
import {
  collectSnapCandidates,
  snapBoxEdgeResize,
  snapBoxMove,
  snapThresholdPt,
  type EngineExtensionContext,
  type SelectionGuide,
  type SnapCandidates,
} from '@/engine';
import type { ItemFrame, PageAccessor } from '@/model';
import type { Point } from '@/lib/pure/geometry';
import { t } from '@/ui/strings';
import styles from './text.module.css';

export type HandleKind = 'move' | 'start' | 'end';

export const MIN_BOX_WIDTH_PT = 48;
const DRAG_SLOP_PX = 4;
export const NUDGE_PT = 8;

/** Component of a client-px delta along the box's own x axis, in page pt. */
export function alongAxis(dxPx: number, dyPx: number, rot: number, zoom: number): number {
  return (dxPx * Math.cos(rot) + dyPx * Math.sin(rot)) / zoom;
}

export function moveFrame(f: ItemFrame, dx: number, dy: number): ItemFrame {
  return { ...f, x: f.x + dx, y: f.y + dy };
}

/** Resizes from one vertical edge; the opposite edge stays fixed (also when rotated). */
export function resizeFrame(f: ItemFrame, edge: 'start' | 'end', delta: number): ItemFrame {
  const w = Math.max(MIN_BOX_WIDTH_PT, edge === 'end' ? f.w + delta : f.w - delta);
  const shift = ((w - f.w) / 2) * (edge === 'end' ? 1 : -1);
  const cx = f.x + f.w / 2 + shift * Math.cos(f.rot);
  const cy = f.y + f.h / 2 + shift * Math.sin(f.rot);
  return { x: cx - w / 2, y: cy - f.h / 2, w, h: f.h, rot: f.rot };
}

/** Frame after tapping `target` (page pt) while `kind` is armed. */
export function frameForTarget(f: ItemFrame, kind: HandleKind, target: Point): ItemFrame {
  const cx = f.x + f.w / 2;
  const cy = f.y + f.h / 2;
  const cos = Math.cos(f.rot);
  const sin = Math.sin(f.rot);
  if (kind === 'move') {
    // The grip sits at the top centre: that point lands on the tap.
    const topX = cx + sin * (f.h / 2);
    const topY = cy - cos * (f.h / 2);
    return moveFrame(f, target.x - topX, target.y - topY);
  }
  const sign = kind === 'end' ? 1 : -1;
  const ex = cx + sign * cos * (f.w / 2);
  const ey = cy + sign * sin * (f.w / 2);
  const delta = (target.x - ex) * cos + (target.y - ey) * sin;
  return resizeFrame(f, kind, delta);
}

export interface HandlesOptions {
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  readonly pageId: string;
  readonly itemId: string;
  readonly page: PageAccessor;
  readonly ctx: Pick<EngineExtensionContext, 'camera' | 'pages' | 'announce'> &
    Partial<Pick<EngineExtensionContext, 'hit' | 'items' | 'device' | 'selection'>>;
  readonly readOnly: () => boolean;
  /** Fires whenever the armed handle changes (feeds `TextSnapshot.handleArmed`). */
  readonly onArmedChange?: (kind: HandleKind | null) => void;
  /** Escape on a focused handle that is not armed. */
  readonly escape: () => void;
}

export interface BoxHandles {
  armed(): HandleKind | null;
  /** Disarms; `true` when a handle was armed. */
  disarm(): boolean;
  /**
   * The up-event of a tap outside the handles while one is armed places the box (WCAG 2.5.2: placement completes on
   * the up-event; the controller decides whether the gesture was a clean primary tap). `false` when nothing was placed.
   */
  consumeTap(e: PointerEvent): boolean;
  destroy(): void;
}

function mk(
  doc: Document,
  cls: string | undefined,
  label: string | null,
  tag = 'div',
): HTMLElement {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (label !== null) {
    el.setAttribute('aria-label', label);
    el.title = label;
  }
  return el;
}

export function createHandles(o: HandlesOptions): BoxHandles {
  const doc = o.host.ownerDocument;
  const frameEl = mk(doc, styles.frame, null);
  frameEl.setAttribute('aria-hidden', 'true');
  const buttons = new Map<HandleKind, HTMLButtonElement>();
  const spec: readonly [HandleKind, string | undefined, string][] = [
    ['move', styles.grip, t('text.moveHandle')],
    ['start', styles.pillStart, t('text.resizeStart')],
    ['end', styles.pillEnd, t('text.resizeEnd')],
  ];
  const wrap = mk(doc, styles.handles, null);
  wrap.dataset.textUi = '';
  wrap.append(frameEl);
  for (const [kind, cls, label] of spec) {
    const b = mk(doc, [styles.handle, cls].join(' '), label, 'button') as HTMLButtonElement;
    b.type = 'button';
    b.dataset.handle = kind;
    b.setAttribute('aria-pressed', 'false');
    buttons.set(kind, b);
    wrap.append(b);
  }
  o.host.append(wrap);

  let armed: HandleKind | null = null;
  const setArmed = (kind: HandleKind | null): void => {
    armed = kind;
    for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === kind));
    wrap.dataset.armed = kind ?? '';
    o.onArmedChange?.(kind);
    if (kind) o.ctx.announce(t('text.handleArmed'));
  };

  /** Frame with the measured size when the stored one is stale (auto-width boxes). */
  const current = (): ItemFrame | null => {
    const rec = o.page.item(o.itemId);
    if (!rec || o.page.isDeleted(o.itemId)) return null;
    const f = rec.frame;
    const w = o.host.offsetWidth;
    const h = o.root.offsetHeight;
    return { ...f, w: w > 0 ? w : f.w, h: h > 0 ? h : f.h };
  };

  const setArmedOff = (): boolean => {
    if (!armed) return false;
    setArmed(null);
    return true;
  };

  const preview = (f: ItemFrame, fixed: boolean): void => {
    o.host.style.left = `${String(f.x)}px`;
    o.host.style.top = `${String(f.y)}px`;
    if (fixed) {
      o.host.style.width = `${String(f.w)}px`;
      o.host.style.maxWidth = '';
    }
  };

  const commit = (kind: HandleKind, f: ItemFrame): void => {
    if (o.readOnly()) return;
    o.ctx.pages.edit(o.pageId, kind === 'move' ? 'text.move' : 'text.resize', (p) => {
      p.updateItem(o.itemId, kind === 'move' ? { frame: f } : { frame: f, autoWidth: false });
    });
  };

  const apply = (kind: HandleKind, start: ItemFrame, dxPx: number, dyPx: number): ItemFrame => {
    const zoom = o.ctx.camera.zoom();
    if (kind === 'move') return moveFrame(start, dxPx / zoom, dyPx / zoom);
    return resizeFrame(start, kind, alongAxis(dxPx, dyPx, start.rot, zoom));
  };

  const clearGuides = (): void => {
    o.ctx.selection?.setExternalGuides?.(null, []);
  };

  const applySnapped = (
    kind: HandleKind,
    start: ItemFrame,
    dxPx: number,
    dyPx: number,
    e: PointerEvent,
    candidates: SnapCandidates | null,
  ): { readonly frame: ItemFrame; readonly guides: readonly SelectionGuide[] } => {
    const raw = apply(kind, start, dxPx, dyPx);
    if (candidates === null || o.ctx.device?.smartGuides === false) {
      return { frame: raw, guides: [] };
    }
    const suspended = kind === 'move' ? e.shiftKey : e.altKey;
    if (suspended) return { frame: raw, guides: [] };
    const thresholdPt = snapThresholdPt(o.ctx.camera.zoom());
    if (kind === 'move') {
      const snapped = snapBoxMove(
        { x: raw.x, y: raw.y, w: raw.w, h: raw.h },
        candidates,
        thresholdPt,
      );
      return {
        frame: { ...raw, x: snapped.box.x, y: snapped.box.y },
        guides: snapped.guides,
      };
    }
    if (start.rot === 0) {
      const edge = kind === 'end' ? 'e' : 'w';
      const snapped = snapBoxEdgeResize(
        { x: raw.x, y: raw.y, w: raw.w, h: raw.h },
        edge,
        candidates,
        thresholdPt,
        MIN_BOX_WIDTH_PT,
      );
      return {
        frame: { ...raw, x: snapped.box.x, w: snapped.box.w },
        guides: snapped.guides,
      };
    }
    return { frame: raw, guides: [] };
  };

  for (const [kind, b] of buttons) {
    let drag: {
      readonly id: number;
      readonly x: number;
      readonly y: number;
      readonly start: ItemFrame;
      readonly candidates: SnapCandidates | null;
      active: boolean;
      last: ItemFrame;
    } | null = null;
    const down = (e: PointerEvent): void => {
      if (e.pointerType === 'touch' && !e.isPrimary) return;
      if (e.button !== 0 || o.readOnly()) return;
      const start = current();
      if (!start) return;
      e.preventDefault();
      e.stopPropagation();
      b.setPointerCapture(e.pointerId);
      const candidates =
        o.ctx.device?.smartGuides !== false && (kind === 'move' || start.rot === 0)
          ? collectSnapCandidates({
              pageId: o.pageId,
              startBox: { x: start.x, y: start.y, w: start.w, h: start.h },
              pages: o.ctx.pages,
              hit: o.ctx.hit,
              items: o.ctx.items,
              excludeItemIds: [o.itemId],
            })
          : null;
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start,
        candidates,
        active: false,
        last: start,
      };
    };
    const move = (e: PointerEvent): void => {
      const d = drag;
      if (e.pointerId !== d?.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.active && Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
      d.active = true;
      if (armed) setArmed(null);
      const step = applySnapped(kind, d.start, dx, dy, e, d.candidates);
      d.last = step.frame;
      o.ctx.selection?.setExternalGuides?.(o.pageId, step.guides);
      preview(d.last, kind !== 'move');
      e.preventDefault();
    };
    const up = (e: PointerEvent): void => {
      const d = drag;
      if (e.pointerId !== d?.id) return;
      drag = null;
      clearGuides();
      if (b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId);
      if (d.active) commit(kind, d.last);
      else setArmed(armed === kind ? null : kind);
      e.preventDefault();
    };
    const cancel = (e: PointerEvent): void => {
      const d = drag;
      if (e.pointerId !== d?.id) return;
      drag = null;
      clearGuides();
      const rec = o.page.item(o.itemId);
      if (rec) preview(rec.frame, false);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' && o.readOnly()) return;
      const dir =
        e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? 1
          : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? -1
            : 0;
      const start = current();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!setArmedOff()) o.escape();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setArmed(armed === kind ? null : kind);
        return;
      }
      if (dir === 0 || !start) return;
      e.preventDefault();
      const horizontal = e.key === 'ArrowRight' || e.key === 'ArrowLeft';
      if (kind === 'move') {
        commit(
          kind,
          moveFrame(start, horizontal ? dir * NUDGE_PT : 0, horizontal ? 0 : dir * NUDGE_PT),
        );
      } else if (horizontal) {
        commit(kind, resizeFrame(start, kind, dir * NUDGE_PT));
      }
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointermove', move);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', cancel);
    b.addEventListener('keydown', key);
    b.addEventListener('click', (e) => {
      // Pointer taps arm through `up`; a keyboard click carries `detail === 0` and is handled in `key`.
      e.preventDefault();
    });
  }

  return {
    armed: () => armed,
    disarm(): boolean {
      if (!armed) return false;
      setArmed(null);
      return true;
    },
    consumeTap(e: PointerEvent): boolean {
      const kind = armed;
      if (!kind) return false;
      if (e.target instanceof Element && wrap.contains(e.target)) return false;
      const hit = o.ctx.pages.pageAt({ x: e.clientX, y: e.clientY });
      setArmed(null);
      const start = current();
      if (hit?.pageId !== o.pageId || !start) return false;
      e.preventDefault();
      commit(kind, frameForTarget(start, kind, hit.at));
      return true;
    },
    destroy(): void {
      clearGuides();
      wrap.remove();
    },
  };
}
