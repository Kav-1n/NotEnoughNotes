/**
 * Per-engine Zoom Box controller (INK-8; B3x items 10–13).
 *
 * Stored in a WeakMap keyed by `Engine` so B3x adds no method to `Engine`.
 * Saves `camera.state()` on open, drives `camera.restore` for frame moves, follows
 * `camera.subscribe` / `viewport` for pinch/pan updates, tracks active pointer contacts (E4),
 * and restores the saved camera on close with the last frame revealed (`camera.reveal`).
 */
import { createEmitter } from '@/lib/emitter';
import type { Point, Rect, Unsubscribe } from '@/lib/pure/geometry';
import type { PageAccessor } from '@/model';
import type { CameraState, Engine, EngineExtensionContext, PageRecord } from '../types';
import {
  ZOOM_BOX_DEFAULT_MAG,
  ZOOM_BOX_LINE_START_X_PT,
  ZOOM_BOX_MAG_STEP,
  cameraForFrame,
  clampMagnification,
  frameFromCamera,
  frameOriginForOverviewTap,
  stepFrameHorizontal,
  stepFrameNewLine,
  type Size2D,
} from './math';

export interface ZoomBoxSnapshot {
  readonly open: boolean;
  readonly pageId: string | null;
  readonly pageSize: Size2D | null;
  readonly frame: Rect | null;
  readonly magnification: number;
  readonly autoAdvance: boolean;
  readonly inContact: boolean;
}

export interface ZoomBoxController {
  snapshot(): ZoomBoxSnapshot;
  subscribe(cb: () => void): Unsubscribe;
  open(): void;
  close(): void;
  toggle(): void;
  advance(): void;
  back(): void;
  newLine(): void;
  moveToPagePoint(pt: Point): void;
  setMagnification(mag: number): void;
  stepMagnification(direction: -1 | 1): void;
  setAutoAdvance(enabled: boolean): void;
  /** Reads the live page record & open accessor for overview rendering (item 13). */
  currentPage(): { readonly record: PageRecord; readonly accessor: PageAccessor | null } | null;
  destroy(): void;
}

const controllers = new WeakMap<Engine, ZoomBoxController>();

export function zoomBoxControllerFor(engine: Engine): ZoomBoxController | undefined {
  return controllers.get(engine);
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    Math.abs(a.x - b.x) < 1e-4 &&
    Math.abs(a.y - b.y) < 1e-4 &&
    Math.abs(a.w - b.w) < 1e-4 &&
    Math.abs(a.h - b.h) < 1e-4
  );
}

