import {
  isHlc,
  type LibraryAccessor,
  libraryOf,
  LOCAL_ORIGIN,
  type ModelContext,
  ordersBetween, // B3e (E6)
} from '@/model';
import type { ScratchDoc } from '@/storage';

/**
 * Merges a backup's library (`docs/lib.ybin`, decoded into a scratch doc) into the live `lib` doc before its
 * notebooks are copied (B11v Deliverable 3, "Importing into an empty or populated library"):
 *
 * - **tags** match live tags by normalized name and reuse their id; an unmatched tag keeps its id unless the live
 *   library already uses it (then it gets a fresh one);
 * - **folders** that are live, with every ancestor live, are recreated parents first, keeping their id unless the
 *   live library already uses it (then a fresh one), so the backup's nesting is kept;
 * - **smart views** whose id the live library does not use are imported with their tag ids remapped (a tag the
 *   backup no longer has keeps its id, or a fresh one when the live library uses it, so the view still matches
 *   nothing, as in the backup).
 *
 * Nothing from the scratch doc is put into the live doc as is: every value is copied into plain fields.
 */

type YDoc = ScratchDoc['doc'];

export interface LibraryMergeResult {
  /** Backup folder id → live folder id, for every folder the merge recreated. */
  readonly folders: ReadonlyMap<string, string>;
  /** Backup tag id → live tag id. */
  readonly tags: ReadonlyMap<string, string>;
  readonly smartViews: number;
  readonly elements: number; // B3e (E6)
  readonly elementsSkipped: number; // B3e (E6)
}

