import * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';
import { invariant } from '@/lib/pure/assert';
import { assertWritable, type IdDiff, type ModelContext } from './context';
import { type DocId, isDocId, pageDocId } from './docId';
import { compareHlc, type Hlc, type HlcTimestamp, isHlc } from './hlc';
import { CURRENT_SCHEMA } from './migrations';
import { compareOrderAndId, isValidOrderKey, orderBetween } from './order';
import { LOCAL_ORIGIN, type OriginKind, SYSTEM_ORIGIN, type WriteOrigin } from './origins';
import { TRASH_RETENTION_MS } from './trash';
import {
  getTransactionChangedKeys,
  getYTypeParent,
  hasTransactionChanged,
  isPlainObject,
  iterTransactionChanged,
  readBoolean,
  readFiniteNumber,
  readNonNegativeInt,
  readObservedHlc,
  readOptionalString,
  readPositiveFiniteNumber,
  readString,
  setMapFieldIfChanged,
} from './yHelpers';

export interface PageMeta {
  readonly schema: number;
  readonly pageId: string;
  readonly notebookId: string;
}

export interface EnsurePageMetaInit {
  readonly pageId?: string;
  readonly notebookId: string;
}

export interface ItemFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

export interface NormRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PixelSize {
  readonly w: number;
  readonly h: number;
}

export interface ItemTombstone {
  readonly at: HlcTimestamp;
  readonly seen: Readonly<Record<string, HlcTimestamp>>;
}

export interface BaseItemRecord {
  readonly id: string;
  readonly kind: string;
  readonly frame: ItemFrame;
  readonly z: string;
  readonly createdAt: HlcTimestamp;
  readonly edits: Readonly<Record<string, HlcTimestamp>>;
  readonly deleted?: ItemTombstone | undefined;
  readonly unknownFields?: Readonly<Record<string, unknown>> | undefined;
}

export interface ImageItemRecord extends BaseItemRecord {
  readonly kind: 'image';
  readonly blob: string;
  readonly crop: NormRect | null;
  readonly px: PixelSize;
  readonly mime: string;
  readonly alt?: string | undefined;
}

export interface TextItemRecord extends BaseItemRecord {
  readonly kind: 'text';
  readonly style: unknown;
  readonly autoWidth: boolean;
}

export interface UnknownItemRecord extends BaseItemRecord {
  readonly kind: string;
}

export type ItemRecord = ImageItemRecord | TextItemRecord | UnknownItemRecord;

export interface CreateImageItemInput {
  readonly id?: string;
  readonly kind: 'image';
  readonly frame: ItemFrame;
  readonly z?: string;
  readonly createdAt?: HlcTimestamp;
  readonly blob: string;
  readonly crop?: NormRect | null;
  readonly px: PixelSize;
  readonly mime: string;
  readonly alt?: string;
  readonly extra?: Readonly<Record<string, unknown>>;
}

export class IntegratedFragmentError extends Error {
  constructor(
    message = 'CreateTextItemInput.content must be a preliminary Y.XmlFragment (fragment.doc === null).',
  ) {
    super(message);
    this.name = 'IntegratedFragmentError';
  }
}

export interface CreateTextItemInput {
  readonly id?: string;
  readonly kind: 'text';
  readonly frame: ItemFrame;
  readonly z?: string;
  readonly createdAt?: HlcTimestamp;
  readonly content?: Y.XmlFragment;
  readonly style?: unknown;
  readonly autoWidth?: boolean;
  readonly extra?: Readonly<Record<string, unknown>>;
}

export interface CreateUnknownItemInput {
  readonly id?: string;
  readonly kind: string;
  readonly frame: ItemFrame;
  readonly z?: string;
  readonly createdAt?: HlcTimestamp;
  readonly extra?: Readonly<Record<string, unknown>>;
}

export type CreateItemInput = CreateImageItemInput | CreateTextItemInput | CreateUnknownItemInput;

export interface ItemPatch {
  readonly frame?: ItemFrame;
  readonly z?: string;
  readonly crop?: NormRect | null;
  readonly px?: PixelSize;
  readonly mime?: string;
  readonly alt?: string | undefined;
  readonly style?: unknown;
  readonly autoWidth?: boolean;
  readonly extra?: Readonly<Record<string, unknown>>;
}

