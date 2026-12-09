/**
 * Per-engine Zoom Box controller (INK-8; B3x items 10–13, rulings 7, 12, 15, 17).
 *
 * Stored in a WeakMap keyed by `Engine` so B3x adds no method to `Engine`.
 * Saves `camera.state()` on open, places the first frame only once the shrunk viewport size is
 * known (no 800×400 fallback), drives `camera.restore` for frame moves, follows
 * `camera.subscribe` / `viewport` for pinch/pan updates, shares `services.scheduler` contact
 * state (ruling 7), coalesces pending auto-advances across contacts, and restores the saved
 * camera on close — revealing the last frame whenever it is not wholly inside the restored
 * viewport (ruling 12).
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
  stepFramePreviousLine,
  type Size2D,
} from './math';

export interface ContactSource {
  readonly inContact: boolean;
  subscribe(listener: () => void): Unsubscribe;
}

export interface ZoomBoxControllerOptions {
  readonly contacts?: ContactSource;
}

export interface ZoomBoxSnapshot {
  readonly open: boolean;
  readonly pageId: string | null;
  readonly pageSize: Size2D | null;
  readonly frame: Rect | null;
  readonly magnification: number;
  readonly autoAdvance: boolean;
  readonly inContact: boolean;
  readonly canPreviousLine: boolean;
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
  previousLine(): void;
  moveToPagePoint(pt: Point): void;
  setMagnification(mag: number): void;
  stepMagnification(direction: -1 | 1): void;
  setAutoAdvance(enabled: boolean): void;
  /** Coalesced auto-advance trigger from the stroke-end filter (ruling 7). */
  scheduleAutoAdvance(pageId: string): void;
  /** Registers a mounted docked pane so `open()` waits for the shrunk viewport before placing the first frame (ruling 15). */
  attachPane(): Unsubscribe;
  /** Signals that the docked pane has committed layout (fallback when ResizeObserver/viewport did not fire). */
  notifyPaneLayout(): void;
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

