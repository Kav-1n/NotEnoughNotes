/**
 * Internal clipboard, duplicate and the system clipboard bridge (B3s item 8, C1 rules 1 to 8).
 * The clipboard is module-level so it survives editor remounts and notebook switches within the tab.
 */
import { bakeTransform, canRender, decodeStroke, encodeStroke, type StrokeData } from '@/ink';
import type { Point, Rect } from '@/lib/pure/geometry';
import type { CreateItemInput, ItemRecord } from '@/model';
import type { ItemKind, PasteSource } from '../types';
import { cloneRecordInput } from './clone';
import { PASTE_OFFSET_PT } from './constants';
import type { SelectionController } from './state';
import type { SelectionStrings } from './strings';
import type { SelectionEnv } from './index';

interface ClipItem {
  readonly kind: string;
  /** JSON-clonable record with its frame relative to the clip bounds. */
  readonly record: ItemRecord;
  readonly blobRefs: readonly string[];
  readonly payload?: unknown;
}

/** The internal clipboard (item 8). `pastes` counts pastes for the offset rule and is the only mutable field. */
interface Clip {
  readonly version: 1;
  readonly clipId: string;
  readonly copiedAt: number;
  readonly sourceNotebookId: string;
  readonly sourcePageId: string;
  /** Page-pt bounds of the selection at copy time. */
  readonly bounds: Rect;
  /** Strokes translated so `bounds` starts at (0, 0). */
  readonly strokes: readonly StrokeData[];
  readonly items: readonly ClipItem[];
  pastes: number;
}

export const CLIP_MARKER_PATTERN = /data-nen-clip="([A-Za-z0-9_-]{8,64})"/;
export const DEDUPE_WINDOW_MS = 500;

let clip: Clip | null = null;
let fresh = false;
const stamps: Record<
  'copy' | 'cut' | 'paste',
  { at: number; origin: 'keyboard' | 'native' } | null
> = {
  copy: null,
  cut: null,
  paste: null,
};

export function resetClipboard(): void {
  clip = null;
  fresh = false;
  stamps.copy = null;
  stamps.cut = null;
  stamps.paste = null;
}

export function clipboardHasContent(): boolean {
  return clip !== null;
}

export function clipboardIsFresh(): boolean {
  return clip !== null && fresh;
}

export function currentClipId(): string | null {
  return clip?.clipId ?? null;
}

export function markClipboardStale(): void {
  fresh = false;
}

export function clipMarker(clipId: string): string {
  return `<span data-nen-clip="${clipId}"></span>`;
}

export function findClipMarker(html: string): string | null {
  return CLIP_MARKER_PATTERN.exec(html)?.[1] ?? null;
}

function newClipId(env: SelectionEnv): string {
  return env.ids.newId();
}

/** True when a native event and a keymap action of the same kind (the other origin) landed within 500 ms. */
export function isDuplicate(
  kind: 'copy' | 'cut' | 'paste',
  origin: 'keyboard' | 'native',
  now: number,
): boolean {
  const prev = stamps[kind];
  stamps[kind] = { at: now, origin };
  return prev !== null && prev.origin !== origin && now - prev.at < DEDUPE_WINDOW_MS;
}

/** True when a native event of `kind` was stamped at or after `since` (the keyboard paste waits for it). */
export function nativeSeen(kind: 'copy' | 'cut' | 'paste', since: number): boolean {
  const s = stamps[kind];
  return s !== null && s.origin === 'native' && s.at >= since;
}

function decode(bytes: Uint8Array | null): StrokeData | null {
  if (bytes === null) {
    return null;
  }
  const r = decodeStroke(bytes);
  return r.ok ? r.stroke : null;
}

function notebookIdOf(env: SelectionEnv, pageId: string): string {
  return env.pages.itemEnv(pageId)?.notebookId ?? '';
}