export interface PageChange {
  readonly metaChanged: boolean;
  readonly strokes: IdDiff;
  readonly items: IdDiff;
  readonly origin: OriginKind;
}

export interface PageAccessor {
  meta(): PageMeta | null;
  ensureMeta(init: EnsurePageMetaInit, origin?: WriteOrigin): PageMeta;
  stroke(strokeId: string): Uint8Array | null;
  strokeIds(): string[];
  setStroke(strokeId: string, bytes: Uint8Array, origin?: WriteOrigin): void;
  deleteStroke(strokeId: string, origin?: WriteOrigin): void;
  item(itemId: string): ItemRecord | null;
  items(): ItemRecord[];
  createItem(input: CreateItemInput, origin?: WriteOrigin): ItemRecord;
  updateItem(itemId: string, patch: ItemPatch, origin?: WriteOrigin): ItemRecord | null;
  markEdited(itemId: string, origin?: WriteOrigin): void;
  deleteItem(itemId: string, origin?: WriteOrigin): void;
  isDeleted(itemId: string): boolean;
  textFragment(itemId: string): Y.XmlFragment | null;
  observe(cb: (change: PageChange) => void): Unsubscribe;
}

const KNOWN_ITEM_KEYS = new Set<string>([
  'kind',
  'frame',
  'z',
  'createdAt',
  'edits',
  'deleted',
  'blob',
  'crop',
  'px',
  'mime',
  'alt',
  'content',
  'style',
  'autoWidth',
]);

const DEFAULT_FRAME: ItemFrame = { x: 0, y: 0, w: 100, h: 100, rot: 0 };

function readFrame(raw: unknown): ItemFrame {
  if (!isPlainObject(raw)) {
    return DEFAULT_FRAME;
  }
  return {
    x: readFiniteNumber(raw.x, 0),
    y: readFiniteNumber(raw.y, 0),
    w: readPositiveFiniteNumber(raw.w, 100),
    h: readPositiveFiniteNumber(raw.h, 100),
    rot: readFiniteNumber(raw.rot, 0),
  };
}

function readNormRect(raw: unknown): NormRect | null {
  if (raw === null || raw === undefined || !isPlainObject(raw)) {
    return null;
  }
  return {
    x: Math.max(0, Math.min(1, readFiniteNumber(raw.x, 0))),
    y: Math.max(0, Math.min(1, readFiniteNumber(raw.y, 0))),
    w: Math.max(0, Math.min(1, readFiniteNumber(raw.w, 1))),
    h: Math.max(0, Math.min(1, readFiniteNumber(raw.h, 1))),
  };
}

function readPixelSize(raw: unknown): PixelSize {
  if (!isPlainObject(raw)) {
    return { w: 1, h: 1 };
  }
  return {
    w: readPositiveFiniteNumber(raw.w, 1),
    h: readPositiveFiniteNumber(raw.h, 1),
  };
}

function readEditsMap(raw: unknown, hlc?: Hlc): Record<string, HlcTimestamp> {
  const out: Record<string, HlcTimestamp> = {};
  if (raw instanceof Y.Map) {
    raw.forEach((ts, devId) => {
      if (isHlc(ts)) {
        hlc?.observe(ts);
        out[devId] = { ms: ts.ms, counter: ts.counter };
      }
    });
  } else if (isPlainObject(raw)) {
    for (const [devId, ts] of Object.entries(raw)) {
      if (isHlc(ts)) {
        hlc?.observe(ts);
        out[devId] = { ms: ts.ms, counter: ts.counter };
      }
    }
  }
  return out;
}

function readTombstone(raw: unknown, hlc?: Hlc): ItemTombstone | undefined {
  if (!isPlainObject(raw) || !isHlc(raw.at) || !isPlainObject(raw.seen)) {
    return undefined;
  }
  hlc?.observe(raw.at);
  const seen: Record<string, HlcTimestamp> = {};
  for (const [devId, ts] of Object.entries(raw.seen)) {
    if (isHlc(ts)) {
      hlc?.observe(ts);
      seen[devId] = { ms: ts.ms, counter: ts.counter };
    }
  }
  return {
    at: { ms: raw.at.ms, counter: raw.at.counter },
    seen,
  };
}

/**
 * Causal tombstone check (ADR-0003 §2 A4 F3):
 * An item is deleted iff `deleted` exists and `compareHlc(deleted.seen[dev], ts) >= 0`
 * for every `[dev, ts]` in `edits` (a missing `seen[dev]` is older than any timestamp).
 */
