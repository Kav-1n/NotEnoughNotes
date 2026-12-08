import * as Y from 'yjs';
import type { Unsubscribe } from '@/lib/emitter';
import { invariant } from '@/lib/pure/assert';
import { assertWritable, FolderCycleError, type IdDiff, type ModelContext } from './context';
import type { HlcTimestamp } from './hlc';
import { CURRENT_SCHEMA } from './migrations';
import { compareOrderAndId, isValidOrderKey, orderBetween } from './order';
import { LOCAL_ORIGIN, type OriginKind, SYSTEM_ORIGIN, type WriteOrigin } from './origins';
import { isPurgeValid, isTrashed, type TrashFields } from './trash';
import {
  getYTypeParent,
  hasTransactionChanged,
  isYMap,
  iterTransactionChanged,
  readBoolean,
  readNonNegativeInt,
  readNullableString,
  readObservedHlc,
  readOptionalString,
  readString,
  readTrashFields,
  setMapFieldIfChanged,
  // region B3e
  isPlainObject,
  isYArray,
  readPositiveFiniteNumber,
  // endregion B3e
} from './yHelpers';

export interface LibraryMeta {
  readonly schema: number;
  readonly createdAt: HlcTimestamp;
}

export interface FolderRecord extends TrashFields {
  readonly id: string;
  readonly name: string;
  readonly parent: string | null;
  readonly order: string;
  readonly color?: string | undefined;
  readonly createdAt: HlcTimestamp;
}

export interface NotebookEntry extends TrashFields {
  readonly id: string;
  readonly title: string;
  readonly folder: string | null;
  readonly order: string;
  readonly cover: unknown;
  readonly starred: boolean;
  readonly tags: readonly string[];
  readonly createdAt: HlcTimestamp;
  readonly pageCount: number;
  readonly modified: Readonly<Record<string, number>>;
  readonly lastModifiedMs: number | null;
  readonly recoveredFrom?: string | undefined;
}

export interface TagRecord {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly order: string;
}

export type TrashItem =
  | { readonly kind: 'notebook'; readonly id: string; readonly entry: NotebookEntry }
  | { readonly kind: 'folder'; readonly id: string; readonly entry: FolderRecord };

export interface ListFilterOptions {
  readonly includeTrashed?: boolean;
  readonly includePurged?: boolean;
}

export interface NotebookListOptions extends ListFilterOptions {
  readonly folderId?: string | null;
  readonly tagId?: string;
}

export interface CreateFolderInput {
  readonly id?: string;
  readonly name: string;
  readonly parent?: string | null;
  readonly order?: string;
  readonly color?: string;
  readonly createdAt?: HlcTimestamp;
}

export interface FolderPatch {
  readonly name?: string;
  readonly parent?: string | null;
  readonly order?: string;
  readonly color?: string | undefined;
}

export interface CreateNotebookInput {
  readonly id?: string;
  readonly title?: string;
  readonly folder?: string | null;
  readonly order?: string;
  readonly cover?: unknown;
  readonly starred?: boolean;
  readonly tags?: readonly string[];
  readonly createdAt?: HlcTimestamp;
  readonly pageCount?: number;
  readonly recoveredFrom?: string;
}

export interface NotebookPatch {
  readonly title?: string;
  readonly folder?: string | null;
  readonly order?: string;
  readonly cover?: unknown;
  readonly starred?: boolean;
  readonly pageCount?: number;
  readonly recoveredFrom?: string | undefined;
}

export interface CreateTagInput {
  readonly id?: string;
  readonly name: string;
  readonly color?: string;
  readonly order?: string;
}

export interface TagPatch {
  readonly name?: string;
  readonly color?: string;
  readonly order?: string;
}

// region B9b
export type SmartViewTagMode = 'any' | 'all';
export type SmartViewDateField = 'edited' | 'created';
export type SmartViewDatePreset = 'today' | 'last7d' | 'last30d' | 'custom';

export interface SmartViewFilter {
  readonly tags: readonly string[];
  readonly tagMode: SmartViewTagMode;
  readonly starred: boolean | null;
  readonly dateField: SmartViewDateField | null;
  readonly datePreset: SmartViewDatePreset | null;
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
}

export interface SmartViewRecord extends SmartViewFilter {
  readonly id: string;
  readonly name: string;
  readonly order: string;
  readonly createdAt: HlcTimestamp;
}

export interface CreateSmartViewInput {
  readonly id?: string;
  readonly name: string;
  readonly order?: string;
  readonly tags?: readonly string[];
  readonly tagMode?: SmartViewTagMode;
  readonly starred?: boolean | null;
  readonly dateField?: SmartViewDateField | null;
  readonly datePreset?: SmartViewDatePreset | null;
  readonly dateFrom?: string | null;
  readonly dateTo?: string | null;
}

export interface SmartViewPatch {
  readonly name?: string;
  readonly order?: string;
  readonly tagsAdded?: readonly string[];
  readonly tagsRemoved?: readonly string[];
  readonly tagMode?: SmartViewTagMode;
  readonly starred?: boolean | null;
  readonly dateField?: SmartViewDateField | null;
  readonly datePreset?: SmartViewDatePreset | null;
  readonly dateFrom?: string | null;
  readonly dateTo?: string | null;
}
// endregion B9b

// region B3e
export const MAX_ELEMENT_NAME_LENGTH = 80;
export const MAX_ELEMENT_STROKES = 500;
export const MAX_ELEMENT_BYTES = 262_144;
export const MAX_LIBRARY_ELEMENTS = 200;
export const MAX_LIBRARY_ELEMENT_BYTES = 4_194_304;

export type ElementLimitKind = 'tooLarge' | 'limitReached';

export class ElementLimitError extends RangeError {
  readonly kind: ElementLimitKind;

  constructor(kind: ElementLimitKind, message: string) {
    super(message);
    this.name = 'ElementLimitError';
    this.kind = kind;
  }
}

export interface ElementBounds {
  readonly w: number;
  readonly h: number;
}

export interface ElementRecord {
  readonly id: string;
  readonly name: string;
  readonly createdAt: HlcTimestamp;
  readonly order: string;
  readonly bounds: ElementBounds;
  readonly strokes: readonly Uint8Array[];
}

export interface CreateElementInput {
  readonly id?: string;
  readonly name: string;
  readonly order?: string;
  readonly bounds: ElementBounds;
  readonly strokes: readonly Uint8Array[];
}

export interface ElementPatch {
  readonly name?: string;
  readonly order?: string;
}

export interface ImportElementInput {
  readonly id: string;
  readonly name: string;
  readonly order: string;
  readonly createdAt: HlcTimestamp;
  readonly bounds: ElementBounds;
  readonly strokes: readonly Uint8Array[];
}
// endregion B3e

export interface LibraryChange {
  readonly metaChanged: boolean;
  readonly notebooks: IdDiff;
  readonly folders: IdDiff;
  readonly tags: IdDiff;
  // region B9b
  readonly smartViews: IdDiff;
  // endregion B9b
  // region B3e
  readonly elements: IdDiff;
  // endregion B3e
  readonly origin: OriginKind;
}

export type LibraryTarget = string | { readonly kind: 'notebook' | 'folder'; readonly id: string };

export interface LibraryNotebooksApi {
  get(id: string): NotebookEntry | null;
  list(options?: NotebookListOptions): NotebookEntry[];
  create(input: CreateNotebookInput | string, origin?: WriteOrigin): NotebookEntry;
  update(id: string, patch: NotebookPatch, origin?: WriteOrigin): NotebookEntry | null;
  move(
    id: string,
    folderId: string | null,
    order?: string,
    origin?: WriteOrigin,
  ): NotebookEntry | null;
  addTag(id: string, tagId: string, origin?: WriteOrigin): void;
  removeTag(id: string, tagId: string, origin?: WriteOrigin): void;
  setTags(id: string, tagIds: readonly string[], origin?: WriteOrigin): void;
  trash(id: string, origin?: WriteOrigin): void;
  restore(id: string, origin?: WriteOrigin): void;
  markPurged(id: string, origin?: WriteOrigin): void;
  clearVoidMarker(id: string, origin?: WriteOrigin): void;
}