/** Reads the selection into a clip (`ItemKind.capture?` runs here, before any delete). */
function capture(env: SelectionEnv, ctrl: SelectionController): Clip | null {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null || sel.bounds === null) {
    return null;
  }
  const page = env.pages.page(sel.pageId);
  if (page === null) {
    return null;
  }
  const { bounds } = sel;
  const strokes: StrokeData[] = [];
  for (const id of sel.strokeIds) {
    const s = decode(page.stroke(id));
    if (s !== null && canRender(s)) {
      strokes.push(bakeTransform(s, translate(-bounds.x, -bounds.y)));
    }
  }
  const items: ClipItem[] = [];
  for (const id of sel.itemIds) {
    const record = page.item(id);
    if (record !== null) {
      const kind = env.items.get(record.kind);
      const payload = kind?.capture?.(record, page);
      items.push({
        kind: record.kind,
        record: {
          ...record,
          frame: { ...record.frame, x: record.frame.x - bounds.x, y: record.frame.y - bounds.y },
        },
        blobRefs: 'blob' in record && typeof record.blob === 'string' ? [record.blob] : [],
        ...(payload === undefined ? {} : { payload }),
      });
    }
  }
  if (strokes.length + items.length === 0) {
    return null;
  }
  return {
    version: 1,
    clipId: newClipId(env),
    copiedAt: env.clock.now(),
    sourceNotebookId: notebookIdOf(env, sel.pageId),
    sourcePageId: sel.pageId,
    bounds,
    strokes,
    items,
    pastes: 0,
  };
}

type ClipboardItemLike = new (items: Record<string, Blob | Promise<Blob>>) => unknown;

/** Writes the PNG and the marker in the same user gesture. A failed write stays silent (internal copy is never lost). */
function writeSystemClipboard(env: SelectionEnv, ids: readonly string[], clipId: string): void {
  const doc = env.overlay.element.ownerDocument;
  const nav = doc.defaultView?.navigator;
  const Ctor = (doc.defaultView as unknown as { ClipboardItem?: ClipboardItemLike } | null)
    ?.ClipboardItem;
  if (nav === undefined || Ctor === undefined || typeof nav.clipboard.write !== 'function') {
    return;
  }
  try {
    const png = env.renderSelection(ids, 2);
    const item = new Ctor({
      'image/png': png,
      'text/html': new Blob([clipMarker(clipId)], { type: 'text/html' }),
    }) as ClipboardItem;
    nav.clipboard.write([item]).catch(() => undefined);
    png.catch(() => undefined);
  } catch {
    // silent by ruling: the internal clipboard already holds the copy.
  }
}

export interface CopyOptions {
  readonly cut?: boolean;
  readonly event?: ClipboardEvent | null;
  readonly strings: SelectionStrings;
  readonly announce: (message: string) => void;
}

/** Copies (or cuts) the selection. Returns false without a selection. */
export function copySelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  o: CopyOptions,
): boolean {
  const next = capture(env, ctrl);
  if (next === null) {
    return false;
  }
  const sel = ctrl.api.get();
  if (o.cut === true && (env.status.readOnly() || env.history.busy)) {
    return false;
  }
  clip = next;
  fresh = true;
  const marker = clipMarker(next.clipId);
  if (o.event?.clipboardData) {
    o.event.preventDefault();
    o.event.clipboardData.setData('text/html', marker);
  }
  writeSystemClipboard(env, [...sel.strokeIds, ...sel.itemIds], next.clipId);
  if (o.cut === true && sel.pageId !== null) {
    const res = env.pages.edit(sel.pageId, o.strings.cutLabel, (page) => {
      for (const id of sel.strokeIds) {
        page.deleteStroke(id);
      }
      for (const id of sel.itemIds) {
        page.deleteItem(id);
      }
      return true;
    });
    if (res !== null) {
      ctrl.api.clear();
    }
  }
  return true;
}

export interface PasteResult {
  readonly strokeIds: readonly string[];
  readonly itemIds: readonly string[];
  readonly skipped: number;
}

function translate(
  x: number,
  y: number,
): readonly [number, number, number, number, number, number] {
  return [1, 0, 0, 1, x, y];
}

/** Where a paste lands: `anchor` is a page point on the target (the menu or tap point); `viewportAt` is the viewport centre as a page point on the target, when it lies on it. */
export interface Placement {
  readonly anchor: Point | null;
  readonly viewportAt: Point | null;
  /** Explicit unclamped page-pt delta from `source.bounds` (C8 Option-drag duplicate). */
  readonly delta?: Point | null;
}

/**
 * The translation that moves the clip (stored at the origin) to its place on `pageId` (ruling 4): centred on the
 * anchor; else offset from the source position on the source page; else centred in the viewport (the page centre
 * when the viewport is elsewhere); then clamped into the page. Content larger than the page aligns to (0, 0).
 */