export function isItemCausallyDeleted(
  deleted: ItemTombstone | undefined,
  edits: Readonly<Record<string, HlcTimestamp>>,
): boolean {
  if (deleted === undefined) {
    return false;
  }
  for (const [devId, editTs] of Object.entries(edits)) {
    const seenTs = deleted.seen[devId];
    if (seenTs === undefined || compareHlc(seenTs, editTs) < 0) {
      return false;
    }
  }
  return true;
}

/**
 * Hard-deletes causally deleted item tombstones whose `deleted.at.ms` is more than 30 days
 * older than `nowMs` (and non-future per A4 F13) in one transaction (ADR-0003 §2, B2 §2 & §5).
 * Callers (`DocStore`) ensure the page has no pending/unuploaded local ops before calling.
 */
export function sweepDeletedItems(
  doc: Y.Doc,
  nowMs: number,
  origin: WriteOrigin = SYSTEM_ORIGIN,
): string[] {
  if (!Number.isFinite(nowMs)) {
    return [];
  }
  const itemsMap = doc.getMap<unknown>('items');
  const toDelete: string[] = [];

  itemsMap.forEach((raw, itemId) => {
    if (!(raw instanceof Y.Map)) {
      return;
    }
    const m = raw as Y.Map<unknown>;
    const edits = readEditsMap(m.get('edits'));
    const deleted = readTombstone(m.get('deleted'));
    if (
      deleted !== undefined &&
      isItemCausallyDeleted(deleted, edits) &&
      deleted.at.ms <= nowMs &&
      nowMs - deleted.at.ms > TRASH_RETENTION_MS
    ) {
      toDelete.push(itemId);
    }
  });

  if (toDelete.length === 0) {
    return [];
  }

  doc.transact(() => {
    for (const itemId of toDelete) {
      itemsMap.delete(itemId);
    }
  }, origin);

  return toDelete;
}

const docEditStampers = new WeakMap<Y.Doc, Set<string>>();

function ensureEditStamperInstalled(
  doc: Y.Doc,
  itemsMap: Y.Map<unknown>,
  ctx: ModelContext,
  resolveDocId: () => DocId,
): void {
  let installedForDevices = docEditStampers.get(doc);
  if (installedForDevices === undefined) {
    installedForDevices = new Set<string>();
    docEditStampers.set(doc, installedForDevices);
  }
  if (installedForDevices.has(ctx.deviceId)) {
    return;
  }
  installedForDevices.add(ctx.deviceId);

  const onAfterTransaction = (tr: Y.Transaction): void => {
    const isUndoOrLocal =
      tr.origin instanceof Y.UndoManager ||
      (tr.origin !== 'system' &&
        tr.origin !== 'seed' &&
        tr.origin !== 'remote' &&
        tr.origin !== 'tab' &&
        tr.origin !== 'load' &&
        tr.origin !== 'audio' &&
        !ctx.origins.isTextOrigin(tr.origin));

    if (!isUndoOrLocal || ctx.isReadOnly(resolveDocId())) {
      return;
    }

    const newlyAddedIds = new Set<string>();
    const rootChangedKeys = getTransactionChangedKeys(tr, itemsMap);
    if (rootChangedKeys !== undefined) {
      for (const k of rootChangedKeys) {
        if (typeof k === 'string') {
          const itemStruct = itemsMap._map.get(k);
          if (
            itemStruct !== undefined &&
            !itemStruct.deleted &&
            (tr.beforeState.get(itemStruct.id.client) ?? 0) <= itemStruct.id.clock
          ) {
            newlyAddedIds.add(k);
          }
        }
      }
    }

    const touchedMaps: Y.Map<unknown>[] = [];
    for (const [changedType, changedKeys] of iterTransactionChanged(tr)) {
      if (
        changedType instanceof Y.Map &&
        changedType.parent === itemsMap &&
        (changedKeys.has('frame') || changedKeys.has('style') || changedKeys.has('crop'))
      ) {
        let isNewlyCreated = false;
        if (newlyAddedIds.size > 0) {
          for (const addedId of newlyAddedIds) {
            if (itemsMap.get(addedId) === changedType) {
              isNewlyCreated = true;
              break;
            }
          }
        }
        if (!isNewlyCreated) {
          touchedMaps.push(changedType as Y.Map<unknown>);
        }
      }
    }

    if (touchedMaps.length === 0) {
      return;
    }

    // Separate `'system'` transaction so `Y.UndoManager` never tracks or lowers `edits[deviceId]`.
    doc.transact(() => {
      for (const itemMap of touchedMaps) {
        let edits = itemMap.get('edits');
        if (!(edits instanceof Y.Map)) {
          edits = new Y.Map<unknown>();
          itemMap.set('edits', edits);
        }
        (edits as Y.Map<unknown>).set(ctx.deviceId, ctx.hlc.now());
      }
    }, SYSTEM_ORIGIN);
  };

  doc.on('afterTransaction', onAfterTransaction);
}

