import * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';
import { invariant } from '@/lib/pure/assert';
import { assertWritable, type IdDiff, type ModelContext } from './context';
import { type DocId, isDocId, notebookDocId } from './docId';
import { compareHlc, type HlcTimestamp } from './hlc';
import type { ListFilterOptions } from './library';
import { CURRENT_SCHEMA } from './migrations';
import { compareOrderAndId, isValidOrderKey, orderBetween } from './order';
import {
  AUDIO_ORIGIN,
  LOCAL_ORIGIN,
  type OriginKind,
  SYSTEM_ORIGIN,
  type WriteOrigin,
} from './origins';
import { isPurgeValid, isTrashed, type TrashFields } from './trash';
import {
  getYTypeParent,
  hasTransactionChanged,
  isPlainObject,
  isYArray,
  isYMap,
  iterTransactionChanged,
  readBoolean,
  readFiniteNumber,
  readNonNegativeInt,
  readObservedHlc,
  readPositiveFiniteNumber,
  readString,
  readTrashFields,
  setMapFieldIfChanged,
} from './yHelpers';

export interface PageSize {
  readonly w: number;
  readonly h: number;
}

export const DEFAULT_PAGE_SIZE: PageSize = { w: 595.28, h: 841.89 }; // A4 in PDF pt
export const MAX_BOOKMARK_LABEL_LENGTH = 120;

export interface NotebookDefaults {
  readonly size: PageSize;
  readonly template: unknown;
  readonly paper: string;
}

export interface NotebookMeta {
  readonly schema: number;
  readonly notebookId: string;
  readonly defaults: NotebookDefaults;
}

export interface EnsureNotebookMetaInit {
  readonly notebookId?: string;
  readonly defaults?: Partial<NotebookDefaults>;
}

export interface PdfPageRef {
  readonly blob: string;
  readonly pageIndex: number;
  readonly rotation: number;
}

export interface PageEntry extends TrashFields {
  readonly id: string;
  readonly order: string;
  readonly size: PageSize;
  readonly template: unknown;
  readonly paper: string;
  readonly pdf?: PdfPageRef | undefined;
  readonly bookmarked: boolean;
  readonly bookmarkLabel?: string | undefined;
  readonly createdAt: HlcTimestamp;
}

export interface CreatePageInput {
  readonly id?: string;
  readonly order?: string;
  readonly size?: PageSize;
  readonly template?: unknown;
  readonly paper?: string;
  readonly pdf?: PdfPageRef;
  readonly bookmarked?: boolean;
  readonly bookmarkLabel?: string;
  readonly createdAt?: HlcTimestamp;
}

export interface PagePatch {
  readonly order?: string;
  readonly size?: PageSize;
  readonly template?: unknown;
  readonly paper?: string;
  readonly pdf?: PdfPageRef | undefined;
  readonly bookmarked?: boolean;
  readonly bookmarkLabel?: string | null;
}

export interface AssetEntry {
  readonly sha256: string;
  readonly kind: string;
  readonly mime: string;
  readonly bytes: number;
  readonly unrefAt?: number | undefined;
}

export interface RegisterAssetInput {
  readonly sha256: string;
  readonly kind: string;
  readonly mime: string;
  readonly bytes: number;
}

export interface RecordingSegment {
  readonly blob: string;
  readonly startMs: number;
  readonly durationMs: number;
  readonly mime: string;
  readonly peaks?: Uint8Array | undefined;
}

export interface RecordingEntry extends TrashFields {
  readonly id: string;
  readonly title: string;
  readonly createdAt: HlcTimestamp;
  readonly segments: readonly RecordingSegment[];
}

export interface CreateRecordingInput {
  readonly id?: string;
  readonly title: string;
  readonly createdAt?: HlcTimestamp;
}

export interface NotebookChange {
  readonly metaChanged: boolean;
  readonly pages: IdDiff;
  readonly assets: IdDiff;
  readonly recordings: IdDiff;
  readonly origin: OriginKind;
}