function placeClip(env: SelectionEnv, source: Clip, pageId: string, place: Placement): Point {
  if (place.delta !== undefined && place.delta !== null) {
    return { x: source.bounds.x + place.delta.x, y: source.bounds.y + place.delta.y };
  }
  const { w, h } = source.bounds;
  let x: number;
  let y: number;
  const page = env.pages.bounds(pageId);
  if (place.anchor !== null) {
    x = place.anchor.x - w / 2;
    y = place.anchor.y - h / 2;
  } else if (pageId === source.sourcePageId) {
    x = source.bounds.x + PASTE_OFFSET_PT * (source.pastes + 1);
    y = source.bounds.y + PASTE_OFFSET_PT * (source.pastes + 1);
  } else {
    const centre = place.viewportAt ?? {
      x: (page?.w ?? w) / 2,
      y: (page?.h ?? h) / 2,
    };
    x = centre.x - w / 2;
    y = centre.y - h / 2;
  }
  if (page !== null) {
    x = w >= page.w ? 0 : Math.min(Math.max(x, 0), page.w - w);
    y = h >= page.h ? 0 : Math.min(Math.max(y, 0), page.h - h);
  }
  return { x, y };
}

/**
 * Pastes `source` onto `pageId`. Every `prepareClone` is awaited first; then ONE synchronous run writes everything.
 * Any rejection aborts the paste with nothing written.
 */
async function pasteClip(
  env: SelectionEnv,
  ctrl: SelectionController,
  source: Clip,
  pageId: string,
  label: string,
  place: Placement,
  strings: SelectionStrings,
  announce: (message: string) => void,
): Promise<PasteResult | null> {
  const notebookId = notebookIdOf(env, pageId);
  const sameNotebook = notebookId === source.sourceNotebookId;
  const nb = env.pages.notebook();
  const startHistoryTop = env.history.top;
  const startPageId = typeof env.pages.currentId === 'function' ? env.pages.currentId() : pageId;
  const isOptionDrag = place.delta !== undefined && place.delta !== null;
  const { x: dx, y: dy } = placeClip(env, source, pageId, place);
  let skipped = 0;
  const inputs: CreateItemInput[] = [];
  try {
    for (const entry of source.items) {
      const kind: ItemKind | undefined = env.items.get(entry.record.kind);
      let input: CreateItemInput | null = null;
      if (kind?.prepareClone !== undefined && nb !== null) {
        input = await kind.prepareClone(entry.record, {
          notebookId,
          registerAsset: (i, o) => nb.registerAsset(i, o),
          payload: entry.payload,
        });
      } else if (sameNotebook) {
        input = cloneRecordInput(entry.record);
      }
      if (input === null) {
        skipped += 1;
      } else {
        inputs.push(input);
      }
    }
  } catch {
    announce(strings.pasteFailed);
    return null;
  }
  const currentPageId = typeof env.pages.currentId === 'function' ? env.pages.currentId() : pageId;
  const historyChanged = env.history.top !== startHistoryTop;
  const pageChanged = currentPageId !== startPageId;
  const selectionCleared =
    isOptionDrag && (ctrl.api.get().empty || ctrl.api.get().pageId !== pageId);
  if (
    env.status.readOnly() ||
    env.history.busy ||
    historyChanged ||
    pageChanged ||
    selectionCleared
  ) {
    announce(strings.pasteFailed);
    return null;
  }
  const strokeIds: string[] = [];
  const itemIds: string[] = [];
  const res = env.pages.edit(pageId, label, (page) => {
    for (const s of source.strokes) {
      const id = env.ids.newId();
      const moved = bakeTransform({ ...s, createdAt: env.hlc.now() }, translate(dx, dy));
      page.setStroke(id, encodeStroke(moved));
      strokeIds.push(id);
    }
    for (const input of inputs) {
      const rec = page.createItem({
        ...input,
        id: env.ids.newId(),
        createdAt: env.hlc.now(),
        frame: { ...input.frame, x: input.frame.x + dx, y: input.frame.y + dy },
      });
      itemIds.push(rec.id);
    }
    return true;
  });
  if (res === null) {
    announce(strings.pasteFailed);
    return null;
  }
  source.pastes += 1;
  ctrl.api.set({ empty: strokeIds.length + itemIds.length === 0, pageId, strokeIds, itemIds });
  if (skipped > 0) {
    announce(strings.pasteSkipped);
  }
  return { strokeIds, itemIds, skipped };
}