export interface LibraryFoldersApi {
  get(id: string): FolderRecord | null;
  list(options?: ListFilterOptions): FolderRecord[];
  create(input: CreateFolderInput, origin?: WriteOrigin): FolderRecord;
  update(id: string, patch: FolderPatch, origin?: WriteOrigin): FolderRecord | null;
  move(
    id: string,
    parentId: string | null,
    order?: string,
    origin?: WriteOrigin,
  ): FolderRecord | null;
  canMove(id: string, newParentId: string | null): boolean;
  trash(id: string, options?: { readonly cascade?: boolean; readonly origin?: WriteOrigin }): void;
  restore(
    id: string,
    options?: { readonly cascade?: boolean; readonly origin?: WriteOrigin },
  ): void;
  markPurged(id: string, origin?: WriteOrigin): void;
  clearVoidMarker(id: string, origin?: WriteOrigin): void;
}

export interface LibraryTagsApi {
  get(id: string): TagRecord | null;
  list(): TagRecord[];
  create(input: CreateTagInput, origin?: WriteOrigin): TagRecord;
  update(id: string, patch: TagPatch, origin?: WriteOrigin): TagRecord | null;
  move(id: string, order: string, origin?: WriteOrigin): TagRecord | null;
  delete(id: string, origin?: WriteOrigin): void;
}

// region B9b
export interface LibrarySmartViewsApi {
  get(id: string): SmartViewRecord | null;
  list(): SmartViewRecord[];
  create(input: CreateSmartViewInput, origin?: WriteOrigin): SmartViewRecord;
  update(id: string, patch: SmartViewPatch, origin?: WriteOrigin): SmartViewRecord | null;
  move(id: string, order: string, origin?: WriteOrigin): SmartViewRecord | null;
  delete(id: string, origin?: WriteOrigin): void;
}
// endregion B9b

// region B3e
export interface LibraryElementsApi {
  get(id: string): ElementRecord | null;
  list(): ElementRecord[];
  create(input: CreateElementInput, origin?: WriteOrigin): ElementRecord;
  /** Cap-free writer for backup import (E6) and Delete-Undo restoration (Nit 14). Skips existing ids and 0-stroke records. */
  importRecord(input: ImportElementInput, origin?: WriteOrigin): ElementRecord | null;
  update(id: string, patch: ElementPatch, origin?: WriteOrigin): ElementRecord | null;
  move(id: string, order: string, origin?: WriteOrigin): ElementRecord | null;
  delete(id: string, origin?: WriteOrigin): void;
}
// endregion B3e

export interface LibraryAccessor {
  meta(): LibraryMeta | null;
  ensureMeta(origin?: WriteOrigin): LibraryMeta;
  readonly notebooks: LibraryNotebooksApi;
  readonly folders: LibraryFoldersApi;
  readonly tags: LibraryTagsApi;
  // region B9b
  readonly smartViews: LibrarySmartViewsApi;
  // endregion B9b
  // region B3e
  readonly elements: LibraryElementsApi;
  // endregion B3e
  /** Convenience alias for `notebooks.create` (including B11's `create(existingId)` orphan re-link). */
  create(input: CreateNotebookInput | string, origin?: WriteOrigin): NotebookEntry;
  touchModified(notebookId: string, atMs?: number, origin?: WriteOrigin): void;
  trash(target: LibraryTarget, origin?: WriteOrigin): void;
  restore(target: LibraryTarget, origin?: WriteOrigin): void;
  markPurged(target: LibraryTarget, origin?: WriteOrigin): void;
  clearVoidMarker(target: LibraryTarget, origin?: WriteOrigin): void;
  listTrash(): TrashItem[];
  findRecoveredFrom(oldId: string): NotebookEntry | null;
  observe(cb: (change: LibraryChange) => void): Unsubscribe;
}

/**
 * Computes cycle-free folder parent mappings (ADR-0003 §2):
 * In any cycle, the folder with the lexicographically greatest ID has its effective parent broken to `null`.
 */
export function resolveFolderCycles(rawParents: ReadonlyMap<string, string | null>): {
  readonly effectiveParents: Map<string, string | null>;
  readonly brokenToRoot: Set<string>;
} {
  const effectiveParents = new Map<string, string | null>(rawParents);
  const brokenToRoot = new Set<string>();
  const globallyVisited = new Set<string>();

  const sortedIds = [...rawParents.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const startId of sortedIds) {
    if (globallyVisited.has(startId)) {
      continue;
    }
    const path: string[] = [];
    const indexInPath = new Map<string, number>();
    let curr: string | null = startId;

    while (curr !== null && rawParents.has(curr)) {
      if (brokenToRoot.has(curr)) {
        break;
      }
      const cycleStartIdx = indexInPath.get(curr);
      if (cycleStartIdx !== undefined) {
        const cycle = path.slice(cycleStartIdx);
        let maxId = cycle[0] ?? curr;
        for (const nodeId of cycle) {
          if (nodeId > maxId) {
            maxId = nodeId;
          }
        }
        brokenToRoot.add(maxId);
        effectiveParents.set(maxId, null);
        break;
      }
      if (globallyVisited.has(curr)) {
        break;
      }
      indexInPath.set(curr, path.length);
      path.push(curr);
      curr = effectiveParents.get(curr) ?? null;
    }

    for (const visitedId of path) {
      globallyVisited.add(visitedId);
    }
  }

  return { effectiveParents, brokenToRoot };
}

/**
 * Pure check for whether moving `folderId` under `newParentId` preserves an acyclic folder tree.
 */
export function canMoveFolder(
  folders: Iterable<{ readonly id: string; readonly parent: string | null }>,
  folderId: string,
  newParentId: string | null,
): boolean {
  if (newParentId === null) {
    return true;
  }
  if (newParentId === folderId) {
    return false;
  }
  const rawParents = new Map<string, string | null>();
  for (const f of folders) {
    rawParents.set(f.id, f.parent);
  }
  if (!rawParents.has(newParentId)) {
    return false;
  }
  const { effectiveParents } = resolveFolderCycles(rawParents);
  let curr: string | null = newParentId;
  const seen = new Set<string>();
  while (curr !== null) {
    if (curr === folderId) {
      return false;
    }
    if (seen.has(curr)) {
      return false;
    }
    seen.add(curr);
    curr = effectiveParents.get(curr) ?? null;
  }
  return true;
}

function shouldIncludeEntry(entry: TrashFields, options?: ListFilterOptions): boolean {
  if (isPurgeValid(entry)) {
    return options?.includePurged === true;
  }
  if (isTrashed(entry)) {
    return options?.includeTrashed === true;
  }
  return true;
}

