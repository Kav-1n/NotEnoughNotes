/**
 * Engine extension (spec Deliverables 3, 6, 7): per engine it owns the crop session, the five `image.*` actions, the
 * paste source and the capture-phase drag-and-drop on the viewport.
 */
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine';
import { INPUT_CONFIG } from '@/engine';
import { monotonicNow } from '@/lib/clock';
import { orderBetween, type ItemRecord, type NormRect } from '@/model';
import { t } from '@/ui/strings';
import { IMAGES_PASTE_SOURCE_ID, IMAGE_MIME_TYPES, CROP_STEP, CROP_STEP_LARGE } from './constants';
import {
  applyCropToFrame,
  clampCrop,
  fullFrameOf,
  isFullCrop,
  keyDelta,
  minCropFractions,
  moveHandle,
  roundCrop,
  stepCrop,
  FULL_CROP,
  type CropHandle,
} from './crop';
import { acceptedImageMime, acceptsImageTypes } from './accept';
import type { InsertEnv } from './ingest';
import { loadImageIngest } from './ingestLoader';
import type { ImageHost, ImagesRuntime } from './runtime';
import { bindImages, createImagesState, type ImagesState } from './state';
import type { CropSessionState, ImagesDeps } from './types';

/** What the crop overlay drives (`imagesControllerOf`). */
export interface ImagesController {
  readonly state: ImagesState;
  /** Client position of a page point (for the overlay). */
  toClient(
    pageId: string,
    at: { readonly x: number; readonly y: number },
  ): { x: number; y: number } | null;
  zoom(): number;
  subscribeCamera(cb: () => void): () => void;
  /** The decoded bitmap of the open crop session, once ready. */
  bitmap(): CanvasImageSource | null;
  beginDrag(handle: CropHandle): void;
  /** Drags `handle` by a normalised delta from the crop at the start of the drag. */
  dragTo(handle: CropHandle, start: NormRect, dx: number, dy: number): void;
  endDrag(): void;
  /** `pointercancel` / palm: restores the crop at the start of the drag. */
  rollbackDrag(start: NormRect): void;
  nudge(handle: CropHandle, key: string, large: boolean): boolean;
  step(direction: 1 | -1): void;
  reset(): void;
  cancel(): void;
  commit(): void;
  /** Re-emits the announcement text for a handle (a11y). */
  announce(message: string): void;
  /** The image items of the current page, in z order (E2E hook and diagnostics). */
  listImages(): { pageId: string; items: Extract<ItemRecord, { kind: 'image' }>[] } | null;
}

interface Selected {
  readonly pageId: string;
  readonly item: Extract<ItemRecord, { kind: 'image' }>;
}