export function createZoomBoxController(ctx: EngineExtensionContext): ZoomBoxController {
  const changed = createEmitter();
  let destroyed = false;
  let isOpen = false;
  let savedCamera: CameraState | null = null;
  let lineStartX = ZOOM_BOX_LINE_START_X_PT;
  let magnification = clampMagnification(ctx.device.zoomBoxMagnification ?? ZOOM_BOX_DEFAULT_MAG, {
    min: ctx.camera.minZoom(),
    max: ctx.camera.maxZoom(),
  });
  let autoAdvance = ctx.device.zoomBoxAutoAdvance ?? true;
  const activePointers = new Set<number>();

  function viewportSize(): Size2D {
    const r = ctx.overlay.element.getBoundingClientRect();
    return { w: r.width > 0 ? r.width : 800, h: r.height > 0 ? r.height : 400 };
  }

  function zoomBounds() {
    return { min: ctx.camera.minZoom(), max: ctx.camera.maxZoom() };
  }

  function resolvePage(preferredId?: string | null): PageRecord | null {
    if (preferredId) {
      const rec = ctx.pages.record(preferredId);
      if (rec !== null) return rec;
    }
    const camId = ctx.camera.state().pageId;
    if (camId) {
      const rec = ctx.pages.record(camId);
      if (rec !== null) return rec;
    }
    const curId = ctx.pages.currentId();
    if (curId !== null) {
      const rec = ctx.pages.record(curId);
      if (rec !== null) return rec;
    }
    return ctx.pages.list()[0] ?? null;
  }

  function computeSnapshot(): ZoomBoxSnapshot {
    if (!isOpen) {
      return Object.freeze({
        open: false,
        pageId: null,
        pageSize: null,
        frame: null,
        magnification,
        autoAdvance,
        inContact: activePointers.size > 0,
      });
    }
    const cam = ctx.camera.state();
    const rec = resolvePage(cam.pageId);
    if (rec === null) {
      return Object.freeze({
        open: true,
        pageId: null,
        pageSize: null,
        frame: null,
        magnification,
        autoAdvance,
        inContact: activePointers.size > 0,
      });
    }
    const pageSize: Size2D = { w: rec.size.w, h: rec.size.h };
    const frame = frameFromCamera(cam, viewportSize(), pageSize);
    return Object.freeze({
      open: true,
      pageId: rec.id,
      pageSize,
      frame,
      magnification,
      autoAdvance,
      inContact: activePointers.size > 0,
    });
  }

  let currentSnap = computeSnapshot();

  function emitIfChanged(): void {
    if (destroyed) return;
    const next = computeSnapshot();
    if (
      next.open === currentSnap.open &&
      next.pageId === currentSnap.pageId &&
      next.magnification === currentSnap.magnification &&
      next.autoAdvance === currentSnap.autoAdvance &&
      next.inContact === currentSnap.inContact &&
      next.pageSize?.w === currentSnap.pageSize?.w &&
      next.pageSize?.h === currentSnap.pageSize?.h &&
      sameRect(next.frame, currentSnap.frame)
    ) {
      return;
    }
    currentSnap = next;
    changed.emit();
    ctx.actions.changed();
  }

  function applyCamera(pageId: string, origin: Point, zoom: number): void {
    const rec = ctx.pages.record(pageId);
    if (rec === null) return;
    const target = cameraForFrame(
      rec.id,
      origin,
      zoom,
      { w: rec.size.w, h: rec.size.h },
      viewportSize(),
      zoomBounds(),
    );
    ctx.camera.restore(target);
    emitIfChanged();
  }

  function open(): void {
    if (destroyed || isOpen || ctx.engine.getSnapshot('status').readOnly) return;
    savedCamera = ctx.camera.state();
    const rec = resolvePage(savedCamera.pageId);
    if (rec === null) {
      savedCamera = null;
      return;
    }
    magnification = clampMagnification(
      ctx.device.zoomBoxMagnification ?? magnification,
      zoomBounds(),
    );
    autoAdvance = ctx.device.zoomBoxAutoAdvance ?? autoAdvance;
    isOpen = true;
    const startX = Math.max(0, savedCamera.xPt ?? 0);
    const startY = Math.max(0, savedCamera.topPt);
    lineStartX = ZOOM_BOX_LINE_START_X_PT;
    applyCamera(rec.id, { x: startX, y: startY }, magnification);
  }

  function close(): void {
    if (destroyed || !isOpen) return;
    const lastPageId = currentSnap.pageId;
    const lastFrame = currentSnap.frame;
    const restoreState = savedCamera;
    isOpen = false;
    savedCamera = null;
    emitIfChanged();
    if (restoreState !== null) {
      ctx.camera.restore(restoreState);
      if (lastPageId !== null && lastFrame !== null && lastPageId !== restoreState.pageId) {
        const tl = ctx.camera.toClient(lastPageId, { x: lastFrame.x, y: lastFrame.y });
        const br = ctx.camera.toClient(lastPageId, {
          x: lastFrame.x + lastFrame.w,
          y: lastFrame.y + lastFrame.h,
        });
        if (tl !== null && br !== null) {
          ctx.camera.reveal({
            x: tl.x,
            y: tl.y,
            w: Math.max(1, br.x - tl.x),
            h: Math.max(1, br.y - tl.y),
          });
        }
      }
    }
  }

  function moveHorizontal(direction: -1 | 1): void {
    if (
      !isOpen ||
      currentSnap.pageId === null ||
      currentSnap.frame === null ||
      currentSnap.pageSize === null
    ) {
      return;
    }
    const nextOrigin = stepFrameHorizontal(currentSnap.frame, currentSnap.pageSize, direction);
    applyCamera(currentSnap.pageId, nextOrigin, ctx.camera.zoom());
  }

  function newLine(): void {
    if (!isOpen || currentSnap.pageId === null || currentSnap.frame === null) return;
    const list = ctx.pages.list().map((p) => ({ id: p.id, w: p.size.w, h: p.size.h }));
    const idx = ctx.pages.indexOf(currentSnap.pageId);
    if (idx < 0) return;
    const next = stepFrameNewLine(list, idx, currentSnap.frame, lineStartX);
    if (next.pageId) {
      applyCamera(next.pageId, { x: next.xPt, y: next.topPt }, ctx.camera.zoom());
    }
  }

  function moveToPagePoint(pt: Point): void {
    if (
      !isOpen ||
      currentSnap.pageId === null ||
      currentSnap.frame === null ||
      currentSnap.pageSize === null
    ) {
      return;
    }
    const nextOrigin = frameOriginForOverviewTap(pt, currentSnap.frame, currentSnap.pageSize);
    lineStartX = nextOrigin.x;
    applyCamera(currentSnap.pageId, nextOrigin, ctx.camera.zoom());
  }

  function setMagnification(mag: number): void {
    const clamped = clampMagnification(mag, zoomBounds());
    magnification = clamped;
    ctx.device.setZoomBoxMagnification?.(clamped);
    if (isOpen && currentSnap.pageId !== null && currentSnap.frame !== null) {
      applyCamera(currentSnap.pageId, { x: currentSnap.frame.x, y: currentSnap.frame.y }, clamped);
    } else {
      emitIfChanged();
    }
  }

  function stepMagnification(direction: -1 | 1): void {
    const current = isOpen ? ctx.camera.zoom() : magnification;
    const snapped = Math.round((current + direction * ZOOM_BOX_MAG_STEP) * 2) / 2;
    setMagnification(snapped);
  }

  function setAutoAdvance(enabled: boolean): void {
    autoAdvance = enabled;
    ctx.device.setZoomBoxAutoAdvance?.(enabled);
    emitIfChanged();
  }

  // Track active pointer contacts on the viewport so overview re-render never runs during contact (E4).
  const targetEl = ctx.overlay.element.parentElement ?? ctx.overlay.element;
  const onPointerDown = (e: PointerEvent): void => {
    activePointers.add(e.pointerId);
    emitIfChanged();
  };
  const onPointerEnd = (e: PointerEvent): void => {
    if (activePointers.delete(e.pointerId)) {
      emitIfChanged();
    }
  };
  targetEl.addEventListener('pointerdown', onPointerDown, true);
  targetEl.addEventListener('pointerup', onPointerEnd, true);
  targetEl.addEventListener('pointercancel', onPointerEnd, true);

  const cleanups: Unsubscribe[] = [
    () => {
      targetEl.removeEventListener('pointerdown', onPointerDown, true);
      targetEl.removeEventListener('pointerup', onPointerEnd, true);
      targetEl.removeEventListener('pointercancel', onPointerEnd, true);
    },
    ctx.camera.subscribe(() => {
      if (isOpen) emitIfChanged();
    }),
    ctx.engine.subscribe('viewport', () => {
      if (isOpen) emitIfChanged();
    }),
    ctx.engine.subscribe('status', () => {
      if (isOpen && ctx.engine.getSnapshot('status').readOnly) {
        close();
      }
    }),
    ctx.device.subscribe(() => {
      const devMag = ctx.device.zoomBoxMagnification;
      const devAuto = ctx.device.zoomBoxAutoAdvance;
      let dirty = false;
      if (devMag !== undefined) {
        const clamped = clampMagnification(devMag, zoomBounds());
        if (Math.abs(clamped - magnification) > 1e-4) {
          magnification = clamped;
          dirty = true;
        }
      }
      if (devAuto !== undefined && devAuto !== autoAdvance) {
        autoAdvance = devAuto;
        dirty = true;
      }
      if (dirty) emitIfChanged();
    }),
  ];

  const controller: ZoomBoxController = {
    snapshot: () => currentSnap,
    subscribe: (cb) => changed.subscribe(cb),
    open,
    close,
    toggle: () => {
      if (isOpen) close();
      else open();
    },
    advance: () => {
      moveHorizontal(1);
    },
    back: () => {
      moveHorizontal(-1);
    },
    newLine,
    moveToPagePoint,
    setMagnification,
    stepMagnification,
    setAutoAdvance,
    currentPage: () => {
      const id = currentSnap.pageId;
      if (id === null) return null;
      const record = ctx.pages.record(id);
      if (record === null) return null;
      return { record, accessor: ctx.pages.page(id) };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      activePointers.clear();
      if (controllers.get(ctx.engine) === controller) {
        controllers.delete(ctx.engine);
      }
      for (const off of cleanups.reverse()) off();
      changed.clear();
    },
  };

  controllers.set(ctx.engine, controller);
  return controller;
}