export interface NotebookPagesApi {
  get(pageId: string): PageEntry | null;
  list(options?: ListFilterOptions): PageEntry[];
  listTrash(): PageEntry[];
  create(input?: CreatePageInput, origin?: WriteOrigin): PageEntry;
  update(pageId: string, patch: PagePatch, origin?: WriteOrigin): PageEntry | null;
  move(pageId: string, order: string, origin?: WriteOrigin): PageEntry | null;
  trash(pageId: string, origin?: WriteOrigin): void;
  restore(pageId: string, origin?: WriteOrigin): void;
  markPurged(pageId: string, origin?: WriteOrigin): void;
  clearVoidMarker(pageId: string, origin?: WriteOrigin): void;
}

export interface NotebookRecordingsApi {
  get(recordingId: string): RecordingEntry | null;
  list(options?: ListFilterOptions): RecordingEntry[];
  listTrash(): RecordingEntry[];
  create(input: CreateRecordingInput, origin?: WriteOrigin): RecordingEntry;
  appendSegment(recordingId: string, segment: RecordingSegment, origin?: WriteOrigin): void;
  trash(recordingId: string, origin?: WriteOrigin): void;
  restore(recordingId: string, origin?: WriteOrigin): void;
  markPurged(recordingId: string, origin?: WriteOrigin): void;
  clearVoidMarker(recordingId: string, origin?: WriteOrigin): void;
  // region B8
  rename(
    recordingId: string,
    title: string,
    origin?: WriteOrigin,
    fallbackTitle?: string,
  ): RecordingEntry | null;
  // endregion B8
}

export interface NotebookAccessor {
  meta(): NotebookMeta | null;
  ensureMeta(init?: EnsureNotebookMetaInit, origin?: WriteOrigin): NotebookMeta;
  setDefaults(patch: Partial<NotebookDefaults>, origin?: WriteOrigin): NotebookDefaults;
  readonly pages: NotebookPagesApi;
  readonly recordings: NotebookRecordingsApi;
  asset(sha256: string): AssetEntry | null;
  assets(): AssetEntry[];
  registerAsset(input: RegisterAssetInput, origin?: WriteOrigin): AssetEntry;
  markUnref(sha256: string, unrefAtMs?: number, origin?: WriteOrigin): void;
  clearUnref(sha256: string, origin?: WriteOrigin): void;
  deleteAsset(sha256: string, origin?: WriteOrigin): void;
  createRecording(input: CreateRecordingInput, origin?: WriteOrigin): RecordingEntry;
  appendSegment(recordingId: string, segment: RecordingSegment, origin?: WriteOrigin): void;
  observe(cb: (change: NotebookChange) => void): Unsubscribe;
}

function readPageSize(raw: unknown, fallback: PageSize = DEFAULT_PAGE_SIZE): PageSize {
  if (!isPlainObject(raw)) {
    return fallback;
  }
  return {
    w: readPositiveFiniteNumber(raw.w, fallback.w),
    h: readPositiveFiniteNumber(raw.h, fallback.h),
  };
}

function readPdfRef(raw: unknown): PdfPageRef | undefined {
  if (!isPlainObject(raw) || typeof raw.blob !== 'string' || raw.blob.length === 0) {
    return undefined;
  }
  return {
    blob: raw.blob,
    pageIndex: readNonNegativeInt(raw.pageIndex, 0),
    rotation: readFiniteNumber(raw.rotation, 0),
  };
}

function readSegment(raw: unknown): RecordingSegment | null {
  if (!isPlainObject(raw) || typeof raw.blob !== 'string' || raw.blob.length === 0) {
    return null;
  }
  const peaks = raw.peaks instanceof Uint8Array ? new Uint8Array(raw.peaks) : undefined;
  return {
    blob: raw.blob,
    startMs: Math.max(0, readFiniteNumber(raw.startMs, 0)),
    durationMs: Math.max(0, readFiniteNumber(raw.durationMs, 0)),
    mime: readString(raw.mime, 'audio/webm'),
    ...(peaks !== undefined ? { peaks } : {}),
  };
}

function shouldInclude(entry: TrashFields, options?: ListFilterOptions): boolean {
  if (isPurgeValid(entry)) {
    return options?.includePurged === true;
  }
  if (isTrashed(entry)) {
    return options?.includeTrashed === true;
  }
  return true;
}