export function pageOf(doc: Y.Doc, ctx: ModelContext): PageAccessor {
  const metaMap = doc.getMap<unknown>('meta');
  const strokesMap = doc.getMap<unknown>('strokes');
  const itemsMap = doc.getMap<unknown>('items');

  function resolveDocId(): DocId {
    if (isDocId(doc.guid) && doc.guid.startsWith('pg:')) {
      return doc.guid;
    }
    const metaPageId = metaMap.get('pageId');
    if (typeof metaPageId === 'string' && metaPageId.length > 0) {
      return pageDocId(metaPageId);
    }
    return 'pg:unknown';
  }

  function resolvePageIdFromGuid(): string {
    if (doc.guid.startsWith('pg:') && doc.guid.length > 3) {
      return doc.guid.slice(3);
    }
    const metaPageId = metaMap.get('pageId');
    return typeof metaPageId === 'string' ? metaPageId : '';
  }

  ensureEditStamperInstalled(doc, itemsMap, ctx, resolveDocId);

  function readItemFromMap(
    id: string,
    raw: unknown,
  ): { record: ItemRecord; deleted: boolean } | null {
    if (!(raw instanceof Y.Map)) {
      return null;
    }
    const m = raw as Y.Map<unknown>;
    const kind = readString(m.get('kind'), 'unknown');
    const frame = readFrame(m.get('frame'));
    const zRaw = m.get('z');
    const z = isValidOrderKey(zRaw) ? zRaw : 'a0';
    const createdAt = readObservedHlc(m.get('createdAt'), ctx.hlc);
    const edits = readEditsMap(m.get('edits'), ctx.hlc);
    const deleted = readTombstone(m.get('deleted'), ctx.hlc);
    const causallyDeleted = isItemCausallyDeleted(deleted, edits);

    const unknownFields: Record<string, unknown> = {};
    m.forEach((v, k) => {
      if (!KNOWN_ITEM_KEYS.has(k)) {
        unknownFields[k] = v;
      }
    });

    const base: BaseItemRecord = {
      id,
      kind,
      frame,
      z,
      createdAt,
      edits,
      ...(deleted !== undefined ? { deleted } : {}),
      ...(Object.keys(unknownFields).length > 0 ? { unknownFields } : {}),
    };

    if (kind === 'image') {
      const alt = readOptionalString(m.get('alt'));
      const imgRecord: ImageItemRecord = {
        ...base,
        kind: 'image',
        blob: readString(m.get('blob'), ''),
        crop: readNormRect(m.get('crop')),
        px: readPixelSize(m.get('px')),
        mime: readString(m.get('mime'), 'image/png'),
        ...(alt !== undefined ? { alt } : {}),
      };
      return { record: imgRecord, deleted: causallyDeleted };
    }

    if (kind === 'text') {
      const txtRecord: TextItemRecord = {
        ...base,
        kind: 'text',
        style: m.has('style') ? m.get('style') : null,
        autoWidth: readBoolean(m.get('autoWidth'), false),
      };
      return { record: txtRecord, deleted: causallyDeleted };
    }

    return {
      record: base,
      deleted: causallyDeleted,
    };
  }

  function isMapItemVisible(raw: unknown): boolean {
    if (!(raw instanceof Y.Map)) {
      return false;
    }
    const m = raw as Y.Map<unknown>;
    const edits = readEditsMap(m.get('edits'));
    const deleted = readTombstone(m.get('deleted'));
    return !isItemCausallyDeleted(deleted, edits);
  }

  return {
    meta(): PageMeta | null {
      if (metaMap.size === 0) {
        return null;
      }
      return {
        schema: readNonNegativeInt(metaMap.get('schema'), CURRENT_SCHEMA.pg) || CURRENT_SCHEMA.pg,
        pageId: readString(metaMap.get('pageId'), resolvePageIdFromGuid()),
        notebookId: readString(metaMap.get('notebookId'), ''),
      };
    },

    ensureMeta(init: EnsurePageMetaInit, origin: WriteOrigin = LOCAL_ORIGIN): PageMeta {
      const desiredPageId = init.pageId ?? resolvePageIdFromGuid();
      const needsWrite =
        !metaMap.has('schema') || !metaMap.has('pageId') || !metaMap.has('notebookId');
      if (needsWrite) {
        assertWritable(ctx, resolveDocId());
        doc.transact(() => {
          if (!metaMap.has('schema')) {
            metaMap.set('schema', CURRENT_SCHEMA.pg);
          }
          if (!metaMap.has('pageId')) {
            metaMap.set('pageId', desiredPageId);
          }
          if (!metaMap.has('notebookId')) {
            metaMap.set('notebookId', init.notebookId);
          }
        }, origin);
      }
      const meta = this.meta();
      invariant(meta !== null, 'Page meta must exist after ensureMeta');
      return meta;
    },

    stroke(strokeId: string): Uint8Array | null {
      const raw = strokesMap.get(strokeId);
      return raw instanceof Uint8Array ? raw : null;
    },

    strokeIds(): string[] {
      const ids: string[] = [];
      strokesMap.forEach((raw, id) => {
        if (raw instanceof Uint8Array) {
          ids.push(id);
        }
      });
      return ids;
    },

    setStroke(strokeId: string, bytes: Uint8Array, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const copy = new Uint8Array(bytes);
      const existing = strokesMap.get(strokeId);
      if (existing instanceof Uint8Array && existing.byteLength === copy.byteLength) {
        let same = true;
        for (let i = 0; i < copy.byteLength; i++) {
          if (existing[i] !== copy[i]) {
            same = false;
            break;
          }
        }
        if (same) {
          return;
        }
      }
      doc.transact(() => {
        strokesMap.set(strokeId, copy);
      }, origin);
    },

    deleteStroke(strokeId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      if (!strokesMap.has(strokeId)) {
        return;
      }
      doc.transact(() => {
        strokesMap.delete(strokeId);
      }, origin);
    },

    item(itemId: string): ItemRecord | null {
      const parsed = readItemFromMap(itemId, itemsMap.get(itemId));
      if (parsed === null || parsed.deleted) {
        return null;
      }
      return parsed.record;
    },

    items(): ItemRecord[] {
      const visible: ItemRecord[] = [];
      itemsMap.forEach((raw, id) => {
        const parsed = readItemFromMap(id, raw);
        if (parsed !== null && !parsed.deleted) {
          visible.push(parsed.record);
        }
      });
      visible.sort((a, b) => compareOrderAndId(a.z, a.id, b.z, b.id));
      return visible;
    },

    createItem(input: CreateItemInput, origin: WriteOrigin = LOCAL_ORIGIN): ItemRecord {
      assertWritable(ctx, resolveDocId());
      let initialTextFragment: Y.XmlFragment | undefined;
      if (input.kind === 'text') {
        const txt = input as CreateTextItemInput;
        if (txt.content !== undefined) {
          if (
            !(txt.content instanceof Y.XmlFragment) ||
            txt.content.doc !== null ||
            txt.content._item !== null
          ) {
            throw new IntegratedFragmentError();
          }
          initialTextFragment = txt.content;
        }
      }

      const id = input.id ?? ctx.ids.newId();
      const sameKindItems = this.items().filter((i) => i.kind === input.kind);
      const lastZ = sameKindItems[sameKindItems.length - 1]?.z ?? null;
      const z = input.z ?? orderBetween(lastZ, null);
      const createdAt = input.createdAt ?? ctx.hlc.now();

      doc.transact(() => {
        const m = new Y.Map<unknown>();
        m.set('kind', input.kind);
        m.set('frame', { ...input.frame });
        m.set('z', z);
        m.set('createdAt', createdAt);

        const edits = new Y.Map<unknown>();
        edits.set(ctx.deviceId, createdAt);
        m.set('edits', edits);

        if (input.kind === 'image') {
          const img = input as CreateImageItemInput;
          m.set('blob', img.blob);
          m.set('crop', img.crop ?? null);
          m.set('px', { ...img.px });
          m.set('mime', img.mime);
          if (img.alt !== undefined) {
            m.set('alt', img.alt);
          }
        } else if (input.kind === 'text') {
          const txt = input as CreateTextItemInput;
          m.set('content', initialTextFragment ?? new Y.XmlFragment());
          m.set('style', txt.style ?? null);
          m.set('autoWidth', txt.autoWidth ?? false);
        }

        if (input.extra !== undefined) {
          for (const [k, v] of Object.entries(input.extra)) {
            if (!KNOWN_ITEM_KEYS.has(k)) {
              m.set(k, v);
            }
          }
        }

        itemsMap.set(id, m);
      }, origin);

      const created = this.item(id);
      invariant(created !== null, 'Created page item must exist');
      return created;
    },

    updateItem(
      itemId: string,
      patch: ItemPatch,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): ItemRecord | null {
      assertWritable(ctx, resolveDocId());
      const raw = itemsMap.get(itemId);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        if (patch.frame !== undefined) {
          setMapFieldIfChanged(m, 'frame', { ...patch.frame });
        }
        if (patch.z !== undefined) {
          setMapFieldIfChanged(m, 'z', patch.z);
        }
        if (patch.crop !== undefined) {
          setMapFieldIfChanged(m, 'crop', patch.crop);
        }
        if (patch.px !== undefined) {
          setMapFieldIfChanged(m, 'px', { ...patch.px });
        }
        if (patch.mime !== undefined) {
          setMapFieldIfChanged(m, 'mime', patch.mime);
        }
        if ('alt' in patch) {
          setMapFieldIfChanged(m, 'alt', patch.alt);
        }
        if ('style' in patch && patch.style !== undefined) {
          setMapFieldIfChanged(m, 'style', patch.style);
        }
        if (patch.autoWidth !== undefined) {
          setMapFieldIfChanged(m, 'autoWidth', patch.autoWidth);
        }
        if (patch.extra !== undefined) {
          for (const [k, v] of Object.entries(patch.extra)) {
            if (!KNOWN_ITEM_KEYS.has(k)) {
              setMapFieldIfChanged(m, k, v);
            }
          }
        }
      }, origin);

      return this.item(itemId);
    },

    markEdited(itemId: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = itemsMap.get(itemId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        let edits = m.get('edits');
        if (!(edits instanceof Y.Map)) {
          edits = new Y.Map<unknown>();
          m.set('edits', edits);
        }
        (edits as Y.Map<unknown>).set(ctx.deviceId, ctx.hlc.now());
      }, origin);
    },

    deleteItem(itemId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = itemsMap.get(itemId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      if (!isMapItemVisible(m)) {
        return;
      }
      const seen = readEditsMap(m.get('edits'), ctx.hlc);
      const at = ctx.hlc.now();
      doc.transact(() => {
        // ADR-0003 §2 (A4 F3): keeps the key and all content intact (`Y.XmlFragment`, blob ref, etc.).
        m.set('deleted', { at, seen });
      }, origin);
    },

    isDeleted(itemId: string): boolean {
      const raw = itemsMap.get(itemId);
      if (!(raw instanceof Y.Map)) {
        return false;
      }
      const m = raw as Y.Map<unknown>;
      const edits = readEditsMap(m.get('edits'), ctx.hlc);
      const deleted = readTombstone(m.get('deleted'), ctx.hlc);
      return isItemCausallyDeleted(deleted, edits);
    },

    textFragment(itemId: string): Y.XmlFragment | null {
      const raw = itemsMap.get(itemId);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const frag = (raw as Y.Map<unknown>).get('content');
      return frag instanceof Y.XmlFragment ? frag : null;
    },

    observe(cb: (change: PageChange) => void): Unsubscribe {
      const collectStrokeSet = (): Set<string> => {
        const s = new Set<string>();
        strokesMap.forEach((v, k) => {
          if (v instanceof Uint8Array) {
            s.add(k);
          }
        });
        return s;
      };

      const collectVisibleItems = (): Set<string> => {
        const s = new Set<string>();
        itemsMap.forEach((v, k) => {
          if (isMapItemVisible(v)) {
            s.add(k);
          }
        });
        return s;
      };

      let prevStrokes = collectStrokeSet();
      let prevVisibleItems = collectVisibleItems();

      const findOwningItemId = (
        target: object,
      ): { itemId: string; onlyEditsChanged: boolean } | null => {
        let cursor: object | null = target;
        let childOfItem: object | null = null;
        while (cursor !== null) {
          const parent = getYTypeParent(cursor);
          if (parent === itemsMap) {
            let foundId: string | null = null;
            for (const [k, v] of itemsMap.entries()) {
              if (v === cursor) {
                foundId = k;
                break;
              }
            }
            if (foundId === null) {
              return null;
            }
            const editsField =
              cursor instanceof Y.Map ? (cursor as Y.Map<unknown>).get('edits') : undefined;
            const onlyEditsChanged = childOfItem !== null && childOfItem === editsField;
            return { itemId: foundId, onlyEditsChanged };
          }
          childOfItem = cursor;
          cursor = parent;
        }
        return null;
      };

      const onAfterTx = (tr: Y.Transaction): void => {
        const metaChanged = hasTransactionChanged(tr, metaMap);

        // Strokes diff
        const nextStrokes = collectStrokeSet();
        const strokesAdded: string[] = [];
        const strokesRemoved: string[] = [];
        const strokesUpdatedSet = new Set<string>();

        for (const id of nextStrokes) {
          if (!prevStrokes.has(id)) {
            strokesAdded.push(id);
          }
        }
        for (const id of prevStrokes) {
          if (!nextStrokes.has(id)) {
            strokesRemoved.push(id);
          }
        }
        const changedStrokeKeys = getTransactionChangedKeys(tr, strokesMap);
        if (changedStrokeKeys !== undefined) {
          for (const k of changedStrokeKeys) {
            if (typeof k === 'string' && prevStrokes.has(k) && nextStrokes.has(k)) {
              strokesUpdatedSet.add(k);
            }
          }
        }

        // Items diff (skipping causally deleted items; causal delete/restore reported as removed/added!)
        const nextVisibleItems = collectVisibleItems();
        const itemsAdded: string[] = [];
        const itemsRemoved: string[] = [];
        const itemsUpdatedSet = new Set<string>();

        for (const id of nextVisibleItems) {
          if (!prevVisibleItems.has(id)) {
            itemsAdded.push(id);
          }
        }
        for (const id of prevVisibleItems) {
          if (!nextVisibleItems.has(id)) {
            itemsRemoved.push(id);
          }
        }

        for (const [changedType, changedKeys] of iterTransactionChanged(tr)) {
          if (changedType === itemsMap) {
            for (const k of changedKeys) {
              if (typeof k === 'string' && prevVisibleItems.has(k) && nextVisibleItems.has(k)) {
                itemsUpdatedSet.add(k);
              }
            }
          } else {
            const owner = findOwningItemId(changedType);
            if (
              owner !== null &&
              prevVisibleItems.has(owner.itemId) &&
              nextVisibleItems.has(owner.itemId) &&
              !owner.onlyEditsChanged
            ) {
              // Ignore pure `edits`-only stamps when visibility did not flip.
              const isItemMapItself = itemsMap.get(owner.itemId) === changedType;
              if (isItemMapItself && changedKeys.size === 1 && changedKeys.has('edits')) {
                continue;
              }
              itemsUpdatedSet.add(owner.itemId);
            }
          }
        }

        prevStrokes = nextStrokes;
        prevVisibleItems = nextVisibleItems;

        strokesAdded.sort();
        strokesRemoved.sort();
        itemsAdded.sort();
        itemsRemoved.sort();
        const strokesUpdated = [...strokesUpdatedSet].sort();
        const itemsUpdated = [...itemsUpdatedSet].sort();

        const hasChanges =
          metaChanged ||
          strokesAdded.length > 0 ||
          strokesUpdated.length > 0 ||
          strokesRemoved.length > 0 ||
          itemsAdded.length > 0 ||
          itemsUpdated.length > 0 ||
          itemsRemoved.length > 0;

        if (!hasChanges) {
          return;
        }

        cb({
          metaChanged,
          strokes: { added: strokesAdded, updated: strokesUpdated, removed: strokesRemoved },
          items: { added: itemsAdded, updated: itemsUpdated, removed: itemsRemoved },
          origin: ctx.origins.classify(tr.origin),
        });
      };

      doc.on('afterTransaction', onAfterTx);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        doc.off('afterTransaction', onAfterTx);
      };
    },
  };
}