/** How the library matches tag names: no leading `#`, trimmed, case-insensitive. */
export function normalizeTagName(name: string): string {
  return name.replace(/^#/, '').trim().toLocaleLowerCase();
}

/** True when the folder and all its ancestors exist and are neither trashed nor purged. */
export function isFolderChainLive(lib: LibraryAccessor, folderId: string): boolean {
  const seen = new Set<string>();
  let id: string | null = folderId;
  while (id !== null) {
    if (seen.has(id)) return false;
    seen.add(id);
    const folder = lib.folders.get(id);
    if (folder === null || isHlc(folder.deletedAt)) return false;
    id = folder.parent;
  }
  return true;
}

function depthOf(lib: LibraryAccessor, folderId: string): number {
  let depth = 0;
  const seen = new Set<string>();
  let id: string | null = folderId;
  while (id !== null && !seen.has(id)) {
    seen.add(id);
    id = lib.folders.get(id)?.parent ?? null;
    depth += 1;
  }
  return depth;
}

/** Applies the merge to `liveDoc` in one transaction. */
export function mergeLibrary(
  liveDoc: YDoc,
  scratchDoc: YDoc,
  model: ModelContext,
): LibraryMergeResult {
  const live = libraryOf(liveDoc, model);
  const scratch = libraryOf(scratchDoc, model);
  const folders = new Map<string, string>();
  const tags = new Map<string, string>();
  let smartViews = 0;
  let elements = 0; // B3e (E6)
  let elementsSkipped = 0; // B3e (E6)

  liveDoc.transact(() => {
    const liveTagIds = liveDoc.getMap<unknown>('tags');
    const tagByName = new Map(live.tags.list().map((tag) => [normalizeTagName(tag.name), tag.id]));
    for (const tag of scratch.tags.list()) {
      const key = normalizeTagName(tag.name);
      const existing = tagByName.get(key);
      if (existing !== undefined) {
        tags.set(tag.id, existing);
        continue;
      }
      const id = liveTagIds.has(tag.id) ? model.ids.newId() : tag.id;
      const created = live.tags.create({ id, name: tag.name, color: tag.color }, LOCAL_ORIGIN);
      tags.set(tag.id, created.id);
      tagByName.set(key, created.id);
    }

    const liveFolderIds = liveDoc.getMap<unknown>('folders');
    const importable = scratch.folders
      .list()
      .filter((folder) => isFolderChainLive(scratch, folder.id))
      .map((folder) => ({ folder, depth: depthOf(scratch, folder.id) }))
      .sort((a, b) => a.depth - b.depth);
    for (const { folder } of importable) {
      const id = liveFolderIds.has(folder.id) ? model.ids.newId() : folder.id;
      const parent = folder.parent === null ? null : (folders.get(folder.parent) ?? null);
      live.folders.create(
        {
          id,
          name: folder.name,
          parent,
          ...(folder.color !== undefined ? { color: folder.color } : {}),
        },
        LOCAL_ORIGIN,
      );
      folders.set(folder.id, id);
    }

    const liveViewIds = liveDoc.getMap<unknown>('smartViews');
    // A view's tag the backup no longer has (deleted there) keeps its id, so the view still matches nothing and shows
    // the missing-tag chip, as it did in the backup; an id the live library uses for another tag gets a fresh one.
    const deadTags = new Map<string, string>();
    const mapViewTag = (tagId: string): string => {
      const liveId = tags.get(tagId);
      if (liveId !== undefined) return liveId;
      const known = deadTags.get(tagId);
      if (known !== undefined) return known;
      const dead = liveTagIds.has(tagId) ? model.ids.newId() : tagId;
      deadTags.set(tagId, dead);
      return dead;
    };
    for (const view of scratch.smartViews.list()) {
      if (liveViewIds.has(view.id)) continue;
      live.smartViews.create(
        {
          id: view.id,
          name: view.name,
          tags: [...new Set(view.tags.map(mapViewTag))],
          tagMode: view.tagMode,
          starred: view.starred,
          dateField: view.dateField,
          datePreset: view.datePreset,
          dateFrom: view.dateFrom,
          dateTo: view.dateTo,
        },
        LOCAL_ORIGIN,
      );
      smartViews += 1;
    }

    // B3e (E6): merge saved Elements (cap-free, like sync; live id wins; 0-stroke records skipped).
    const liveElementIds = liveDoc.getMap<unknown>('elements');
    const existingLiveElements = live.elements.list();
    const scratchElements = scratch.elements.list();
    const toImport = [];
    for (const el of scratchElements) {
      if (el.strokes.length === 0 || liveElementIds.has(el.id)) {
        elementsSkipped += 1;
        continue;
      }
      toImport.push(el);
    }
    const lastLiveOrder = existingLiveElements[existingLiveElements.length - 1]?.order ?? null;
    const appendedOrders =
      existingLiveElements.length > 0 && toImport.length > 0
        ? ordersBetween(lastLiveOrder, null, toImport.length)
        : null;
    for (let i = 0; i < toImport.length; i++) {
      const el = toImport[i];
      if (el === undefined) continue;
      const order = appendedOrders?.[i] ?? el.order;
      const imported = live.elements.importRecord(
        {
          id: el.id,
          name: el.name,
          order,
          createdAt: { ms: el.createdAt.ms, counter: el.createdAt.counter },
          bounds: { w: el.bounds.w, h: el.bounds.h },
          strokes: el.strokes,
        },
        LOCAL_ORIGIN,
      );
      if (imported !== null) {
        elements += 1;
      } else {
        elementsSkipped += 1;
      }
    }
    // end B3e (E6)
  }, LOCAL_ORIGIN);

  return { folders, tags, smartViews, elements, elementsSkipped }; // B3e (E6)
}

/** The live folder for a backup notebook: its folder's copy, else the nearest recreated ancestor, else the root. */
export function mapNotebookFolder(
  scratch: LibraryAccessor,
  folders: ReadonlyMap<string, string>,
  folderId: string | null,
): string | null {
  const seen = new Set<string>();
  let id = folderId;
  while (id !== null && !seen.has(id)) {
    seen.add(id);
    const mapped = folders.get(id);
    if (mapped !== undefined) return mapped;
    id = scratch.folders.get(id)?.parent ?? null;
  }
  return null;
}

/** A backup notebook's tags as live tag ids (unknown ones dropped, no duplicates). */
export function mapNotebookTags(
  tags: ReadonlyMap<string, string>,
  tagIds: readonly string[],
): string[] {
  return [...new Set(tagIds.flatMap((tagId) => tags.get(tagId) ?? []))];
}