export function createImagesExtension(
  deps: ImagesDeps,
  runtime: ImagesRuntime,
): (ctx: EngineExtensionContext) => EngineExtension {
  return (ctx) => {
    const readOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;
    const state = createImagesState(() => {
      ctx.actions.changed();
    });
    const offs: (() => void)[] = [];
    let lastTap: { itemId: string; at: { x: number; y: number }; time: number } | null = null;

    const insertEnv: InsertEnv = {
      pages: ctx.pages,
      selection: ctx.selection,
      blobStore: deps.blobStore,
      codec: runtime.codec,
      readOnly,
      announce: (m) => {
        ctx.announce(m);
      },
      onImportError: (filename) => deps.onImportError?.(filename),
      onImportNotSaved: (filename) => deps.onImportNotSaved?.(filename),
      insertedAnnouncement: () => t('image.insertedAnnounce'),
    };

    // --- selection helpers ------------------------------------------------------------------------------------
    function selectedItems(): { pageId: string; items: ItemRecord[] } | null {
      const sel = ctx.selection.get();
      if (sel.empty || sel.pageId === null || sel.itemIds.length === 0 || sel.hasInk) return null;
      const page = ctx.pages.page(sel.pageId);
      if (page === null) return null;
      const items: ItemRecord[] = [];
      for (const id of sel.itemIds) {
        const item = page.item(id);
        if (item === null) return null;
        items.push(item);
      }
      return { pageId: sel.pageId, items };
    }

    function soleImage(): Selected | null {
      const sel = selectedItems();
      if (sel?.items.length !== 1) return null;
      const item = sel.items[0];
      if (item?.kind !== 'image') return null;
      return { pageId: sel.pageId, item: item as Selected['item'] };
    }

    // --- crop session -----------------------------------------------------------------------------------------
    function current(): CropSessionState | null {
      return state.getSnapshot().cropping;
    }

    function setDraft(draft: NormRect, patch: Partial<CropSessionState> = {}): void {
      const session = current();
      if (session === null) return;
      state.set({ cropping: { ...session, ...patch, draft } });
      ctx.pages.invalidateBackground(session.pageId);
    }

    /** The image whose selection crop mode suspended (no selection chrome while cropping); restored on exit. */
    let suspended: { pageId: string; itemId: string } | null = null;

    function restoreSelection(): void {
      const was = suspended;
      suspended = null;
      if (was === null) return;
      if (ctx.pages.page(was.pageId)?.item(was.itemId) == null) return;
      ctx.selection.set({ empty: false, pageId: was.pageId, strokeIds: [], itemIds: [was.itemId] });
    }

    function startCrop(): boolean {
      if (readOnly() || current() !== null) return false;
      const sel = soleImage();
      if (sel === null) return false;
      const { item, pageId } = sel;
      const fullFrame = fullFrameOf(item.frame, item.crop);
      state.set({
        cropping: {
          pageId,
          itemId: item.id,
          blob: item.blob,
          fullFrame,
          draft: item.crop ?? FULL_CROP,
          initial: item.crop,
          minFraction: minCropFractions(fullFrame),
          dragging: false,
          handle: null,
        },
      });
      ctx.pages.invalidateBackground(pageId);
      suspended = { pageId, itemId: item.id };
      ctx.selection.clear();
      return true;
    }

    function closeSession(): void {
      const session = current();
      if (session === null) return;
      state.set({ cropping: null });
      ctx.pages.invalidateBackground(session.pageId);
      restoreSelection();
    }

    function commit(): void {
      const session = current();
      if (session === null) return;
      const draft = roundCrop(clampCrop(session.draft, session.minFraction));
      const unchanged =
        session.initial === null ? isFullCrop(draft) : sameCrop(session.initial, draft);
      if (unchanged || readOnly()) {
        closeSession();
        return;
      }
      const nextCrop = isFullCrop(draft) ? null : draft;
      const nextFrame = applyCropToFrame(session.fullFrame, nextCrop);
      // The selection returns first so the history entry's meta (and so Undo) keeps the image selected.
      state.set({ cropping: null });
      restoreSelection();
      const result = ctx.pages.edit(session.pageId, 'image.crop', (page) => {
        if (page.item(session.itemId) === null) return false;
        page.updateItem(session.itemId, { frame: nextFrame, crop: nextCrop });
        return true;
      });
      ctx.pages.invalidateBackground(session.pageId);
      if (result?.value === true) ctx.announce(t('image.croppedAnnounce'));
    }

    function resetCropNow(): void {
      const sel = soleImage();
      if (!sel?.item.crop || readOnly()) return;
      const frame = fullFrameOf(sel.item.frame, sel.item.crop);
      ctx.pages.edit(sel.pageId, 'image.resetCrop', (page) => {
        page.updateItem(sel.item.id, { frame, crop: null });
      });
    }

    // Leaves crop mode when the image or page goes away, or the notebook turns read-only. The selection itself is
    // suspended while cropping, so it is not consulted.
    function validateSession(): void {
      const session = current();
      if (session === null) return;
      const page = ctx.pages.page(session.pageId);
      if (!page?.item(session.itemId) || readOnly()) closeSession();
    }
    offs.push(ctx.selection.subscribe(validateSession));
    offs.push(ctx.pages.subscribe(validateSession));
    offs.push(ctx.engine.subscribe('status', validateSession));

    // --- cache changes re-render the tiles ----------------------------------------------------------------------
    offs.push(
      runtime.onChange((sha256) => {
        // Only mounted pages that hold an image with this blob (B6-fix ruling 12).
        for (const { id } of ctx.pages.list()) {
          if (ctx.pages.itemEnv(id) === null) continue;
          const holds = ctx.pages
            .page(id)
            ?.items()
            .some((i) => i.kind === 'image' && 'blob' in i && i.blob === sha256);
          if (holds === true) ctx.pages.invalidateBackground(id);
        }
        if (current() !== null) state.set({ revision: state.getSnapshot().revision + 1 });
      }),
    );

    // --- host for the item kind ---------------------------------------------------------------------------------
    const host: ImageHost = {
      croppingItemId: () => current()?.itemId ?? null,
      handleTap(itemId, at) {
        if (readOnly()) return false;
        const sel = soleImage();
        if (sel?.item.id !== itemId) {
          lastTap = null;
          return false;
        }
        const now = monotonicNow(deps.clock);
        const prev = lastTap;
        lastTap = { itemId, at: { x: at.x, y: at.y }, time: now };
        if (
          prev !== null &&
          prev.itemId === itemId &&
          now - prev.time <= INPUT_CONFIG.doubleTapWindowMs.value &&
          Math.hypot(prev.at.x - at.x, prev.at.y - at.y) <= INPUT_CONFIG.doubleTapDistancePt.value
        ) {
          lastTap = null;
          return startCrop();
        }
        return false;
      },
    };
    runtime.hosts.set(ctx.engine, host);
    const assetBytes = (sha256: string): number | null =>
      ctx.pages.notebook()?.asset(sha256)?.bytes ?? null;
    runtime.assetLookups.add(assetBytes);

    // --- controller for the UI ------------------------------------------------------------------------------------
    const controller: ImagesController = {
      state,
      listImages() {
        const pageId = ctx.pages.currentId();
        if (pageId === null) return null;
        const items = (ctx.pages.page(pageId)?.items() ?? []).filter(
          (i): i is Extract<ItemRecord, { kind: 'image' }> => i.kind === 'image',
        );
        return { pageId, items };
      },
      toClient: (pageId, at) => ctx.camera.toClient(pageId, at),
      zoom: () => ctx.camera.zoom(),
      subscribeCamera: (cb) => ctx.camera.subscribe(cb),
      bitmap() {
        const session = current();
        if (session === null) return null;
        const found = runtime.cache.lookup(session.blob);
        return found.state === 'ready' ? found.image.source : null;
      },
      beginDrag(handle) {
        const session = current();
        if (session === null) return;
        state.set({ cropping: { ...session, dragging: true, handle } });
      },
      dragTo(handle, start, dx, dy) {
        const session = current();
        if (session === null) return;
        setDraft(moveHandle(start, handle, dx, dy, session.minFraction), {
          dragging: true,
          handle,
        });
      },
      endDrag() {
        const session = current();
        if (session === null) return;
        state.set({ cropping: { ...session, dragging: false, handle: null } });
      },
      rollbackDrag(start) {
        setDraft(start, { dragging: false, handle: null });
      },
      nudge(handle, key, large) {
        const session = current();
        if (session === null) return false;
        const delta = keyDelta(key, large ? CROP_STEP_LARGE : CROP_STEP);
        if (delta === null) return false;
        setDraft(moveHandle(session.draft, handle, delta.dx, delta.dy, session.minFraction));
        return true;
      },
      step(direction) {
        const session = current();
        if (session === null) return;
        setDraft(stepCrop(session.draft, direction, CROP_STEP_LARGE, session.minFraction));
      },
      reset() {
        setDraft(FULL_CROP);
      },
      cancel: closeSession,
      commit,
      announce: (m) => {
        ctx.announce(m);
      },
    };
    offs.push(bindImages(ctx.engine, state, controller));

    // --- insert -------------------------------------------------------------------------------------------------
    function insertTarget(
      point: { x: number; y: number } | undefined,
    ): { pageId: string; at: { x: number; y: number } } | null {
      if (point !== undefined) {
        const hit = ctx.pages.pageAt(point);
        if (hit !== null) return { pageId: hit.pageId, at: hit.at };
      }
      const rect = ctx.overlay.element.getBoundingClientRect();
      const centre = ctx.pages.pageAt({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      if (centre !== null) return { pageId: centre.pageId, at: centre.at };
      const id = ctx.pages.currentId();
      const bounds = id === null ? null : ctx.pages.bounds(id);
      if (id === null || bounds === null) return null;
      return { pageId: id, at: { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 } };
    }

    async function insertFiles(
      files: readonly (Blob & { readonly name?: string })[],
      target: {
        readonly pageId: string;
        readonly at: { readonly x: number; readonly y: number };
        readonly besideItemId: string | null;
      },
    ): Promise<void> {
      const mod = await loadImageIngest();
      if (mod === null) {
        if (readOnly() || ctx.pages.bounds(target.pageId) === null) return;
        for (const file of files)
          deps.onImportNotLoaded?.(
            file.name === undefined || file.name === '' ? 'image' : file.name,
          );
        return;
      }
      await mod.insertImageFiles(insertEnv, files, target);
    }

    async function pickAndInsert(point: { x: number; y: number } | undefined): Promise<void> {
      if (readOnly()) return;
      const files = await deps.bridge.pickFiles({ accept: [...IMAGE_MIME_TYPES], multiple: true });
      if (files.length === 0) return;
      const target = insertTarget(point);
      if (target === null) return;
      await insertFiles(files, { ...target, besideItemId: null });
    }

    // --- z order ------------------------------------------------------------------------------------------------
    // z order is partitioned by kind (ADR-0002 §6): images order among images only.
    const imagesOf = (pageId: string): ItemRecord[] =>
      (ctx.pages.page(pageId)?.items() ?? []).filter((i) => i.kind === 'image');

    function zMove(direction: 'forward' | 'backward'): void {
      const sel = selectedItems();
      if (sel === null || readOnly()) return;
      const move = planZMove(imagesOf(sel.pageId), sel.items, direction);
      if (move === null) return;
      ctx.pages.edit(
        sel.pageId,
        direction === 'forward' ? 'image.bringForward' : 'image.sendBackward',
        (page) => {
          for (const [id, z] of move) page.updateItem(id, { z });
        },
      );
    }

    const allImages = (): boolean => {
      const sel = selectedItems();
      return sel?.items.every((i) => i.kind === 'image') === true;
    };
    const canMove = (direction: 'forward' | 'backward'): boolean => {
      const sel = selectedItems();
      if (sel === null || readOnly() || !sel.items.every((i) => i.kind === 'image')) return false;
      return planZMove(imagesOf(sel.pageId), sel.items, direction) !== null;
    };

    const actions: Action[] = [
      {
        id: 'image.insert',
        title: t('editor.toolImage'),
        icon: 'image-plus',
        group: 'edit',
        enabled: () => !readOnly(),
        run: (actx) => pickAndInsert(actx.point),
      },
      {
        id: 'image.crop',
        title: t('selection.crop'),
        icon: 'crop',
        group: 'edit',
        enabled: () => !readOnly() && (current() !== null || soleImage() !== null),
        run: () => {
          startCrop();
        },
      },
      {
        id: 'image.resetCrop',
        title: t('selection.resetCrop'),
        icon: 'rotate-ccw',
        group: 'edit',
        enabled: () => {
          if (readOnly()) return false;
          if (current() !== null) return true;
          const sel = soleImage();
          return sel !== null && sel.item.crop !== null;
        },
        run: () => {
          if (current() !== null) controller.reset();
          else resetCropNow();
        },
      },
      {
        id: 'image.bringForward',
        title: t('selection.bringForward'),
        icon: 'layers',
        group: 'edit',
        enabled: () => allImages() && canMove('forward'),
        run: () => {
          zMove('forward');
        },
      },
      {
        id: 'image.sendBackward',
        title: t('selection.sendBackward'),
        icon: 'layers',
        group: 'edit',
        enabled: () => allImages() && canMove('backward'),
        run: () => {
          zMove('backward');
        },
      },
    ];
    for (const action of actions) offs.push(ctx.actions.register(action));

    // --- paste ----------------------------------------------------------------------------------------------------
    offs.push(
      ctx.selection.registerPasteSource({
        id: IMAGES_PASTE_SOURCE_ID,
        // A pasted file reports the type `Files` (clipboard `types`); each file is then filtered by its own MIME.
        accepts: (types) => types.includes('Files') || acceptsImageTypes(types),
        async paste(files, target) {
          await insertFiles(files, target);
        },
      }),
    );

    // --- drag and drop (capture phase, only for accepted image files) -------------------------------------------
    const viewport = ctx.overlay.element.parentElement;
    if (viewport !== null) {
      const hasImages = (dt: DataTransfer | null): boolean => {
        if (dt === null) return false;
        return [...dt.items].some(
          (i) => i.kind === 'file' && (i.type === '' || acceptsImageTypes([i.type])),
        );
      };
      const onDragOver = (event: DragEvent): void => {
        if (!hasImages(event.dataTransfer) || readOnly()) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
      };
      const onDrop = (event: DragEvent): void => {
        const dt = event.dataTransfer;
        if (dt === null) return;
        const files = [...dt.files].filter((f) => acceptedImageMime(f) !== null);
        if (files.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        if (readOnly()) return;
        const hit = ctx.pages.pageAt({ x: event.clientX, y: event.clientY });
        if (hit === null) return;
        const box = (event.target as Element | null)?.closest('[data-item-id]') ?? null;
        const besideItemId = box?.getAttribute('data-item-id') ?? null;
        void insertFiles(files, { pageId: hit.pageId, at: hit.at, besideItemId });
      };
      viewport.addEventListener('dragover', onDragOver, true);
      viewport.addEventListener('drop', onDrop, true);
      offs.push(() => {
        viewport.removeEventListener('dragover', onDragOver, true);
        viewport.removeEventListener('drop', onDrop, true);
      });
    }

    return {
      destroy(): void {
        runtime.hosts.delete(ctx.engine);
        runtime.assetLookups.delete(assetBytes);
        for (const off of offs.reverse()) off();
      },
    };
  };
}

function sameCrop(a: NormRect, b: NormRect): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

/**
 * New `z` for the selected items so they pass their next sibling (`forward`) or previous sibling (`backward`);
 * `null` when there is no sibling to pass.
 */
export function planZMove(
  all: readonly ItemRecord[],
  selected: readonly ItemRecord[],
  direction: 'forward' | 'backward',
): Map<string, string> | null {
  const ids = new Set(selected.map((i) => i.id));
  const sorted = [...all].sort((a, b) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.id < b.id ? -1 : 1));
  const first = sorted.findIndex((i) => ids.has(i.id));
  let last = -1;
  sorted.forEach((i, index) => {
    if (ids.has(i.id)) last = index;
  });
  if (first < 0) return null;
  const result = new Map<string, string>();
  const ordered = sorted.filter((i) => ids.has(i.id));
  if (direction === 'forward') {
    const sibling = sorted.slice(last + 1).find((i) => !ids.has(i.id));
    if (sibling === undefined) return null;
    const after = sorted.slice(sorted.indexOf(sibling) + 1).find((i) => !ids.has(i.id));
    let prev: string | null = sibling.z;
    for (const item of ordered) {
      prev = orderBetween(prev, after?.z ?? null);
      result.set(item.id, prev);
    }
  } else {
    const sibling = [...sorted.slice(0, first)].reverse().find((i) => !ids.has(i.id));
    if (sibling === undefined) return null;
    const before = [...sorted.slice(0, sorted.indexOf(sibling))]
      .reverse()
      .find((i) => !ids.has(i.id));
    let prev: string | null = before?.z ?? null;
    for (const item of ordered) {
      prev = orderBetween(prev, sibling.z);
      result.set(item.id, prev);
    }
  }
  return result;
}
