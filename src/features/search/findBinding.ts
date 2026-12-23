import type { Engine } from '@/engine/types';
import type { ItemFrame } from '@/model';
import type { PageBox } from './sources';
import type { TextRange } from './types';

interface FindHitBase {
  /** Stable across re-runs while the text is unchanged (the current hit survives an index refresh). */
  readonly id: string;
  readonly pageId: string;
  /** 1-based position among the notebook's live pages. */
  readonly pageNo: number;
  /** Reading-order position in page pt (top-left of the matched text, or of its item). */
  readonly x: number;
  readonly y: number;
  /** Order of the match inside its item or line. */
  readonly seq: number;
  /** The index terms that matched on the page (highlights re-match the live DOM text with them). */
  readonly terms: readonly string[];
}

export interface TypedFindHit extends FindHitBase {
  readonly source: 'typed';
  readonly itemId: string;
  /** Index of this range among `matchRanges(itemText, terms)`. */
  readonly match: number;
  readonly range: TextRange;
  readonly frame: ItemFrame;
}

export interface PdfFindHit extends FindHitBase {
  readonly source: 'pdf';
  /** The matched characters' share of the item box (page pt). */
  readonly box: PageBox;
}

export interface HwrFindHit extends FindHitBase {
  readonly source: 'hwr';
  readonly strokeIds: readonly string[];
  /** Stored line bounds (page pt): the fallback when the strokes are not loaded. */
  readonly bounds: PageBox;
}

export type FindHit = TypedFindHit | PdfFindHit | HwrFindHit;

export interface FindSnapshot {
  readonly open: boolean;
  readonly query: string;
  readonly total: number;
  /** The current hit (0-based), `-1` without hits. */
  readonly index: number;
  /** A query is waiting for its debounce or its reply. */
  readonly pending: boolean;
  /** The hits came from the OR fallback (not every term matched). */
  readonly partial: boolean;
  /** Bumped by every `open()`: the bar focuses and selects its field. */
  readonly focusSeq: number;
}

export interface OpenOptions {
  readonly query?: string;
  /** Start on the first hit of this page (a Library result's pending reveal). */
  readonly pageId?: string;
}

export interface FindController {
  readonly getSnapshot: () => FindSnapshot;
  readonly subscribe: (listener: () => void) => () => void;
  open(options?: OpenOptions): void;
  setQuery(query: string): void;
  next(): void;
  prev(): void;
  close(): void;
  readonly hits: () => readonly FindHit[];
  readonly current: () => FindHit | null;
  destroy(): void;
}

const controllers = new WeakMap<Engine, FindController>();
const bindListeners = new Set<() => void>();

function notifyBinding(): void {
  for (const listener of [...bindListeners]) listener();
}

export function bindFind(engine: Engine, controller: FindController): () => void {
  controllers.set(engine, controller);
  notifyBinding();
  return () => {
    if (controllers.get(engine) === controller) controllers.delete(engine);
    notifyBinding();
  };
}

/** `null` before the extension factory runs and after `destroy()`. */
export function findControllerOf(engine: Engine): FindController | null {
  return controllers.get(engine) ?? null;
}

/** Fires when a controller is bound or unbound (the bar may render before the extension runs). */
export function subscribeFindBinding(listener: () => void): () => void {
  bindListeners.add(listener);
  return () => bindListeners.delete(listener);
}
