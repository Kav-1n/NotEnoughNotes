/**
 * Tile exclusions (seam added 2026-12-07; `PagesApi.excludeFromTiles`). A stroke or item id is left out of the live
 * editor tiles while at least one holder excludes it: holds are ref-counted per (page, id), so B3s's transform and
 * B8's ink replay can overlap. `onChange(pageId, ids)` fires when an id enters or leaves the excluded set, so the
 * engine re-renders exactly those boxes and hides or shows the ids' DOM item hosts (C2b). Thumbnails and
 * `renderPageToCanvas` never consult this.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

export interface TileExclusions {
  /** Excludes `ids` on `pageId` until the returned function runs (idempotent). */
  exclude(pageId: string, ids: readonly string[]): Unsubscribe;
  isExcluded(pageId: string, id: string): boolean;
  /** Excluded ids on the page (live view; do not mutate). */
  excluded(pageId: string): ReadonlySet<string>;
  clear(): void;
}

const NONE: ReadonlySet<string> = new Set();

export function createTileExclusions(
  onChange: (pageId: string, ids: readonly string[]) => void,
): TileExclusions {
  const counts = new Map<string, Map<string, number>>();
  const sets = new Map<string, Set<string>>();

  function notify(pageId: string, ids: readonly string[]): void {
    if (ids.length === 0) return;
    try {
      onChange(pageId, ids);
    } catch (error) {
      console.error('[engine] tile exclusion change failed', error);
    }
  }

  return {
    exclude(pageId, ids) {
      const unique = [...new Set(ids)];
      let pageCounts = counts.get(pageId);
      let set = sets.get(pageId);
      if (pageCounts === undefined || set === undefined) {
        pageCounts = new Map();
        set = new Set();
        counts.set(pageId, pageCounts);
        sets.set(pageId, set);
      }
      const added: string[] = [];
      for (const id of unique) {
        const n = pageCounts.get(id) ?? 0;
        pageCounts.set(id, n + 1);
        if (n === 0) {
          set.add(id);
          added.push(id);
        }
      }
      notify(pageId, added);
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        const pc = counts.get(pageId);
        const ps = sets.get(pageId);
        if (pc === undefined || ps === undefined) return;
        const removed: string[] = [];
        for (const id of unique) {
          const n = pc.get(id) ?? 0;
          if (n <= 1) {
            pc.delete(id);
            ps.delete(id);
            removed.push(id);
          } else {
            pc.set(id, n - 1);
          }
        }
        if (pc.size === 0) {
          counts.delete(pageId);
          sets.delete(pageId);
        }
        notify(pageId, removed);
      };
    },
    isExcluded(pageId, id) {
      return sets.get(pageId)?.has(id) ?? false;
    },
    excluded(pageId) {
      return sets.get(pageId) ?? NONE;
    },
    clear() {
      counts.clear();
      sets.clear();
    },
  };
}