export function createZoomBoxController(
  ctx: EngineExtensionContext,
  options?: ZoomBoxControllerOptions,
): ZoomBoxController {
  const changed = createEmitter();
  const contacts = options?.contacts;
  let destroyed = false;
  let isOpen = false;
  let savedCamera: CameraState | null = null;
  let lineStartX = ZOOM_BOX_LINE_START_X_PT;
  let magnification = clampMagnification(ctx.device.zoomBoxMagnification ?? ZOOM_BOX_DEFAULT_MAG, {
    min: ctx.camera.minZoom(),
    max: ctx.camera.maxZoom(),
  });
  let autoAdvance = ctx.device.zoomBoxAutoAdvance ?? true;
  let pendingAdvancePageId: string | null = null;
  let advanceQueued = false;
  let paneCount = 0;
  let pendingInitialPlacement: {
    readonly pageId: string;
    readonly origin: Point;
    readonly zoom: number;
    readonly preOpenHeight: number;
  } | null = null;

  function readInContact(): boolean {
    return contacts?.inContact ?? false;
  }

  function viewportSize(): Size2D | null {
    const r = ctx.overlay.element.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return null;
    return { w: r.width, h: r.height };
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

  function computeCanPreviousLine(pageId: string | null, frame: Rect | null): boolean {
    if (!isOpen || pageId === null || frame === null) return false;
    const idx = ctx.pages.indexOf(pageId);
    if (idx < 0) return false;
    return idx > 0 || frame.y > 1e-3;
  }

  function computeSnapshot(): ZoomBoxSnapshot {
    const inContact = readInContact();
    if (!isOpen) {
      return Object.freeze({
        open: false,
        pageId: null,
        pageSize: null,
        frame: null,
        magnification,
        autoAdvance,
        inContact,
        canPreviousLine: false,
      });
    }
    const cam = ctx.camera.state();
    const rec = resolvePage(cam.pageId);
    const vp = viewportSize();
    if (rec === null || vp === null || pendingInitialPlacement !== null) {
      return Object.freeze({
        open: true,
        pageId: rec?.id ?? null,
        pageSize: rec !== null ? { w: rec.size.w, h: rec.size.h } : null,
        frame: null,
        magnification,
        autoAdvance,
        inContact,
        canPreviousLine: false,
      });
    }
    const pageSize: Size2D = { w: rec.size.w, h: rec.size.h };
    const frame = frameFromCamera(cam, vp, pageSize);
    return Object.freeze({
      open: true,
      pageId: rec.id,
      pageSize,
      frame,
      magnification,
      autoAdvance,
      inContact,
      canPreviousLine: computeCanPreviousLine(rec.id, frame),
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
      next.canPreviousLine === currentSnap.canPreviousLine &&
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
    const vp = viewportSize();
    if (vp === null) return;
    const rec = ctx.pages.record(pageId);
    if (rec === null) return;
    pendingAdvancePageId = null;
    const target = cameraForFrame(
      rec.id,
      origin,
      zoom,
      { w: rec.size.w, h: rec.size.h },
      vp,
      zoomBounds(),
    );
    ctx.camera.restore(target);
    emitIfChanged();
  }

  function flushPendingInitialPlacement(allowUnchangedHeight: boolean): void {
    if (!isOpen || pendingInitialPlacement === null) return;
    const vp = viewportSize();
    if (vp === null) return;
    if (
      !allowUnchangedHeight &&
      pendingInitialPlacement.preOpenHeight > 0 &&
      Math.abs(vp.h - pendingInitialPlacement.preOpenHeight) < 1
    ) {
      return;
    }
    const pending = pendingInitialPlacement;
    pendingInitialPlacement = null;
    applyCamera(pending.pageId, pending.origin, pending.zoom);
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
    pendingAdvancePageId = null;
    const startX = Math.max(0, savedCamera.xPt ?? 0);
    const startY = Math.max(0, savedCamera.topPt);
    lineStartX = ZOOM_BOX_LINE_START_X_PT;
    const vp = viewportSize();
    if (vp === null || paneCount > 0) {
      // Wait for the shrunk viewport size (or non-zero layout) before placing the first frame (ruling 15).
      pendingInitialPlacement = {
        pageId: rec.id,
        origin: { x: startX, y: startY },
        zoom: magnification,
        preOpenHeight: vp?.h ?? 0,
      };
      emitIfChanged();
    } else {
      applyCamera(rec.id, { x: startX, y: startY }, magnification);
    }
  }

  function close(): void {
    if (destroyed || !isOpen) return;
    const lastPageId = currentSnap.pageId;
    const lastFrame = currentSnap.frame;
    const restoreState = savedCamera;
    isOpen = false;
    savedCamera = null;
    pendingAdvancePageId = null;
    pendingInitialPlacement = null;
    emitIfChanged();
    if (restoreState !== null) {
      ctx.camera.restore(restoreState);
      if (lastPageId !== null && lastFrame !== null) {
        const tl = ctx.camera.toClient(lastPageId, { x: lastFrame.x, y: lastFrame.y });
        const br = ctx.camera.toClient(lastPageId, {
          x: lastFrame.x + lastFrame.w,
          y: lastFrame.y + lastFrame.h,
        });
        if (tl !== null && br !== null) {
          const vpRect = ctx.overlay.element.getBoundingClientRect();
          const whollyInside =
            lastPageId === restoreState.pageId &&
            vpRect.width > 0 &&
            vpRect.height > 0 &&
            tl.x >= vpRect.left - 1 &&
            tl.y >= vpRect.top - 1 &&
            br.x <= vpRect.right + 1 &&
            br.y <= vpRect.bottom + 1;
          if (!whollyInside) {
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
  }

  function moveHorizontal(direction: -1 | 1): void {
    pendingAdvancePageId = null;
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
    pendingAdvancePageId = null;
    if (!isOpen || currentSnap.pageId === null || currentSnap.frame === null) return;
    const list = ctx.pages.list().map((p) => ({ id: p.id, w: p.size.w, h: p.size.h }));
    const idx = ctx.pages.indexOf(currentSnap.pageId);
    if (idx < 0) return;
    const next = stepFrameNewLine(list, idx, currentSnap.frame, lineStartX);
    if (next.pageId) {
      applyCamera(next.pageId, { x: next.xPt, y: next.topPt }, ctx.camera.zoom());
    }
  }

  function previousLine(): void {
    pendingAdvancePageId = null;
    if (!isOpen || currentSnap.pageId === null || currentSnap.frame === null) return;
    if (!computeCanPreviousLine(currentSnap.pageId, currentSnap.frame)) return;
    const list = ctx.pages.list().map((p) => ({ id: p.id, w: p.size.w, h: p.size.h }));
    const idx = ctx.pages.indexOf(currentSnap.pageId);
    if (idx < 0) return;
    const next = stepFramePreviousLine(list, idx, currentSnap.frame, lineStartX);
    if (next.pageId) {
      applyCamera(next.pageId, { x: next.xPt, y: next.topPt }, ctx.camera.zoom());
    }
  }

  function moveToPagePoint(pt: Point): void {
    pendingAdvancePageId = null;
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
    pendingAdvancePageId = null;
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
    if (!enabled) pendingAdvancePageId = null;
    ctx.device.setZoomBoxAutoAdvance?.(enabled);
    emitIfChanged();
  }

  function flushPendingAdvance(): void {
    if (destroyed || !isOpen || !autoAdvance || readInContact()) return;
    const pageId = pendingAdvancePageId;
    if (pageId === null) return;
    pendingAdvancePageId = null;
    if (currentSnap.pageId === pageId && currentSnap.frame !== null) {
      moveHorizontal(1);
    }
  }

  function scheduleAutoAdvance(pageId: string): void {
    if (destroyed || !isOpen || !autoAdvance) return;
    pendingAdvancePageId = pageId;
    if (advanceQueued) return;
    advanceQueued = true;
    queueMicrotask(() => {
      advanceQueued = false;
      flushPendingAdvance();
    });
  }

  const cleanups: Unsubscribe[] = [
    ctx.camera.subscribe(() => {
      if (isOpen) emitIfChanged();
    }),
    ctx.engine.subscribe('viewport', () => {
      if (!isOpen) return;
      if (pendingInitialPlacement !== null) {
        flushPendingInitialPlacement(false);
      } else {
        emitIfChanged();
      }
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
        if (!autoAdvance) pendingAdvancePageId = null;
        dirty = true;
      }
      if (dirty) emitIfChanged();
    }),
  ];

  if (contacts !== undefined) {
    cleanups.push(
      contacts.subscribe(() => {
        emitIfChanged();
        if (!contacts.inContact && pendingAdvancePageId !== null) {
          flushPendingAdvance();
        }
      }),
    );
  }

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
    previousLine,
    moveToPagePoint,
    setMagnification,
    stepMagnification,
    setAutoAdvance,
    scheduleAutoAdvance,
    attachPane: () => {
      paneCount += 1;
      return () => {
        paneCount = Math.max(0, paneCount - 1);
      };
    },
    notifyPaneLayout: () => {
      flushPendingInitialPlacement(true);
    },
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
      pendingAdvancePageId = null;
      pendingInitialPlacement = null;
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