function validateBookmarkLabel(label: string | null | undefined): void {
  if (typeof label === 'string' && label.length > MAX_BOOKMARK_LABEL_LENGTH) {
    throw new RangeError(
      `Page bookmarkLabel exceeds ${String(MAX_BOOKMARK_LABEL_LENGTH)} UTF-16 code units (${String(label.length)}).`,
    );
  }
}

export function notebookOf(doc: Y.Doc, ctx: ModelContext): NotebookAccessor {
  const metaMap = doc.getMap<unknown>('meta');
  const pagesMap = doc.getMap<unknown>('pages');
  const recordingsMap = doc.getMap<unknown>('recordings');
  const assetsMap = doc.getMap<unknown>('assets');

  function resolveDocId(): DocId {
    if (isDocId(doc.guid) && doc.guid.startsWith('nb:')) {
      return doc.guid;
    }
    const metaNbId = metaMap.get('notebookId');
    if (typeof metaNbId === 'string' && metaNbId.length > 0) {
      return notebookDocId(metaNbId);
    }
    return 'nb:unknown';
  }

  function resolveNotebookIdFromGuid(): string {
    if (doc.guid.startsWith('nb:') && doc.guid.length > 3) {
      return doc.guid.slice(3);
    }
    const metaNbId = metaMap.get('notebookId');
    return typeof metaNbId === 'string' ? metaNbId : '';
  }

  function readDefaults(): NotebookDefaults {
    const rawDefaults = metaMap.get('defaults');
    if (!isPlainObject(rawDefaults)) {
      return {
        size: DEFAULT_PAGE_SIZE,
        template: { kind: 'lined' },
        paper: 'white',
      };
    }
    return {
      size: readPageSize(rawDefaults.size, DEFAULT_PAGE_SIZE),
      template: rawDefaults.template !== undefined ? rawDefaults.template : { kind: 'lined' },
      paper: readString(rawDefaults.paper, 'white'),
    };
  }

  function readPage(id: string, raw: unknown): PageEntry | null {
    if (!isYMap(raw)) {
      return null;
    }
    const defaults = readDefaults();
    const orderRaw = raw.get('order');
    const pdf = readPdfRef(raw.get('pdf'));
    const rawBookmarkLabel = raw.get('bookmarkLabel');
    const bookmarkLabel =
      typeof rawBookmarkLabel === 'string' && rawBookmarkLabel.length > 0
        ? rawBookmarkLabel.slice(0, MAX_BOOKMARK_LABEL_LENGTH)
        : undefined;
    const createdAt = readObservedHlc(raw.get('createdAt'), ctx.hlc);
    const trash = readTrashFields(raw, ctx.hlc);
    return {
      id,
      order: isValidOrderKey(orderRaw) ? orderRaw : 'a0',
      size: readPageSize(raw.get('size'), defaults.size),
      template: raw.has('template') ? raw.get('template') : defaults.template,
      paper: readString(raw.get('paper'), defaults.paper),
      ...(pdf !== undefined ? { pdf } : {}),
      bookmarked: readBoolean(raw.get('bookmarked'), false),
      ...(bookmarkLabel !== undefined ? { bookmarkLabel } : {}),
      createdAt,
      ...trash,
    };
  }

  function readAsset(sha256: string, raw: unknown): AssetEntry | null {
    if (isYMap(raw)) {
      const unrefRaw = raw.get('unrefAt');
      const unrefAt =
        typeof unrefRaw === 'number' && Number.isFinite(unrefRaw) ? unrefRaw : undefined;
      return {
        sha256,
        kind: readString(raw.get('kind'), 'unknown'),
        mime: readString(raw.get('mime'), 'application/octet-stream'),
        bytes: readNonNegativeInt(raw.get('bytes'), 0),
        ...(unrefAt !== undefined ? { unrefAt } : {}),
      };
    }
    if (isPlainObject(raw)) {
      const unrefAt =
        typeof raw.unrefAt === 'number' && Number.isFinite(raw.unrefAt) ? raw.unrefAt : undefined;
      return {
        sha256,
        kind: readString(raw.kind, 'unknown'),
        mime: readString(raw.mime, 'application/octet-stream'),
        bytes: readNonNegativeInt(raw.bytes, 0),
        ...(unrefAt !== undefined ? { unrefAt } : {}),
      };
    }
    return null;
  }

  function readRecording(id: string, raw: unknown): RecordingEntry | null {
    if (!isYMap(raw)) {
      return null;
    }
    const segsVal = raw.get('segments');
    const segments: RecordingSegment[] = [];
    if (isYArray(segsVal)) {
      for (const item of segsVal.toArray()) {
        const seg = readSegment(item);
        if (seg !== null) {
          segments.push(seg);
        }
      }
    }
    const createdAt = readObservedHlc(raw.get('createdAt'), ctx.hlc);
    const trash = readTrashFields(raw, ctx.hlc);
    return {
      id,
      title: readString(raw.get('title'), 'Recording'),
      createdAt,
      segments,
      ...trash,
    };
  }

  const pagesApi: NotebookPagesApi = {
    get(pageId: string): PageEntry | null {
      return readPage(pageId, pagesMap.get(pageId));
    },

    list(options?: ListFilterOptions): PageEntry[] {
      const out: PageEntry[] = [];
      pagesMap.forEach((raw, id) => {
        const entry = readPage(id, raw);
        if (entry !== null && shouldInclude(entry, options)) {
          out.push(entry);
        }
      });
      out.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return out;
    },

    listTrash(): PageEntry[] {
      const out: PageEntry[] = [];
      pagesMap.forEach((raw, id) => {
        const entry = readPage(id, raw);
        if (entry !== null && isTrashed(entry)) {
          out.push(entry);
        }
      });
      out.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return out;
    },

    create(input: CreatePageInput = {}, origin: WriteOrigin = LOCAL_ORIGIN): PageEntry {
      assertWritable(ctx, resolveDocId());
      validateBookmarkLabel(input.bookmarkLabel);
      const id = input.id ?? ctx.ids.newId();
      const defaults = readDefaults();
      const existingPages = this.list();
      const lastOrder = existingPages[existingPages.length - 1]?.order ?? null;
      const order = input.order ?? orderBetween(lastOrder, null);
      const createdAt = input.createdAt ?? ctx.hlc.now();

      doc.transact(() => {
        const existing = pagesMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          pagesMap.set(id, m);
        }
        if (!m.has('order') || input.order !== undefined) {
          setMapFieldIfChanged(m, 'order', order);
        }
        if (!m.has('size') || input.size !== undefined) {
          setMapFieldIfChanged(m, 'size', input.size ?? defaults.size);
        }
        if (!m.has('template') || input.template !== undefined) {
          setMapFieldIfChanged(m, 'template', input.template ?? defaults.template);
        }
        if (!m.has('paper') || input.paper !== undefined) {
          setMapFieldIfChanged(m, 'paper', input.paper ?? defaults.paper);
        }
        if (input.pdf !== undefined) {
          setMapFieldIfChanged(m, 'pdf', input.pdf);
        }
        if (!m.has('bookmarked') || input.bookmarked !== undefined) {
          if (input.bookmarked !== undefined) {
            setMapFieldIfChanged(m, 'bookmarked', input.bookmarked);
          }
        }
        if (input.bookmarkLabel !== undefined) {
          if (input.bookmarkLabel === '') {
            if (m.has('bookmarkLabel')) {
              m.delete('bookmarkLabel');
            }
          } else {
            setMapFieldIfChanged(m, 'bookmarkLabel', input.bookmarkLabel);
          }
        }
        if (!m.has('createdAt')) {
          m.set('createdAt', createdAt);
        }
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created page entry must exist');
      return created;
    },

    update(pageId: string, patch: PagePatch, origin: WriteOrigin = LOCAL_ORIGIN): PageEntry | null {
      assertWritable(ctx, resolveDocId());
      validateBookmarkLabel(patch.bookmarkLabel);
      const raw = pagesMap.get(pageId);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        if (patch.order !== undefined) {
          setMapFieldIfChanged(m, 'order', patch.order);
        }
        if (patch.size !== undefined) {
          setMapFieldIfChanged(m, 'size', patch.size);
        }
        if ('template' in patch && patch.template !== undefined) {
          setMapFieldIfChanged(m, 'template', patch.template);
        }
        if (patch.paper !== undefined) {
          setMapFieldIfChanged(m, 'paper', patch.paper);
        }
        if ('pdf' in patch) {
          setMapFieldIfChanged(m, 'pdf', patch.pdf);
        }
        if (patch.bookmarked !== undefined) {
          setMapFieldIfChanged(m, 'bookmarked', patch.bookmarked);
        }
        if (patch.bookmarkLabel !== undefined) {
          if (patch.bookmarkLabel === null || patch.bookmarkLabel === '') {
            if (m.has('bookmarkLabel')) {
              m.delete('bookmarkLabel');
            }
          } else {
            setMapFieldIfChanged(m, 'bookmarkLabel', patch.bookmarkLabel);
          }
        }
      }, origin);

      return this.get(pageId);
    },

    move(pageId: string, order: string, origin: WriteOrigin = LOCAL_ORIGIN): PageEntry | null {
      return this.update(pageId, { order }, origin);
    },

    trash(pageId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = pagesMap.get(pageId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      const trash = readTrashFields(m, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      doc.transact(() => {
        m.set('deletedAt', ctx.hlc.now());
      }, origin);
    },

    restore(pageId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = pagesMap.get(pageId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      if (!m.has('deletedAt')) {
        return;
      }
      doc.transact(() => {
        m.delete('deletedAt');
      }, origin);
    },

    markPurged(pageId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = pagesMap.get(pageId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      const trash = readTrashFields(m, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      if (trash.deletedAt === undefined) {
        throw new Error(`Page "${pageId}" must be trashed before calling markPurged.`);
      }
      const deletedAt = trash.deletedAt;
      doc.transact(() => {
        m.set('purgedAt', ctx.hlc.now());
        m.set('purgeOf', { ms: deletedAt.ms, counter: deletedAt.counter });
      }, origin);
    },

    clearVoidMarker(pageId: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = pagesMap.get(pageId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      if (!m.has('purgedAt') && !m.has('purgeOf')) {
        return;
      }
      doc.transact(() => {
        m.delete('purgedAt');
        m.delete('purgeOf');
      }, origin);
    },
  };

  const recordingsApi: NotebookRecordingsApi = {
    get(recordingId: string): RecordingEntry | null {
      return readRecording(recordingId, recordingsMap.get(recordingId));
    },

    list(options?: ListFilterOptions): RecordingEntry[] {
      const out: RecordingEntry[] = [];
      recordingsMap.forEach((raw, id) => {
        const entry = readRecording(id, raw);
        if (entry !== null && shouldInclude(entry, options)) {
          out.push(entry);
        }
      });
      out.sort((a, b) => {
        const cmp = compareHlc(a.createdAt, b.createdAt);
        if (cmp !== 0) return cmp;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      return out;
    },

    listTrash(): RecordingEntry[] {
      const out: RecordingEntry[] = [];
      recordingsMap.forEach((raw, id) => {
        const entry = readRecording(id, raw);
        if (entry !== null && isTrashed(entry)) {
          out.push(entry);
        }
      });
      out.sort((a, b) => {
        const cmp = compareHlc(a.createdAt, b.createdAt);
        if (cmp !== 0) return cmp;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      return out;
    },

    create(input: CreateRecordingInput, origin: WriteOrigin = SYSTEM_ORIGIN): RecordingEntry {
      assertWritable(ctx, resolveDocId());
      const id = input.id ?? ctx.ids.newId();
      const createdAt = input.createdAt ?? ctx.hlc.now();
      doc.transact(() => {
        const existing = recordingsMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          recordingsMap.set(id, m);
        }
        setMapFieldIfChanged(m, 'title', input.title);
        if (!m.has('createdAt')) {
          m.set('createdAt', createdAt);
        }
        if (!isYArray(m.get('segments'))) {
          m.set('segments', new Y.Array<unknown>());
        }
      }, origin);
      const created = this.get(id);
      invariant(created !== null, 'Created recording entry must exist');
      return created;
    },

    appendSegment(
      recordingId: string,
      segment: RecordingSegment,
      origin: WriteOrigin = AUDIO_ORIGIN,
    ): void {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!(raw instanceof Y.Map)) {
        throw new Error(`Recording "${recordingId}" does not exist.`);
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        let segs = m.get('segments');
        if (!(segs instanceof Y.Array)) {
          segs = new Y.Array<unknown>();
          m.set('segments', segs);
        }
        const entry: Record<string, unknown> = {
          blob: segment.blob,
          startMs: segment.startMs,
          durationMs: segment.durationMs,
          mime: segment.mime,
          ...(segment.peaks !== undefined ? { peaks: new Uint8Array(segment.peaks) } : {}),
        };
        (segs as Y.Array<unknown>).push([entry]);
      }, origin);
    },

    trash(recordingId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      const trash = readTrashFields(m, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      doc.transact(() => {
        m.set('deletedAt', ctx.hlc.now());
      }, origin);
    },

    restore(recordingId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      if (!m.has('deletedAt')) {
        return;
      }
      doc.transact(() => {
        m.delete('deletedAt');
      }, origin);
    },

    markPurged(recordingId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      const trash = readTrashFields(m, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      if (trash.deletedAt === undefined) {
        throw new Error(`Recording "${recordingId}" must be trashed before calling markPurged.`);
      }
      const deletedAt = trash.deletedAt;
      doc.transact(() => {
        m.set('purgedAt', ctx.hlc.now());
        m.set('purgeOf', { ms: deletedAt.ms, counter: deletedAt.counter });
      }, origin);
    },

    clearVoidMarker(recordingId: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      if (!m.has('purgedAt') && !m.has('purgeOf')) {
        return;
      }
      doc.transact(() => {
        m.delete('purgedAt');
        m.delete('purgeOf');
      }, origin);
    },

    // region B8
    rename(
      recordingId: string,
      title: string,
      origin: WriteOrigin = AUDIO_ORIGIN,
      fallbackTitle?: string,
    ): RecordingEntry | null {
      assertWritable(ctx, resolveDocId());
      const raw = recordingsMap.get(recordingId);
      if (!isYMap(raw)) {
        return null;
      }
      const trash = readTrashFields(raw, ctx.hlc);
      if (isPurgeValid(trash)) {
        return null;
      }
      const trimmed = title.trim();
      const existingTitle = readString(raw.get('title'), '');
      const fallback = fallbackTitle?.trim() ?? '';
      const nextTitle =
        trimmed.length > 0 ? trimmed : fallback.length > 0 ? fallback : existingTitle;
      doc.transact(() => {
        setMapFieldIfChanged(raw, 'title', nextTitle);
      }, origin);
      return this.get(recordingId);
    },
    // endregion B8
  };

  return {
    meta(): NotebookMeta | null {
      if (metaMap.size === 0) {
        return null;
      }
      return {
        schema: readNonNegativeInt(metaMap.get('schema'), CURRENT_SCHEMA.nb) || CURRENT_SCHEMA.nb,
        notebookId: readString(metaMap.get('notebookId'), resolveNotebookIdFromGuid()),
        defaults: readDefaults(),
      };
    },

    ensureMeta(init?: EnsureNotebookMetaInit, origin: WriteOrigin = LOCAL_ORIGIN): NotebookMeta {
      const desiredNbId = init?.notebookId ?? resolveNotebookIdFromGuid();
      const needsWrite =
        !metaMap.has('schema') || !metaMap.has('notebookId') || !metaMap.has('defaults');

      if (needsWrite) {
        assertWritable(ctx, resolveDocId());
        doc.transact(() => {
          if (!metaMap.has('schema')) {
            metaMap.set('schema', CURRENT_SCHEMA.nb);
          }
          if (!metaMap.has('notebookId')) {
            metaMap.set('notebookId', desiredNbId);
          }
          if (!metaMap.has('defaults')) {
            metaMap.set('defaults', {
              size: init?.defaults?.size ?? DEFAULT_PAGE_SIZE,
              template: init?.defaults?.template ?? { kind: 'lined' },
              paper: init?.defaults?.paper ?? 'white',
            });
          }
        }, origin);
      }

      const meta = this.meta();
      invariant(meta !== null, 'Notebook meta must exist after ensureMeta');
      return meta;
    },

    setDefaults(
      patch: Partial<NotebookDefaults>,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): NotebookDefaults {
      assertWritable(ctx, resolveDocId());
      const current = readDefaults();
      const nextSize = patch.size ?? current.size;
      if (
        typeof nextSize !== 'object' ||
        typeof nextSize.w !== 'number' ||
        !Number.isFinite(nextSize.w) ||
        nextSize.w <= 0 ||
        typeof nextSize.h !== 'number' ||
        !Number.isFinite(nextSize.h) ||
        nextSize.h <= 0
      ) {
        throw new RangeError('Notebook defaults.size must have finite positive w and h.');
      }
      const nextPaper = patch.paper ?? current.paper;
      if (typeof nextPaper !== 'string' || nextPaper.trim().length === 0) {
        throw new RangeError('Notebook defaults.paper must be a non-empty string.');
      }
      const nextTemplate = patch.template !== undefined ? patch.template : current.template;
      const nextDefaults: NotebookDefaults = {
        size: { w: nextSize.w, h: nextSize.h },
        template: nextTemplate,
        paper: nextPaper,
      };
      doc.transact(() => {
        metaMap.set('defaults', nextDefaults);
      }, origin);
      return nextDefaults;
    },

    pages: pagesApi,
    recordings: recordingsApi,

    asset(sha256: string): AssetEntry | null {
      return readAsset(sha256, assetsMap.get(sha256));
    },

    assets(): AssetEntry[] {
      const out: AssetEntry[] = [];
      assetsMap.forEach((raw, sha) => {
        const entry = readAsset(sha, raw);
        if (entry !== null) {
          out.push(entry);
        }
      });
      out.sort((a, b) => (a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : 0));
      return out;
    },

    registerAsset(input: RegisterAssetInput, origin: WriteOrigin = LOCAL_ORIGIN): AssetEntry {
      assertWritable(ctx, resolveDocId());
      doc.transact(() => {
        const existing = assetsMap.get(input.sha256);
        if (existing instanceof Y.Map) {
          const m = existing as Y.Map<unknown>;
          setMapFieldIfChanged(m, 'kind', input.kind);
          setMapFieldIfChanged(m, 'mime', input.mime);
          setMapFieldIfChanged(m, 'bytes', input.bytes);
          if (m.has('unrefAt')) {
            m.delete('unrefAt');
          }
        } else {
          const m = new Y.Map<unknown>();
          if (isPlainObject(existing)) {
            for (const [k, v] of Object.entries(existing)) {
              if (k !== 'unrefAt') {
                m.set(k, v);
              }
            }
          }
          m.set('kind', input.kind);
          m.set('mime', input.mime);
          m.set('bytes', input.bytes);
          assetsMap.set(input.sha256, m);
        }
      }, origin);
      const registered = this.asset(input.sha256);
      invariant(registered !== null, 'Registered asset entry must exist');
      return registered;
    },

    markUnref(
      sha256: string,
      unrefAtMs: number = ctx.clock.now(),
      origin: WriteOrigin = SYSTEM_ORIGIN,
    ): void {
      assertWritable(ctx, resolveDocId());
      const existing = assetsMap.get(sha256);
      if (existing === undefined) {
        return;
      }
      if (existing instanceof Y.Map) {
        const m = existing as Y.Map<unknown>;
        const prev = m.get('unrefAt');
        if (typeof prev === 'number' && Number.isFinite(prev)) {
          return;
        }
        doc.transact(() => {
          m.set('unrefAt', unrefAtMs);
        }, origin);
        return;
      }
      if (isPlainObject(existing)) {
        if (typeof existing.unrefAt === 'number' && Number.isFinite(existing.unrefAt)) {
          return;
        }
        doc.transact(() => {
          const m = new Y.Map<unknown>();
          for (const [k, v] of Object.entries(existing)) {
            m.set(k, v);
          }
          m.set('unrefAt', unrefAtMs);
          assetsMap.set(sha256, m);
        }, origin);
      }
    },

    clearUnref(sha256: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      const existing = assetsMap.get(sha256);
      if (existing instanceof Y.Map) {
        const m = existing as Y.Map<unknown>;
        if (!m.has('unrefAt')) return;
        doc.transact(() => {
          m.delete('unrefAt');
        }, origin);
      } else if (isPlainObject(existing) && 'unrefAt' in existing) {
        doc.transact(() => {
          const m = new Y.Map<unknown>();
          for (const [k, v] of Object.entries(existing)) {
            if (k !== 'unrefAt') {
              m.set(k, v);
            }
          }
          assetsMap.set(sha256, m);
        }, origin);
      }
    },

    deleteAsset(sha256: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, resolveDocId());
      if (!assetsMap.has(sha256)) {
        return;
      }
      doc.transact(() => {
        assetsMap.delete(sha256);
      }, origin);
    },

    createRecording(
      input: CreateRecordingInput,
      origin: WriteOrigin = SYSTEM_ORIGIN,
    ): RecordingEntry {
      return recordingsApi.create(input, origin);
    },

    appendSegment(
      recordingId: string,
      segment: RecordingSegment,
      origin: WriteOrigin = AUDIO_ORIGIN,
    ): void {
      recordingsApi.appendSegment(recordingId, segment, origin);
    },

    observe(cb: (change: NotebookChange) => void): Unsubscribe {
      const collectKeys = (
        map: Y.Map<unknown>,
        validator: (v: unknown) => boolean,
      ): Set<string> => {
        const s = new Set<string>();
        map.forEach((v, k) => {
          if (validator(v)) s.add(k);
        });
        return s;
      };

      const isMapEntry = (v: unknown): boolean => v instanceof Y.Map;
      const isAssetEntry = (v: unknown): boolean => v instanceof Y.Map || isPlainObject(v);

      let prevPages = collectKeys(pagesMap, isMapEntry);
      let prevAssets = collectKeys(assetsMap, isAssetEntry);
      let prevRecordings = collectKeys(recordingsMap, isMapEntry);

      const diffCollection = (
        map: Y.Map<unknown>,
        prev: Set<string>,
        tr: Y.Transaction,
        validator: (v: unknown) => boolean,
      ): { diff: IdDiff; next: Set<string> } => {
        const next = collectKeys(map, validator);
        const added: string[] = [];
        const removed: string[] = [];
        const updatedSet = new Set<string>();

        for (const id of next) {
          if (!prev.has(id)) added.push(id);
        }
        for (const id of prev) {
          if (!next.has(id)) removed.push(id);
        }

        for (const [changedType, keys] of iterTransactionChanged(tr)) {
          if (changedType === map) {
            for (const k of keys) {
              if (typeof k === 'string' && prev.has(k) && next.has(k)) {
                updatedSet.add(k);
              }
            }
          } else {
            let cursor: object | null = changedType;
            while (cursor !== null) {
              const parent = getYTypeParent(cursor);
              if (parent === map) {
                map.forEach((v, k) => {
                  if (v === cursor && prev.has(k) && next.has(k)) {
                    updatedSet.add(k);
                  }
                });
                break;
              }
              cursor = parent;
            }
          }
        }

        added.sort();
        removed.sort();
        return {
          diff: { added, updated: [...updatedSet].sort(), removed },
          next,
        };
      };

      const onAfterTx = (tr: Y.Transaction): void => {
        const metaChanged = hasTransactionChanged(tr, metaMap);
        const pRes = diffCollection(pagesMap, prevPages, tr, isMapEntry);
        const aRes = diffCollection(assetsMap, prevAssets, tr, isAssetEntry);
        const rRes = diffCollection(recordingsMap, prevRecordings, tr, isMapEntry);

        prevPages = pRes.next;
        prevAssets = aRes.next;
        prevRecordings = rRes.next;

        const hasChanges =
          metaChanged ||
          pRes.diff.added.length > 0 ||
          pRes.diff.updated.length > 0 ||
          pRes.diff.removed.length > 0 ||
          aRes.diff.added.length > 0 ||
          aRes.diff.updated.length > 0 ||
          aRes.diff.removed.length > 0 ||
          rRes.diff.added.length > 0 ||
          rRes.diff.updated.length > 0 ||
          rRes.diff.removed.length > 0;

        if (!hasChanges) return;

        cb({
          metaChanged,
          pages: pRes.diff,
          assets: aRes.diff,
          recordings: rRes.diff,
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
