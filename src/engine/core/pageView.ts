import { createEmitter } from '@/lib/emitter';
import { intersects, union, type Rect, type Point } from '@/lib/pure/geometry';
import type { PageAccessor } from '@/model';
import { layerItems, liveItemsInZOrder } from '../render/items';
import type { Path2DCache } from '../render/path2dCache';
import type { TileSource } from '../render/tileRenderer';
import type { TileManager } from '../render/tiles';
import { createStrokeIndex, type IndexedStroke } from '../spatial/strokeIndex';
import type {
  Engine,
  EngineDeps,
  ItemEnv,
  ItemKind,
  ItemMount,
  PageBackground,
  PageRecord,
  PageTone,
} from '../types';
import type { PageDom } from './dom';

interface PageViewOptions {
  readonly engine: Engine;
  readonly deps: EngineDeps;
  readonly pageId: string;
  readonly page: PageAccessor;
  readonly tiles: TileManager;
  readonly paths: Path2DCache;
  background(): PageBackground | null;
  paperVar(paper: string, name: string): string;
  record(): PageRecord | null;
  readOnly(): boolean;
  isExcluded(id: string): boolean;
  onChange(local: boolean): void;
}

export function createPageView(options: PageViewOptions) {
  const { page, pageId, deps, tiles, paths } = options;
  const index = createStrokeIndex();
  let dom: PageDom | null = null;
  let items = layerItems(page.items(), deps.items);
  const hosts = new Map<string, { element: HTMLElement; kind: ItemKind; mount: ItemMount }>();
  const envChanged = createEmitter();
  const tone = (): PageTone => {
    const record = options.record();
    return record === null ? 'unknown' : (options.background()?.tone(record) ?? 'unknown');
  };
  let lastTone = tone();
  let lastReadOnly = options.readOnly();
  const env: ItemEnv = {
    engine: options.engine,
    notebookId: deps.notebookId,
    pageId,
    page,
    tone,
    readOnly: () => options.readOnly(),
    subscribe: (cb) => envChanged.subscribe(cb),
  };

  function dropHost(id: string): void {
    const host = hosts.get(id);
    if (host === undefined) return;
    hosts.delete(id);
    try {
      host.mount.unmount();
    } catch (error) {
      console.error('[engine] item unmount failed', error);
    } finally {
      host.element.remove();
    }
  }

  /** An item left out of the tiles (`excludeFromTiles`) hides its DOM host too (C2b); `''` restores it. */
  function applyHidden(id: string, element: HTMLElement): void {
    const visibility = options.isExcluded(id) ? 'hidden' : '';
    if (element.style.visibility !== visibility) element.style.visibility = visibility;
  }

  function syncItems(changed: ReadonlySet<string>): void {
    if (dom === null) return;
    const kinds = new Map(items.dom.map(({ item, kind }) => [item.id, kind]));
    for (const [id, host] of hosts) {
      if (kinds.get(id) !== host.kind) dropHost(id);
    }
    let previous: Element | null = null;
    for (const { item, kind } of items.dom) {
      try {
        let host = hosts.get(item.id);
        if (host === undefined) {
          if (kind.mount === undefined) continue;
          const element = dom.text.ownerDocument.createElement('div');
          element.dataset.itemId = item.id;
          element.style.pointerEvents = 'auto';
          applyHidden(item.id, element);
          const mount = kind.mount(element, item, env);
          host = { element, kind, mount };
          hosts.set(item.id, host);
        } else if (changed.has(item.id)) {
          host.mount.update(item);
        }
        const next: Element | null =
          previous === null ? dom.text.firstElementChild : previous.nextElementSibling;
        if (host.element !== next) dom.text.insertBefore(host.element, next);
        previous = host.element;
      } catch (error) {
        console.error('[engine] item render failed', error);
      }
    }
  }

  function refreshItems(changed: ReadonlySet<string>): void {
    items = layerItems(page.items(), deps.items);
    syncItems(changed);
    tiles.invalidate(pageId, null, 'base');
  }

  for (const id of page.strokeIds()) {
    const bytes = page.stroke(id);
    if (bytes !== null) index.upsert(id, bytes);
  }

  const unsubscribe = page.observe((change) => {
    const local = change.origin === 'local' || change.origin === 'text';
    const append: IndexedStroke[] = [];
    for (const id of [
      ...change.strokes.added,
      ...change.strokes.updated,
      ...change.strokes.removed,
    ]) {
      const prev = index.get(id);
      const bytes = page.stroke(id);
      paths.evict(pageId, id);
      if (bytes === null) index.remove(id);
      const result = bytes === null ? null : index.upsert(id, bytes);
      const next = result?.kind === 'ok' ? result.next : undefined;
      if (next !== undefined && (change.origin === 'remote' || change.origin === 'tab')) {
        deps.hlc.observe(next.data.createdAt);
      }
      if (local && prev === undefined && next !== undefined) {
        append.push(next);
      } else if (prev !== undefined || next !== undefined) {
        const bounds = prev && next ? union(prev.bounds, next.bounds) : (prev ?? next)?.bounds;
        if (bounds !== undefined) tiles.invalidate(pageId, bounds, 'both');
      }
    }
    if (append.length > 0) tiles.append(pageId, append);
    const itemIds = [...change.items.added, ...change.items.updated, ...change.items.removed];
    if (itemIds.length > 0) refreshItems(new Set(itemIds));
    options.onChange(local);
  });

  function unmount(): void {
    tiles.dropPage(pageId);
    paths.evictPage(pageId);
    for (const id of hosts.keys()) dropHost(id);
    envChanged.clear();
    dom?.element.remove();
    dom = null;
  }

  return {
    index,
    get dom() {
      return dom;
    },
    itemEnv: () => (dom === null ? null : env),
    mount(next: PageDom) {
      dom = next;
      syncItems(new Set());
    },
    unmount,
    refreshItems: () => {
      refreshItems(new Set());
    },
    /** Hides or shows the DOM hosts of `ids` as their tile exclusion starts or ends (C2b). */
    syncHidden(ids: readonly string[]): void {
      for (const id of ids) {
        const host = hosts.get(id);
        if (host !== undefined) applyHidden(id, host.element);
      }
    },
    refreshEnv() {
      const nextTone = tone();
      const nextReadOnly = options.readOnly();
      if (nextTone === lastTone && nextReadOnly === lastReadOnly) return;
      lastTone = nextTone;
      lastReadOnly = nextReadOnly;
      envChanged.emit();
    },
    bounds(id: string): Rect | undefined {
      const item = page.item(id);
      return (
        index.get(id)?.bounds ??
        (item === null ? undefined : deps.items.get(item.kind)?.bounds(item))
      );
    },
    /** The tile area an item paints: none for a DOM-layer item, which tiles never draw (C2b). */
    tileBounds(id: string): Rect | undefined {
      const item = page.item(id);
      const kind = item === null ? undefined : deps.items.get(item.kind);
      if (kind?.layer === 'dom') return undefined;
      return index.get(id)?.bounds ?? (item === null ? undefined : kind?.bounds(item));
    },
    itemsAt: (at: Point, tolerance: number) =>
      liveItemsInZOrder(page.items())
        .reverse()
        .filter((item) => deps.items.get(item.kind)?.hitTest(item, at, tolerance) === true),
    source(): TileSource | null {
      const record = options.record();
      if (record === null) return null;
      const dark = tone() === 'dark';
      return {
        pageId,
        page: record,
        tone: dark ? 'dark' : 'light',
        ...(dark ? { darkPaperHex: options.paperVar(record.paper, '--paper-surface') } : {}),
        background: options.background(),
        strokes: (rect) => index.search(rect),
        path: (stroke) =>
          paths.get(pageId, stroke.id, stroke.data, stroke.bounds, () => index.outline(stroke.id)),
        canvasItems: (rect) =>
          items.canvas.filter(({ item, kind }) => intersects(rect, kind.bounds(item))),
        itemEnv: env,
        isExcluded: (id) => options.isExcluded(id),
      };
    },
    destroy() {
      unsubscribe();
      unmount();
      index.clear();
    },
  };
}