export function libraryOf(doc: Y.Doc, ctx: ModelContext): LibraryAccessor {
  const DOC_ID = 'lib' as const;
  const metaMap = doc.getMap<unknown>('meta');
  const foldersMap = doc.getMap<unknown>('folders');
  const notebooksMap = doc.getMap<unknown>('notebooks');
  const tagsMap = doc.getMap<unknown>('tags');
  // region B9b
  const smartViewsMap = doc.getMap<unknown>('smartViews');
  // endregion B9b
  // region B3e
  const elementsMap = doc.getMap<unknown>('elements');
  // endregion B3e

  function ensureMetaFieldsInTx(): void {
    if (!metaMap.has('schema')) {
      metaMap.set('schema', CURRENT_SCHEMA.lib);
    }
    if (!metaMap.has('createdAt')) {
      metaMap.set('createdAt', ctx.hlc.now());
    }
  }

  function readRawFolderParents(): Map<string, string | null> {
    const raw = new Map<string, string | null>();
    foldersMap.forEach((val, id) => {
      if (val instanceof Y.Map) {
        const parent = readNullableString(val.get('parent'));
        raw.set(id, parent);
      }
    });
    return raw;
  }

  function repairBrokenFolderCyclesInTx(brokenToRoot: ReadonlySet<string>): void {
    for (const id of brokenToRoot) {
      const m = foldersMap.get(id);
      if (m instanceof Y.Map && m.get('parent') !== null) {
        m.set('parent', null);
      }
    }
  }

  function readFolderEntry(
    id: string,
    raw: unknown,
    effectiveParents: ReadonlyMap<string, string | null>,
  ): FolderRecord | null {
    if (!isYMap(raw)) {
      return null;
    }
    const orderRaw = raw.get('order');
    const order = isValidOrderKey(orderRaw) ? orderRaw : 'a0';
    const color = readOptionalString(raw.get('color'));
    const parent = effectiveParents.get(id) ?? null;
    const createdAt = readObservedHlc(raw.get('createdAt'), ctx.hlc);
    const trash = readTrashFields(raw, ctx.hlc);
    return {
      id,
      name: readString(raw.get('name'), 'Untitled'),
      parent,
      order,
      ...(color !== undefined ? { color } : {}),
      createdAt,
      ...trash,
    };
  }

  function readNotebookEntry(id: string, raw: unknown): NotebookEntry | null {
    if (!isYMap(raw)) {
      return null;
    }
    const orderRaw = raw.get('order');
    const order = isValidOrderKey(orderRaw) ? orderRaw : 'a0';
    const tagsVal = raw.get('tags');
    const tagIds: string[] = [];
    if (isYMap(tagsVal)) {
      tagsVal.forEach((flag, tagId) => {
        if (flag === true) {
          tagIds.push(tagId);
        }
      });
      tagIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }

    const modifiedVal = raw.get('modified');
    const modified: Record<string, number> = {};
    let lastModifiedMs: number | null = null;
    if (isYMap(modifiedVal)) {
      modifiedVal.forEach((msVal, devId) => {
        if (typeof msVal === 'number' && Number.isFinite(msVal) && msVal >= 0) {
          modified[devId] = msVal;
          if (lastModifiedMs === null || msVal > lastModifiedMs) {
            lastModifiedMs = msVal;
          }
        }
      });
    }

    const createdAt = readObservedHlc(raw.get('createdAt'), ctx.hlc);
    const recoveredFrom = readOptionalString(raw.get('recoveredFrom'));
    const trash = readTrashFields(raw, ctx.hlc);

    return {
      id,
      title: readString(raw.get('title'), 'Untitled'),
      folder: readNullableString(raw.get('folder')),
      order,
      cover: raw.has('cover') ? raw.get('cover') : { kind: 'page1' },
      starred: readBoolean(raw.get('starred'), false),
      tags: tagIds,
      createdAt,
      pageCount: readNonNegativeInt(raw.get('pageCount'), 0),
      modified,
      lastModifiedMs,
      ...(recoveredFrom !== undefined ? { recoveredFrom } : {}),
      ...trash,
    };
  }

  function readTagEntry(id: string, raw: unknown): TagRecord | null {
    if (!isYMap(raw)) {
      return null;
    }
    const orderRaw = raw.get('order');
    return {
      id,
      name: readString(raw.get('name'), 'tag'),
      color: readString(raw.get('color'), '#9373D1'),
      order: isValidOrderKey(orderRaw) ? orderRaw : 'a0',
    };
  }

  // region B9b
  function readValidYmd(val: unknown): string | null {
    if (typeof val !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
      return null;
    }
    const [yStr, mStr, dStr] = val.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const d = Number(dStr);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
      return null;
    }
    return val;
  }

  function readSmartViewEntry(id: string, raw: unknown): SmartViewRecord | null {
    if (!isYMap(raw)) {
      return null;
    }
    const rawName = raw.get('name');
    const name =
      typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : 'Smart View';
    const orderRaw = raw.get('order');
    const order = isValidOrderKey(orderRaw) ? orderRaw : 'a0';
    const createdAt = readObservedHlc(raw.get('createdAt'), ctx.hlc);

    const tagsVal = raw.get('tags');
    const tagIds: string[] = [];
    if (isYMap(tagsVal)) {
      tagsVal.forEach((flag, tagId) => {
        if (flag === true) {
          tagIds.push(tagId);
        }
      });
      tagIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }

    const rawTagMode = raw.get('tagMode');
    const tagMode: SmartViewTagMode = rawTagMode === 'all' ? 'all' : 'any';

    const rawStarred = raw.get('starred');
    const starred: boolean | null = typeof rawStarred === 'boolean' ? rawStarred : null;

    const rawDateField = raw.get('dateField');
    const dateField: SmartViewDateField | null =
      rawDateField === 'edited' || rawDateField === 'created' ? rawDateField : null;

    const rawDatePreset = raw.get('datePreset');
    const datePreset: SmartViewDatePreset | null =
      rawDatePreset === 'today' ||
      rawDatePreset === 'last7d' ||
      rawDatePreset === 'last30d' ||
      rawDatePreset === 'custom'
        ? rawDatePreset
        : null;

    return {
      id,
      name,
      order,
      createdAt,
      tags: tagIds,
      tagMode,
      starred,
      dateField,
      datePreset,
      dateFrom: readValidYmd(raw.get('dateFrom')),
      dateTo: readValidYmd(raw.get('dateTo')),
    };
  }

  function syncSmartViewTagsInTx(m: Y.Map<unknown>, tagIds: readonly string[]): void {
    const existingTags = m.get('tags');
    let typedTags: Y.Map<unknown>;
    if (isYMap(existingTags)) {
      typedTags = existingTags;
    } else {
      typedTags = new Y.Map<unknown>();
      m.set('tags', typedTags);
    }
    const nextSet = new Set(tagIds);
    const toDelete: string[] = [];
    typedTags.forEach((_v, k) => {
      if (!nextSet.has(k)) {
        toDelete.push(k);
      }
    });
    for (const k of toDelete) {
      typedTags.delete(k);
    }
    for (const k of nextSet) {
      if (typedTags.get(k) !== true) {
        typedTags.set(k, true);
      }
    }
  }

  function applySmartViewTagDeltaInTx(
    m: Y.Map<unknown>,
    tagsAdded?: readonly string[],
    tagsRemoved?: readonly string[],
  ): void {
    const existingTags = m.get('tags');
    if (tagsRemoved && tagsRemoved.length > 0 && isYMap(existingTags)) {
      for (const k of tagsRemoved) {
        existingTags.delete(k);
      }
    }
    if (tagsAdded && tagsAdded.length > 0) {
      let typedTags: Y.Map<unknown>;
      if (isYMap(existingTags)) {
        typedTags = existingTags;
      } else {
        typedTags = new Y.Map<unknown>();
        m.set('tags', typedTags);
      }
      for (const k of tagsAdded) {
        if (typedTags.get(k) !== true) {
          typedTags.set(k, true);
        }
      }
    }
  }
  // endregion B9b

  // region B3e
  function normalizeElementName(raw: unknown): string {
    if (typeof raw !== 'string') {
      return 'Element';
    }
    let clamped = raw.trim().slice(0, MAX_ELEMENT_NAME_LENGTH);
    if (clamped.length > 0) {
      const last = clamped.charCodeAt(clamped.length - 1);
      if (last >= 0xd800 && last <= 0xdbff) {
        clamped = clamped.slice(0, -1);
      }
    }
    clamped = clamped.trim();
    return clamped.length > 0 ? clamped : 'Element';
  }

  function readElementEntry(id: string, raw: unknown): ElementRecord | null {
    if (!isYMap(raw)) {
      return null;
    }
    const rawOrder = readString(raw.get('order'), 'a0');
    const order = isValidOrderKey(rawOrder) ? rawOrder : 'a0';
    const rawBounds = raw.get('bounds');
    const bounds: ElementBounds = isPlainObject(rawBounds)
      ? {
          w: readPositiveFiniteNumber(rawBounds.w, 1),
          h: readPositiveFiniteNumber(rawBounds.h, 1),
        }
      : { w: 1, h: 1 };
    const rawStrokes = raw.get('strokes');
    const strokes: Uint8Array[] = [];
    if (isYArray(rawStrokes)) {
      for (const item of rawStrokes.toArray()) {
        if (item instanceof Uint8Array) {
          strokes.push(item);
        }
      }
    }
    return {
      id,
      name: normalizeElementName(raw.get('name')),
      createdAt: readObservedHlc(raw.get('createdAt'), ctx.hlc),
      order,
      bounds,
      strokes,
    };
  }
  // endregion B3e

  function applyMarkPurgedOnMap(entryMap: Y.Map<unknown>): boolean {
    const trash = readTrashFields(entryMap, ctx.hlc);
    if (isPurgeValid(trash)) {
      return false;
    }
    if (trash.deletedAt === undefined) {
      throw new Error('Cannot mark an active (non-trashed) entry as purged.');
    }
    entryMap.set('purgedAt', ctx.hlc.now());
    entryMap.set('purgeOf', { ms: trash.deletedAt.ms, counter: trash.deletedAt.counter });
    return true;
  }

  function applyClearVoidMarkerOnMap(entryMap: Y.Map<unknown>): boolean {
    let changed = false;
    if (entryMap.has('purgedAt')) {
      entryMap.delete('purgedAt');
      changed = true;
    }
    if (entryMap.has('purgeOf')) {
      entryMap.delete('purgeOf');
      changed = true;
    }
    return changed;
  }

  function collectSubtreeFolderIds(
    rootFolderId: string,
    effectiveParents: ReadonlyMap<string, string | null>,
  ): Set<string> {
    const result = new Set<string>([rootFolderId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [id, parent] of effectiveParents) {
        if (parent !== null && result.has(parent) && !result.has(id)) {
          result.add(id);
          grew = true;
        }
      }
    }
    return result;
  }

  const foldersApi: LibraryFoldersApi = {
    get(id: string): FolderRecord | null {
      const raw = foldersMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const { effectiveParents } = resolveFolderCycles(readRawFolderParents());
      return readFolderEntry(id, raw, effectiveParents);
    },

    list(options?: ListFilterOptions): FolderRecord[] {
      const { effectiveParents } = resolveFolderCycles(readRawFolderParents());
      const list: FolderRecord[] = [];
      foldersMap.forEach((raw, id) => {
        const rec = readFolderEntry(id, raw, effectiveParents);
        if (rec !== null && shouldIncludeEntry(rec, options)) {
          list.push(rec);
        }
      });
      list.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return list;
    },

    create(input: CreateFolderInput, origin: WriteOrigin = LOCAL_ORIGIN): FolderRecord {
      assertWritable(ctx, DOC_ID);
      const id = input.id ?? ctx.ids.newId();
      const parent = input.parent ?? null;
      if (parent !== null && !this.canMove(id, parent)) {
        throw new FolderCycleError(id, parent);
      }

      const existingSiblings = this.list().filter((f) => f.parent === parent);
      const lastOrder = existingSiblings[existingSiblings.length - 1]?.order ?? null;
      const order = input.order ?? orderBetween(lastOrder, null);
      const createdAt = input.createdAt ?? ctx.hlc.now();

      const { brokenToRoot } = resolveFolderCycles(readRawFolderParents());
      doc.transact(() => {
        ensureMetaFieldsInTx();
        if (origin === LOCAL_ORIGIN) {
          repairBrokenFolderCyclesInTx(brokenToRoot);
        }
        const existing = foldersMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          foldersMap.set(id, m);
        }
        setMapFieldIfChanged(m, 'name', input.name);
        setMapFieldIfChanged(m, 'parent', parent);
        if (!m.has('order') || input.order !== undefined) {
          setMapFieldIfChanged(m, 'order', order);
        }
        if (input.color !== undefined) {
          setMapFieldIfChanged(m, 'color', input.color);
        }
        if (!m.has('createdAt')) {
          m.set('createdAt', createdAt);
        }
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created folder entry must exist');
      return created;
    },

    update(
      id: string,
      patch: FolderPatch,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): FolderRecord | null {
      assertWritable(ctx, DOC_ID);
      const existing = foldersMap.get(id);
      if (!isYMap(existing)) {
        return null;
      }
      const m = existing;
      if (patch.parent !== undefined && !this.canMove(id, patch.parent)) {
        throw new FolderCycleError(id, String(patch.parent));
      }

      const { brokenToRoot } = resolveFolderCycles(readRawFolderParents());
      doc.transact(() => {
        if (origin === LOCAL_ORIGIN) {
          repairBrokenFolderCyclesInTx(brokenToRoot);
        }
        if (patch.name !== undefined) {
          setMapFieldIfChanged(m, 'name', patch.name);
        }
        if (patch.parent !== undefined) {
          setMapFieldIfChanged(m, 'parent', patch.parent);
        }
        if (patch.order !== undefined) {
          setMapFieldIfChanged(m, 'order', patch.order);
        }
        if ('color' in patch) {
          setMapFieldIfChanged(m, 'color', patch.color);
        }
      }, origin);

      return this.get(id);
    },

    move(
      id: string,
      parentId: string | null,
      order?: string,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): FolderRecord | null {
      assertWritable(ctx, DOC_ID);
      const existing = foldersMap.get(id);
      if (!(existing instanceof Y.Map)) {
        return null;
      }
      if (!this.canMove(id, parentId)) {
        throw new FolderCycleError(id, String(parentId));
      }

      const m = existing as Y.Map<unknown>;
      const targetOrder =
        order ??
        (() => {
          const siblings = this.list().filter((f) => f.parent === parentId && f.id !== id);
          const last = siblings[siblings.length - 1]?.order ?? null;
          return orderBetween(last, null);
        })();

      const { brokenToRoot } = resolveFolderCycles(readRawFolderParents());
      doc.transact(() => {
        if (origin === LOCAL_ORIGIN) {
          repairBrokenFolderCyclesInTx(brokenToRoot);
        }
        setMapFieldIfChanged(m, 'parent', parentId);
        setMapFieldIfChanged(m, 'order', targetOrder);
      }, origin);

      return this.get(id);
    },

    canMove(id: string, newParentId: string | null): boolean {
      const rawParents = readRawFolderParents();
      const entries: { id: string; parent: string | null }[] = [];
      for (const [fid, parent] of rawParents) {
        entries.push({ id: fid, parent });
      }
      return canMoveFolder(entries, id, newParentId);
    },

    trash(id: string, options): void {
      assertWritable(ctx, DOC_ID);
      const existing = foldersMap.get(id);
      if (!(existing instanceof Y.Map)) {
        return;
      }
      const origin = options?.origin ?? LOCAL_ORIGIN;
      const cascade = options?.cascade ?? true;
      const { effectiveParents } = resolveFolderCycles(readRawFolderParents());
      const targetFolders = cascade ? collectSubtreeFolderIds(id, effectiveParents) : new Set([id]);
      const stamp = ctx.hlc.now();

      doc.transact(() => {
        for (const fid of targetFolders) {
          const fm = foldersMap.get(fid);
          if (fm instanceof Y.Map) {
            const trash = readTrashFields(fm as Y.Map<unknown>, ctx.hlc);
            if (!isPurgeValid(trash) && trash.deletedAt === undefined) {
              (fm as Y.Map<unknown>).set('deletedAt', stamp);
            }
          }
        }
        if (cascade) {
          notebooksMap.forEach((rawNb) => {
            if (rawNb instanceof Y.Map) {
              const nbMap = rawNb as Y.Map<unknown>;
              const folder = readNullableString(nbMap.get('folder'));
              const trash = readTrashFields(nbMap, ctx.hlc);
              if (
                folder !== null &&
                targetFolders.has(folder) &&
                !isPurgeValid(trash) &&
                trash.deletedAt === undefined
              ) {
                nbMap.set('deletedAt', stamp);
              }
            }
          });
        }
      }, origin);
    },

    restore(id: string, options): void {
      assertWritable(ctx, DOC_ID);
      const existing = foldersMap.get(id);
      if (!(existing instanceof Y.Map)) {
        return;
      }
      const origin = options?.origin ?? LOCAL_ORIGIN;
      const cascade = options?.cascade ?? true;
      const { effectiveParents } = resolveFolderCycles(readRawFolderParents());
      const targetFolders = cascade ? collectSubtreeFolderIds(id, effectiveParents) : new Set([id]);

      doc.transact(() => {
        const rootMap = existing as Y.Map<unknown>;
        const rootParentId = effectiveParents.get(id) ?? null;
        if (rootParentId !== null) {
          const parentRaw = foldersMap.get(rootParentId);
          if (
            !(parentRaw instanceof Y.Map) ||
            isPurgeValid(readTrashFields(parentRaw as Y.Map<unknown>, ctx.hlc))
          ) {
            rootMap.set('parent', null);
          }
        }
        for (const fid of targetFolders) {
          const fm = foldersMap.get(fid);
          if (fm instanceof Y.Map) {
            const fMap = fm as Y.Map<unknown>;
            const trash = readTrashFields(fMap, ctx.hlc);
            if ((fid === id || !isPurgeValid(trash)) && fMap.has('deletedAt')) {
              fMap.delete('deletedAt');
            }
          }
        }
        if (cascade) {
          notebooksMap.forEach((rawNb) => {
            if (rawNb instanceof Y.Map) {
              const nbMap = rawNb as Y.Map<unknown>;
              const folder = readNullableString(nbMap.get('folder'));
              const trash = readTrashFields(nbMap, ctx.hlc);
              if (
                folder !== null &&
                targetFolders.has(folder) &&
                !isPurgeValid(trash) &&
                nbMap.has('deletedAt')
              ) {
                nbMap.delete('deletedAt');
              }
            }
          });
        }
      }, origin);
    },

    markPurged(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = foldersMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const entryMap = raw as Y.Map<unknown>;
      const trash = readTrashFields(entryMap, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      if (trash.deletedAt === undefined) {
        throw new Error(`Folder "${id}" must be trashed before calling markPurged.`);
      }
      doc.transact(() => {
        applyMarkPurgedOnMap(entryMap);
      }, origin);
    },

    clearVoidMarker(id: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = foldersMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const entryMap = raw as Y.Map<unknown>;
      if (!entryMap.has('purgedAt') && !entryMap.has('purgeOf')) {
        return;
      }
      doc.transact(() => {
        applyClearVoidMarkerOnMap(entryMap);
      }, origin);
    },
  };

  const notebooksApi: LibraryNotebooksApi = {
    get(id: string): NotebookEntry | null {
      return readNotebookEntry(id, notebooksMap.get(id));
    },

    list(options?: NotebookListOptions): NotebookEntry[] {
      const list: NotebookEntry[] = [];
      notebooksMap.forEach((raw, id) => {
        const rec = readNotebookEntry(id, raw);
        if (rec === null || !shouldIncludeEntry(rec, options)) {
          return;
        }
        if (options?.folderId !== undefined && rec.folder !== options.folderId) {
          return;
        }
        if (options?.tagId !== undefined && !rec.tags.includes(options.tagId)) {
          return;
        }
        list.push(rec);
      });
      list.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return list;
    },

    create(
      inputOrId: CreateNotebookInput | string,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): NotebookEntry {
      assertWritable(ctx, DOC_ID);
      const input: CreateNotebookInput =
        typeof inputOrId === 'string' ? { id: inputOrId } : inputOrId;
      const id = input.id ?? ctx.ids.newId();
      const folder = input.folder ?? null;
      const siblings = this.list({ folderId: folder });
      const lastOrder = siblings[siblings.length - 1]?.order ?? null;
      const defaultOrder = input.order ?? orderBetween(lastOrder, null);
      const createdAt = input.createdAt ?? ctx.hlc.now();

      doc.transact(() => {
        ensureMetaFieldsInTx();
        const existing = notebooksMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          notebooksMap.set(id, m);
        }

        if (!m.has('title') || input.title !== undefined) {
          setMapFieldIfChanged(m, 'title', input.title ?? 'Untitled');
        }
        if (!m.has('folder') || input.folder !== undefined) {
          setMapFieldIfChanged(m, 'folder', folder);
        }
        if (!m.has('order') || input.order !== undefined) {
          setMapFieldIfChanged(m, 'order', defaultOrder);
        }
        if (!m.has('cover') || input.cover !== undefined) {
          setMapFieldIfChanged(m, 'cover', input.cover ?? { kind: 'page1' });
        }
        if (!m.has('starred') || input.starred !== undefined) {
          setMapFieldIfChanged(m, 'starred', input.starred ?? false);
        }
        if (!m.has('createdAt')) {
          m.set('createdAt', createdAt);
        }
        if (!m.has('pageCount') || input.pageCount !== undefined) {
          setMapFieldIfChanged(m, 'pageCount', input.pageCount ?? 1);
        }
        if (input.recoveredFrom !== undefined) {
          setMapFieldIfChanged(m, 'recoveredFrom', input.recoveredFrom);
        }

        let nbTags = m.get('tags');
        if (!isYMap(nbTags)) {
          nbTags = new Y.Map<unknown>();
          m.set('tags', nbTags);
        }
        if (input.tags !== undefined) {
          for (const tagId of input.tags) {
            (nbTags as Y.Map<unknown>).set(tagId, true);
          }
        }

        if (!isYMap(m.get('modified'))) {
          m.set('modified', new Y.Map<unknown>());
        }
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created notebook entry must exist');
      return created;
    },

    update(
      id: string,
      patch: NotebookPatch,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): NotebookEntry | null {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!isYMap(raw)) {
        return null;
      }
      const m = raw;
      doc.transact(() => {
        if (patch.title !== undefined) {
          setMapFieldIfChanged(m, 'title', patch.title);
        }
        if (patch.folder !== undefined) {
          setMapFieldIfChanged(m, 'folder', patch.folder);
        }
        if (patch.order !== undefined) {
          setMapFieldIfChanged(m, 'order', patch.order);
        }
        if ('cover' in patch && patch.cover !== undefined) {
          setMapFieldIfChanged(m, 'cover', patch.cover);
        }
        if (patch.starred !== undefined) {
          setMapFieldIfChanged(m, 'starred', patch.starred);
        }
        if (patch.pageCount !== undefined) {
          setMapFieldIfChanged(m, 'pageCount', patch.pageCount);
        }
        if ('recoveredFrom' in patch) {
          setMapFieldIfChanged(m, 'recoveredFrom', patch.recoveredFrom);
        }
      }, origin);

      return this.get(id);
    },

    move(
      id: string,
      folderId: string | null,
      order?: string,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): NotebookEntry | null {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const targetOrder =
        order ??
        (() => {
          const siblings = this.list({ folderId }).filter((n) => n.id !== id);
          const last = siblings[siblings.length - 1]?.order ?? null;
          return orderBetween(last, null);
        })();
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        setMapFieldIfChanged(m, 'folder', folderId);
        setMapFieldIfChanged(m, 'order', targetOrder);
      }, origin);
      return this.get(id);
    },

    addTag(id: string, tagId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        let nbTags = m.get('tags');
        if (!(nbTags instanceof Y.Map)) {
          nbTags = new Y.Map<unknown>();
          m.set('tags', nbTags);
        }
        const tagMap = nbTags as Y.Map<unknown>;
        if (tagMap.get(tagId) !== true) {
          tagMap.set(tagId, true);
        }
      }, origin);
    },

    removeTag(id: string, tagId: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const nbTags = (raw as Y.Map<unknown>).get('tags');
      if (!(nbTags instanceof Y.Map) || !nbTags.has(tagId)) {
        return;
      }
      doc.transact(() => {
        nbTags.delete(tagId);
      }, origin);
    },

    setTags(id: string, tagIds: readonly string[], origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const m = raw as Y.Map<unknown>;
      const desired = new Set(tagIds);
      doc.transact(() => {
        let nbTags = m.get('tags');
        if (!(nbTags instanceof Y.Map)) {
          nbTags = new Y.Map<unknown>();
          m.set('tags', nbTags);
        }
        const tagMap = nbTags as Y.Map<unknown>;
        for (const existingKey of [...tagMap.keys()]) {
          if (!desired.has(existingKey)) {
            tagMap.delete(existingKey);
          }
        }
        for (const tagId of desired) {
          if (tagMap.get(tagId) !== true) {
            tagMap.set(tagId, true);
          }
        }
      }, origin);
    },

    trash(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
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

    restore(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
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

    markPurged(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const entryMap = raw as Y.Map<unknown>;
      const trash = readTrashFields(entryMap, ctx.hlc);
      if (isPurgeValid(trash)) {
        return;
      }
      if (trash.deletedAt === undefined) {
        throw new Error(`Notebook "${id}" must be trashed before calling markPurged.`);
      }
      doc.transact(() => {
        applyMarkPurgedOnMap(entryMap);
      }, origin);
    },

    clearVoidMarker(id: string, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return;
      }
      const entryMap = raw as Y.Map<unknown>;
      if (!entryMap.has('purgedAt') && !entryMap.has('purgeOf')) {
        return;
      }
      doc.transact(() => {
        applyClearVoidMarkerOnMap(entryMap);
      }, origin);
    },
  };

  const tagsApi: LibraryTagsApi = {
    get(id: string): TagRecord | null {
      return readTagEntry(id, tagsMap.get(id));
    },

    list(): TagRecord[] {
      const list: TagRecord[] = [];
      tagsMap.forEach((raw, id) => {
        const rec = readTagEntry(id, raw);
        if (rec !== null) {
          list.push(rec);
        }
      });
      list.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return list;
    },

    create(input: CreateTagInput, origin: WriteOrigin = LOCAL_ORIGIN): TagRecord {
      assertWritable(ctx, DOC_ID);
      const id = input.id ?? ctx.ids.newId();
      const existingList = this.list();
      const lastOrder = existingList[existingList.length - 1]?.order ?? null;
      const order = input.order ?? orderBetween(lastOrder, null);

      doc.transact(() => {
        ensureMetaFieldsInTx();
        const existing = tagsMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          tagsMap.set(id, m);
        }
        setMapFieldIfChanged(m, 'name', input.name);
        setMapFieldIfChanged(m, 'color', input.color ?? '#9373D1');
        if (!m.has('order') || input.order !== undefined) {
          setMapFieldIfChanged(m, 'order', order);
        }
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created tag entry must exist');
      return created;
    },

    update(id: string, patch: TagPatch, origin: WriteOrigin = LOCAL_ORIGIN): TagRecord | null {
      assertWritable(ctx, DOC_ID);
      const raw = tagsMap.get(id);
      if (!(raw instanceof Y.Map)) {
        return null;
      }
      const m = raw as Y.Map<unknown>;
      doc.transact(() => {
        if (patch.name !== undefined) {
          setMapFieldIfChanged(m, 'name', patch.name);
        }
        if (patch.color !== undefined) {
          setMapFieldIfChanged(m, 'color', patch.color);
        }
        if (patch.order !== undefined) {
          setMapFieldIfChanged(m, 'order', patch.order);
        }
      }, origin);
      return this.get(id);
    },

    move(id: string, order: string, origin: WriteOrigin = LOCAL_ORIGIN): TagRecord | null {
      return this.update(id, { order }, origin);
    },

    delete(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (!tagsMap.has(id)) {
        return;
      }
      doc.transact(() => {
        tagsMap.delete(id);
        notebooksMap.forEach((rawNb) => {
          if (rawNb instanceof Y.Map) {
            const nbTags = (rawNb as Y.Map<unknown>).get('tags');
            if (nbTags instanceof Y.Map && nbTags.has(id)) {
              nbTags.delete(id);
            }
          }
        });
      }, origin);
    },
  };

  // region B9b
  const smartViewsApi: LibrarySmartViewsApi = {
    get(id: string): SmartViewRecord | null {
      return readSmartViewEntry(id, smartViewsMap.get(id));
    },

    list(): SmartViewRecord[] {
      const list: SmartViewRecord[] = [];
      smartViewsMap.forEach((raw, id) => {
        const rec = readSmartViewEntry(id, raw);
        if (rec !== null) {
          list.push(rec);
        }
      });
      list.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return list;
    },

    create(input: CreateSmartViewInput, origin: WriteOrigin = LOCAL_ORIGIN): SmartViewRecord {
      assertWritable(ctx, DOC_ID);
      const id = input.id ?? ctx.ids.newId();
      const existingList = this.list();
      const lastOrder = existingList[existingList.length - 1]?.order ?? null;
      const order = input.order ?? orderBetween(lastOrder, null);
      invariant(isValidOrderKey(order), 'Invalid order key');

      doc.transact(() => {
        ensureMetaFieldsInTx();
        const existing = smartViewsMap.get(id);
        let m: Y.Map<unknown>;
        if (isYMap(existing)) {
          m = existing;
        } else {
          m = new Y.Map<unknown>();
          smartViewsMap.set(id, m);
        }
        const trimmedName = input.name.trim() || 'Smart View';
        setMapFieldIfChanged(m, 'name', trimmedName);
        if (!m.has('order') || input.order !== undefined) {
          setMapFieldIfChanged(m, 'order', order);
        }
        if (!m.has('createdAt')) {
          m.set('createdAt', ctx.hlc.now());
        }
        syncSmartViewTagsInTx(m, input.tags ?? []);
        setMapFieldIfChanged(m, 'tagMode', input.tagMode ?? 'any');
        setMapFieldIfChanged(m, 'starred', input.starred ?? null);
        setMapFieldIfChanged(m, 'dateField', input.dateField ?? null);
        setMapFieldIfChanged(m, 'datePreset', input.datePreset ?? null);
        setMapFieldIfChanged(m, 'dateFrom', readValidYmd(input.dateFrom ?? null));
        setMapFieldIfChanged(m, 'dateTo', readValidYmd(input.dateTo ?? null));
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created smart view entry must exist');
      return created;
    },

    update(
      id: string,
      patch: SmartViewPatch,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): SmartViewRecord | null {
      assertWritable(ctx, DOC_ID);
      const raw = smartViewsMap.get(id);
      if (!isYMap(raw)) {
        return null;
      }
      const m = raw;
      if (patch.order !== undefined) {
        invariant(isValidOrderKey(patch.order), 'Invalid order key');
      }
      doc.transact(() => {
        if (patch.name !== undefined) {
          setMapFieldIfChanged(m, 'name', patch.name.trim() || 'Smart View');
        }
        if (patch.order !== undefined) {
          setMapFieldIfChanged(m, 'order', patch.order);
        }
        if (
          (patch.tagsAdded !== undefined && patch.tagsAdded.length > 0) ||
          (patch.tagsRemoved !== undefined && patch.tagsRemoved.length > 0)
        ) {
          applySmartViewTagDeltaInTx(m, patch.tagsAdded, patch.tagsRemoved);
        }
        if (patch.tagMode !== undefined) {
          setMapFieldIfChanged(m, 'tagMode', patch.tagMode);
        }
        if (patch.starred !== undefined) {
          setMapFieldIfChanged(m, 'starred', patch.starred);
        }
        if (patch.dateField !== undefined) {
          setMapFieldIfChanged(m, 'dateField', patch.dateField);
        }
        if (patch.datePreset !== undefined) {
          setMapFieldIfChanged(m, 'datePreset', patch.datePreset);
        }
        if (patch.dateFrom !== undefined) {
          setMapFieldIfChanged(m, 'dateFrom', readValidYmd(patch.dateFrom));
        }
        if (patch.dateTo !== undefined) {
          setMapFieldIfChanged(m, 'dateTo', readValidYmd(patch.dateTo));
        }
      }, origin);
      return this.get(id);
    },

    move(id: string, order: string, origin: WriteOrigin = LOCAL_ORIGIN): SmartViewRecord | null {
      return this.update(id, { order }, origin);
    },

    delete(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (!smartViewsMap.has(id)) {
        return;
      }
      doc.transact(() => {
        smartViewsMap.delete(id);
      }, origin);
    },
  };
  // endregion B9b

  // region B3e
  const elementsApi: LibraryElementsApi = {
    get(id: string): ElementRecord | null {
      return readElementEntry(id, elementsMap.get(id));
    },

    list(): ElementRecord[] {
      const list: ElementRecord[] = [];
      elementsMap.forEach((raw, id) => {
        const rec = readElementEntry(id, raw);
        if (rec !== null) {
          list.push(rec);
        }
      });
      list.sort((a, b) => compareOrderAndId(a.order, a.id, b.order, b.id));
      return list;
    },

    create(input: CreateElementInput, origin: WriteOrigin = LOCAL_ORIGIN): ElementRecord {
      assertWritable(ctx, DOC_ID);
      if (
        !Number.isFinite(input.bounds.w) ||
        input.bounds.w <= 0 ||
        !Number.isFinite(input.bounds.h) ||
        input.bounds.h <= 0
      ) {
        throw new RangeError('Element bounds must have positive finite dimensions.');
      }
      if (input.strokes.length === 0) {
        throw new RangeError('Element must contain at least one stroke.');
      }
      if (input.strokes.length > MAX_ELEMENT_STROKES) {
        throw new ElementLimitError(
          'tooLarge',
          `Element exceeds max strokes (${String(MAX_ELEMENT_STROKES)}).`,
        );
      }
      let inputBytes = 0;
      for (const s of input.strokes) {
        inputBytes += s.byteLength;
      }
      if (inputBytes > MAX_ELEMENT_BYTES) {
        throw new ElementLimitError(
          'tooLarge',
          `Element exceeds max bytes (${String(MAX_ELEMENT_BYTES)}).`,
        );
      }

      const existingList = this.list();
      if (existingList.length >= MAX_LIBRARY_ELEMENTS) {
        throw new ElementLimitError(
          'limitReached',
          `Library exceeds max elements (${String(MAX_LIBRARY_ELEMENTS)}).`,
        );
      }
      let existingBytes = 0;
      for (const el of existingList) {
        for (const s of el.strokes) {
          existingBytes += s.byteLength;
        }
      }
      if (existingBytes + inputBytes > MAX_LIBRARY_ELEMENT_BYTES) {
        throw new ElementLimitError(
          'limitReached',
          `Library elements exceed max total bytes (${String(MAX_LIBRARY_ELEMENT_BYTES)}).`,
        );
      }

      const id = input.id ?? ctx.ids.newId();
      const lastOrder = existingList[existingList.length - 1]?.order ?? null;
      const order = input.order ?? orderBetween(lastOrder, null);
      invariant(isValidOrderKey(order), 'Invalid order key');

      doc.transact(() => {
        ensureMetaFieldsInTx();
        const m = new Y.Map<unknown>();
        m.set('name', normalizeElementName(input.name));
        m.set('order', order);
        m.set('createdAt', ctx.hlc.now());
        m.set('bounds', { w: input.bounds.w, h: input.bounds.h });
        const strokesArr = new Y.Array<Uint8Array>();
        strokesArr.push(input.strokes.map((s) => new Uint8Array(s)));
        m.set('strokes', strokesArr);
        elementsMap.set(id, m);
      }, origin);

      const created = this.get(id);
      invariant(created !== null, 'Created element entry must exist');
      return created;
    },

    importRecord(
      input: ImportElementInput,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): ElementRecord | null {
      assertWritable(ctx, DOC_ID);
      if (input.strokes.length === 0 || elementsMap.has(input.id)) {
        return null;
      }
      const order = isValidOrderKey(input.order) ? input.order : 'a0';
      const w = readPositiveFiniteNumber(input.bounds.w, 1);
      const h = readPositiveFiniteNumber(input.bounds.h, 1);
      const createdAt: HlcTimestamp = {
        ms: input.createdAt.ms,
        counter: input.createdAt.counter,
      };
      ctx.hlc.observe(createdAt);

      doc.transact(() => {
        ensureMetaFieldsInTx();
        const m = new Y.Map<unknown>();
        m.set('name', normalizeElementName(input.name));
        m.set('order', order);
        m.set('createdAt', createdAt);
        m.set('bounds', { w, h });
        const strokesArr = new Y.Array<Uint8Array>();
        strokesArr.push(input.strokes.map((s) => new Uint8Array(s)));
        m.set('strokes', strokesArr);
        elementsMap.set(input.id, m);
      }, origin);

      return this.get(input.id);
    },

    update(
      id: string,
      patch: ElementPatch,
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): ElementRecord | null {
      assertWritable(ctx, DOC_ID);
      const raw = elementsMap.get(id);
      if (!isYMap(raw)) {
        return null;
      }
      if (patch.order !== undefined) {
        invariant(isValidOrderKey(patch.order), 'Invalid order key');
      }
      doc.transact(() => {
        if (patch.name !== undefined) {
          setMapFieldIfChanged(raw, 'name', normalizeElementName(patch.name));
        }
        if (patch.order !== undefined) {
          setMapFieldIfChanged(raw, 'order', patch.order);
        }
      }, origin);
      return this.get(id);
    },

    move(id: string, order: string, origin: WriteOrigin = LOCAL_ORIGIN): ElementRecord | null {
      return this.update(id, { order }, origin);
    },

    delete(id: string, origin: WriteOrigin = LOCAL_ORIGIN): void {
      assertWritable(ctx, DOC_ID);
      if (!elementsMap.has(id)) {
        return;
      }
      doc.transact(() => {
        elementsMap.delete(id);
      }, origin);
    },
  };
  // endregion B3e

  function resolveTarget(
    target: LibraryTarget,
  ): { kind: 'notebook' | 'folder'; id: string } | null {
    if (typeof target !== 'string') {
      return target;
    }
    if (notebooksMap.has(target)) {
      return { kind: 'notebook', id: target };
    }
    if (foldersMap.has(target)) {
      return { kind: 'folder', id: target };
    }
    return null;
  }

  return {
    meta(): LibraryMeta | null {
      if (metaMap.size === 0) {
        return null;
      }
      return {
        schema: readNonNegativeInt(metaMap.get('schema'), CURRENT_SCHEMA.lib) || CURRENT_SCHEMA.lib,
        createdAt: readObservedHlc(metaMap.get('createdAt'), ctx.hlc),
      };
    },

    ensureMeta(origin: WriteOrigin = LOCAL_ORIGIN): LibraryMeta {
      if (!metaMap.has('schema') || !metaMap.has('createdAt')) {
        assertWritable(ctx, DOC_ID);
        doc.transact(() => {
          ensureMetaFieldsInTx();
        }, origin);
      }
      const meta = this.meta();
      invariant(meta !== null, 'Library meta must exist after ensureMeta');
      return meta;
    },

    notebooks: notebooksApi,
    folders: foldersApi,
    tags: tagsApi,
    // region B9b
    smartViews: smartViewsApi,
    // endregion B9b
    // region B3e
    elements: elementsApi,
    // endregion B3e

    create(input: CreateNotebookInput | string, origin: WriteOrigin = LOCAL_ORIGIN): NotebookEntry {
      return notebooksApi.create(input, origin);
    },

    touchModified(
      notebookId: string,
      atMs: number = ctx.clock.now(),
      origin: WriteOrigin = LOCAL_ORIGIN,
    ): void {
      assertWritable(ctx, DOC_ID);
      const raw = notebooksMap.get(notebookId);
      if (!isYMap(raw)) {
        return;
      }
      const m = raw;
      const nextMs = Math.max(0, Math.floor(atMs));
      const existingMod = m.get('modified');
      if (isYMap(existingMod)) {
        const prev = existingMod.get(ctx.deviceId);
        if (typeof prev === 'number' && prev >= nextMs) {
          return;
        }
      }

      doc.transact(() => {
        let modMap = m.get('modified');
        if (!(modMap instanceof Y.Map)) {
          modMap = new Y.Map<unknown>();
          m.set('modified', modMap);
        }
        const typedMod = modMap as Y.Map<unknown>;
        const prev = typedMod.get(ctx.deviceId);
        if (typeof prev !== 'number' || nextMs > prev) {
          typedMod.set(ctx.deviceId, nextMs);
        }
      }, origin);
    },

    trash(target: LibraryTarget, origin: WriteOrigin = LOCAL_ORIGIN): void {
      const resolved = resolveTarget(target);
      if (resolved === null) return;
      if (resolved.kind === 'notebook') {
        notebooksApi.trash(resolved.id, origin);
      } else {
        foldersApi.trash(resolved.id, { origin });
      }
    },

    restore(target: LibraryTarget, origin: WriteOrigin = LOCAL_ORIGIN): void {
      const resolved = resolveTarget(target);
      if (resolved === null) return;
      if (resolved.kind === 'notebook') {
        notebooksApi.restore(resolved.id, origin);
      } else {
        foldersApi.restore(resolved.id, { origin });
      }
    },

    markPurged(target: LibraryTarget, origin: WriteOrigin = LOCAL_ORIGIN): void {
      const resolved = resolveTarget(target);
      if (resolved === null) return;
      if (resolved.kind === 'notebook') {
        notebooksApi.markPurged(resolved.id, origin);
      } else {
        foldersApi.markPurged(resolved.id, origin);
      }
    },

    clearVoidMarker(target: LibraryTarget, origin: WriteOrigin = SYSTEM_ORIGIN): void {
      const resolved = resolveTarget(target);
      if (resolved === null) return;
      if (resolved.kind === 'notebook') {
        notebooksApi.clearVoidMarker(resolved.id, origin);
      } else {
        foldersApi.clearVoidMarker(resolved.id, origin);
      }
    },

    listTrash(): TrashItem[] {
      const { effectiveParents } = resolveFolderCycles(readRawFolderParents());
      const items: TrashItem[] = [];
      notebooksMap.forEach((raw, id) => {
        const entry = readNotebookEntry(id, raw);
        if (entry !== null && isTrashed(entry)) {
          items.push({ kind: 'notebook', id, entry });
        }
      });
      foldersMap.forEach((raw, id) => {
        const entry = readFolderEntry(id, raw, effectiveParents);
        if (entry !== null && isTrashed(entry)) {
          items.push({ kind: 'folder', id, entry });
        }
      });
      items.sort((a, b) => compareOrderAndId(a.entry.order, a.id, b.entry.order, b.id));
      return items;
    },

    findRecoveredFrom(oldId: string): NotebookEntry | null {
      let found: NotebookEntry | null = null;
      notebooksMap.forEach((raw, id) => {
        if (found !== null) return;
        const entry = readNotebookEntry(id, raw);
        if (
          entry !== null &&
          !isPurgeValid(entry) &&
          !isTrashed(entry) &&
          entry.recoveredFrom === oldId
        ) {
          found = entry;
        }
      });
      return found;
    },

    observe(cb: (change: LibraryChange) => void): Unsubscribe {
      const collectValidKeys = (map: Y.Map<unknown>): Set<string> => {
        const keys = new Set<string>();
        map.forEach((val, key) => {
          if (val instanceof Y.Map) {
            keys.add(key);
          }
        });
        return keys;
      };

      let prevNotebooks = collectValidKeys(notebooksMap);
      let prevFolders = collectValidKeys(foldersMap);
      let prevTags = collectValidKeys(tagsMap);
      // region B9b
      let prevSmartViews = collectValidKeys(smartViewsMap);
      // endregion B9b
      // region B3e
      let prevElements = collectValidKeys(elementsMap);
      // endregion B3e

      const computeDiff = (
        map: Y.Map<unknown>,
        prevSet: Set<string>,
        tr: Y.Transaction,
      ): { diff: IdDiff; nextSet: Set<string> } => {
        const nextSet = collectValidKeys(map);
        const added: string[] = [];
        const removed: string[] = [];
        const updatedSet = new Set<string>();

        for (const id of nextSet) {
          if (!prevSet.has(id)) {
            added.push(id);
          }
        }
        for (const id of prevSet) {
          if (!nextSet.has(id)) {
            removed.push(id);
          }
        }

        for (const [changedType, changedKeys] of iterTransactionChanged(tr)) {
          if (changedType === map) {
            for (const key of changedKeys) {
              if (typeof key === 'string' && prevSet.has(key) && nextSet.has(key)) {
                updatedSet.add(key);
              }
            }
          } else {
            // Nested Y.Map (`tags`, `modified`, or entry map itself)
            let cursor: object | null = changedType;
            while (cursor !== null) {
              const parent = getYTypeParent(cursor);
              if (parent === map) {
                map.forEach((v, k) => {
                  if (v === cursor && prevSet.has(k) && nextSet.has(k)) {
                    updatedSet.add(k);
                  }
                });
                break;
              }
              cursor = parent;
            }
          }
        }

        const updated = [...updatedSet].sort();
        added.sort();
        removed.sort();

        return {
          diff: { added, updated, removed },
          nextSet,
        };
      };

      const onAfterTransaction = (tr: Y.Transaction): void => {
        const metaChanged = hasTransactionChanged(tr, metaMap);
        const nbRes = computeDiff(notebooksMap, prevNotebooks, tr);
        const fldRes = computeDiff(foldersMap, prevFolders, tr);
        const tagRes = computeDiff(tagsMap, prevTags, tr);
        // region B9b
        const svRes = computeDiff(smartViewsMap, prevSmartViews, tr);
        // endregion B9b
        // region B3e
        const elRes = computeDiff(elementsMap, prevElements, tr);
        // endregion B3e

        prevNotebooks = nbRes.nextSet;
        prevFolders = fldRes.nextSet;
        prevTags = tagRes.nextSet;
        // region B9b
        prevSmartViews = svRes.nextSet;
        // endregion B9b
        // region B3e
        prevElements = elRes.nextSet;
        // endregion B3e

        const hasChanges =
          metaChanged ||
          nbRes.diff.added.length > 0 ||
          nbRes.diff.updated.length > 0 ||
          nbRes.diff.removed.length > 0 ||
          fldRes.diff.added.length > 0 ||
          fldRes.diff.updated.length > 0 ||
          fldRes.diff.removed.length > 0 ||
          tagRes.diff.added.length > 0 ||
          tagRes.diff.updated.length > 0 ||
          tagRes.diff.removed.length > 0 ||
          // region B3e
          elRes.diff.added.length > 0 ||
          elRes.diff.updated.length > 0 ||
          elRes.diff.removed.length > 0 ||
          // endregion B3e
          // region B9b
          svRes.diff.added.length > 0 ||
          svRes.diff.updated.length > 0 ||
          svRes.diff.removed.length > 0;
        // endregion B9b

        if (!hasChanges) {
          return;
        }

        cb({
          metaChanged,
          notebooks: nbRes.diff,
          folders: fldRes.diff,
          tags: tagRes.diff,
          // region B9b
          smartViews: svRes.diff,
          // endregion B9b
          // region B3e
          elements: elRes.diff,
          // endregion B3e
          origin: ctx.origins.classify(tr.origin),
        });
      };

      doc.on('afterTransaction', onAfterTransaction);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        doc.off('afterTransaction', onAfterTransaction);
      };
    },
  };
}