export function pasteInternal(
  env: SelectionEnv,
  ctrl: SelectionController,
  o: {
    readonly pageId: string;
    readonly place: Placement;
    readonly strings: SelectionStrings;
    readonly announce: (m: string) => void;
  },
): Promise<PasteResult | null> {
  if (clip === null || env.status.readOnly() || env.history.busy) {
    return Promise.resolve(null);
  }
  return pasteClip(env, ctrl, clip, o.pageId, o.strings.pasteLabel, o.place, o.strings, o.announce);
}

/** Duplicate: capture the selection and paste it at an offset on its own page; the clipboard is untouched. */
export async function duplicateSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  strings: SelectionStrings,
  announce: (m: string) => void,
): Promise<boolean> {
  const sel = ctrl.api.get();
  const snapshot = capture(env, ctrl);
  if (snapshot === null || sel.pageId === null || env.status.readOnly() || env.history.busy) {
    return false;
  }
  const res = await pasteClip(
    env,
    ctrl,
    snapshot,
    sel.pageId,
    strings.duplicateLabel,
    { anchor: null, viewportAt: null },
    strings,
    announce,
  );
  return res !== null;
}

/** Duplicates the active selection at unclamped page-pt delta `(dx, dy)` in one history step (C8 Option-drag). */
export async function duplicateSelectionAtDelta(
  env: SelectionEnv,
  ctrl: SelectionController,
  dx: number,
  dy: number,
  strings: SelectionStrings,
  announce: (m: string) => void,
  label?: string,
): Promise<PasteResult | null> {
  const sel = ctrl.api.get();
  const snapshot = capture(env, ctrl);
  if (snapshot === null || sel.pageId === null || env.status.readOnly() || env.history.busy) {
    return null;
  }
  return pasteClip(
    env,
    ctrl,
    snapshot,
    sel.pageId,
    label ?? strings.duplicateLabel,
    { anchor: null, viewportAt: null, delta: { x: dx, y: dy } },
    strings,
    announce,
  );
}

export interface PasteData {
  /** `text/html` payload when present. */
  readonly html: string | null;
  readonly files: readonly Blob[];
  readonly types: readonly string[];
}

export interface PasteCtx {
  readonly pageId: string;
  readonly anchor: Point | null;
  /** The viewport centre as a page point on `pageId`, when it lies on that page. */
  readonly viewportAt: Point | null;
  /** Page point of the viewport centre or `ctx.point` (what a paste source places at). */
  readonly sourceAt: Point;
  readonly sources: readonly PasteSource[];
  readonly strings: SelectionStrings;
  readonly announce: (message: string) => void;
  /** The B5 box the paste landed in, when any (rule 6). */
  readonly besideItemId?: string | null;
}

/** Paste order 1–5 (C1 rule 4). `data === null` means no clipboard data could be read. */
export async function pasteWithData(
  env: SelectionEnv,
  ctrl: SelectionController,
  data: PasteData | null,
  p: PasteCtx,
): Promise<'internal' | 'source' | 'nothing'> {
  const internal = (): Promise<PasteResult | null> =>
    pasteInternal(env, ctrl, {
      pageId: p.pageId,
      place: { anchor: p.anchor, viewportAt: p.viewportAt },
      strings: p.strings,
      announce: p.announce,
    });
  const inBox = p.besideItemId !== undefined && p.besideItemId !== null;
  // 1. A fresh internal copy.
  if (clipboardIsFresh()) {
    await internal();
    return 'internal';
  }
  // 2. The marker names our clip.
  if (data?.html !== null && data?.html !== undefined) {
    const id = findClipMarker(data.html);
    if (id !== null && id === currentClipId()) {
      await internal();
      return 'internal';
    }
  }
  // 3. A file a registered paste source accepts.
  if (data !== null) {
    for (const source of p.sources) {
      if (source.accepts(data.types)) {
        const files = data.files.filter((f) => source.accepts([f.type]));
        if (files.length > 0) {
          await source.paste(files, {
            pageId: p.pageId,
            at: p.sourceAt,
            besideItemId: p.besideItemId ?? null,
          });
          return 'source';
        }
      }
    }
  }
  // 4 and 5 do not apply inside a box.
  if (inBox) {
    return 'nothing';
  }
  if (clipboardHasContent()) {
    await internal();
    return 'internal';
  }
  p.announce(p.strings.nothingToPaste);
  return 'nothing';
}
