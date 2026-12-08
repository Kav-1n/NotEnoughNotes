import { HORIZONTAL_ROWS, TOOLBAR_GEOMETRY, VERTICAL_ROWS } from './rows';
import type {
  DockPosition,
  DocumentSyncPresentation,
  HorizontalToolbarRow,
  ResolvedRowEntry,
  RowToken,
  ToolbarItem,
  ToolbarSlotId,
  ToolbarSyncLabelStyle,
  ToolbarSyncPresentation,
  VerticalToolbarRow,
} from './types';

export const VERTICAL_DOCK_MIN_WIDTH = 744;

/** True when the toolbar renders as a vertical side rail (`left` or `right` dock at `>= 744 pt`). */
export function usesVerticalDock(dock: DockPosition, width: number): boolean {
  return (dock === 'left' || dock === 'right') && width >= VERTICAL_DOCK_MIN_WIDTH;
}

export interface OverflowOptions {
  /** True when root font size >= 150% (D3 re-check item 5: icon sync + title in More at every width). */
  readonly largeText?: boolean;
  /** True when toolbar is docked left/right (changes left-slot available width calculation). */
  readonly verticalDock?: boolean;
}

export interface OverflowResult {
  readonly row: HorizontalToolbarRow;
  readonly layout: 'unified' | 'three-island';
  readonly isCompact: boolean;
  readonly leftTokens: readonly RowToken[];
  readonly centerTokens: readonly RowToken[];
  readonly rightTokens: readonly RowToken[];
  readonly left: readonly ResolvedRowEntry[];
  readonly center: readonly ResolvedRowEntry[];
  readonly right: readonly ResolvedRowEntry[];
  readonly bottomCorner: readonly ('pagePill' | 'addPage')[];
  readonly moreItems: readonly ToolbarItem[];
  readonly syncPresentation: ToolbarSyncPresentation;
  readonly syncLabelStyle: ToolbarSyncLabelStyle;
  /** Presentation passed to `DocumentPill`'s `syncSlot` render prop (`null` below 507 pt). */
  readonly documentSyncPresentation: DocumentSyncPresentation | null;
  readonly showTitleInMore: boolean;
  readonly hasUndoRedoGap: boolean;
  /** Deterministic pixel width for `.leftSlot` on 3-island rows (zero jitter across sync/title changes). */
  readonly leftSlotWidth: number | null;
}

export interface DockRowResult {
  readonly row: VerticalToolbarRow;
  readonly tokens: readonly RowToken[];
  readonly items: readonly ResolvedRowEntry[];
  readonly moreItems: readonly ToolbarItem[];
  readonly hasUndoRedoGap: boolean;
}

export function matchHorizontalRow(width: number): HorizontalToolbarRow {
  for (let i = HORIZONTAL_ROWS.length - 1; i >= 0; i--) {
    const row = HORIZONTAL_ROWS[i];
    if (row && width >= row.minWidth) {
      return row;
    }
  }
  const first = HORIZONTAL_ROWS[0];
  if (!first) {
    throw new Error('HORIZONTAL_ROWS must not be empty.');
  }
  return first;
}

export function matchVerticalRow(height: number): VerticalToolbarRow {
  for (let i = VERTICAL_ROWS.length - 1; i >= 0; i--) {
    const row = VERTICAL_ROWS[i];
    if (row && height >= row.minHeight) {
      return row;
    }
  }
  const first = VERTICAL_ROWS[0];
  if (!first) {
    throw new Error('VERTICAL_ROWS must not be empty.');
  }
  return first;
}

function measureTokenWidth(tokens: readonly RowToken[], isCompact: boolean): number {
  const g = TOOLBAR_GEOMETRY;
  if (tokens.length === 0) return 0;
  let w = isCompact ? g.compactIslandChrome : g.islandChrome;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    w += tok === 'separator' ? g.separator : g.target;
    if (tok === 'undo' && tokens[i + 1] === 'redo') {
      w += g.undoRedoGap;
    }
  }
  return w;
}

function resolveSequence(
  tokens: readonly RowToken[],
  bySlot: ReadonlyMap<ToolbarSlotId, ToolbarItem>,
): ResolvedRowEntry[] {
  const raw: ResolvedRowEntry[] = [];
  for (const token of tokens) {
    if (token === 'separator') {
      raw.push({ kind: 'separator' });
    } else if (token === 'title') {
      raw.push({ kind: 'title' });
    } else if (token === 'sync') {
      raw.push({ kind: 'sync' });
    } else {
      const item = bySlot.get(token);
      if (item) {
        raw.push({ kind: 'item', item });
      }
    }
  }

  // Prune leading, trailing, or consecutive separators if caller omitted optional items
  const cleaned: ResolvedRowEntry[] = [];
  for (const entry of raw) {
    if (entry.kind === 'separator') {
      const prev = cleaned[cleaned.length - 1];
      if (!prev || prev.kind === 'separator') {
        continue;
      }
    }
    cleaned.push(entry);
  }
  while (cleaned[cleaned.length - 1]?.kind === 'separator') {
    cleaned.pop();
  }
  return cleaned;
}

function hasAdjacentUndoRedo(tokens: readonly RowToken[]): boolean {
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i] === 'undo' && tokens[i + 1] === 'redo') {
      return true;
    }
  }
  return false;
}

/**
 * Pure deterministic layout solver for horizontal editor toolbars (`docs/design/toolbar-rows.json`).
 * Items not supplied by the caller are skipped and never alter the selected row.
 */
export function overflowFor(
  width: number,
  items: readonly ToolbarItem[],
  options: OverflowOptions = {},
): OverflowResult {
  const row = matchHorizontalRow(width);
  const largeText = options.largeText === true;
  const verticalDock = options.verticalDock === true;
  const isCompact = row.minWidth < 507;

  const bySlot = new Map<ToolbarSlotId, ToolbarItem>();
  for (const item of items) {
    bySlot.set(item.slot, item);
  }

  // D3 re-check item 5: at >= 150% root text size, force icon sync & move title into More at every width
  const syncPresentation: ToolbarSyncPresentation =
    largeText && row.syncPresentation === 'chip' ? 'icon' : row.syncPresentation;
  const syncLabelStyle: ToolbarSyncLabelStyle =
    syncPresentation === 'chip' ? row.syncLabelStyle : 'none';

  const leftTokens: readonly RowToken[] = largeText
    ? row.left.filter((tok) => tok !== 'title')
    : row.left;
  const centerTokens = row.center;
  const rightTokens = row.right;

  const left = resolveSequence(leftTokens, bySlot);
  const center = resolveSequence(centerTokens, bySlot);
  const right = resolveSequence(rightTokens, bySlot);

  const moreItems: ToolbarItem[] = [];
  for (const slot of row.moreItems) {
    const item = bySlot.get(slot);
    if (item) {
      moreItems.push(item);
    }
  }

  let documentSyncPresentation: DocumentSyncPresentation | null = null;
  if (syncPresentation === 'chip') {
    documentSyncPresentation = syncLabelStyle === 'full' ? 'chipFull' : 'chipShort';
  } else if (syncPresentation === 'icon') {
    documentSyncPresentation = 'icon';
  }

  const showTitleInMore = !leftTokens.includes('title');
  const hasUndoRedoGap = hasAdjacentUndoRedo(centerTokens);

  let leftSlotWidth: number | null = null;
  if (row.layout === 'three-island') {
    const g = TOOLBAR_GEOMETRY;
    const avail = Math.max(0, width - g.leftInset - g.rightInset);
    const centerW = verticalDock ? 0 : measureTokenWidth(centerTokens, false);
    const rightW = measureTokenWidth(rightTokens, false);
    const leftMinW =
      syncPresentation === 'chip'
        ? g.islandChrome +
          g.target +
          g.titleMin +
          (syncLabelStyle === 'full' ? g.syncChipWideMax : g.syncChipShortMax)
        : g.islandChrome + g.target + g.target;
    const maxLeftAvail = verticalDock
      ? Math.max(leftMinW, avail - rightW - g.islandGap)
      : Math.max(leftMinW, avail - centerW - rightW - 2 * g.islandGap);
    leftSlotWidth = syncPresentation === 'chip' ? Math.min(maxLeftAvail, leftMinW + 120) : leftMinW;
  }

  return {
    row,
    layout: row.layout,
    isCompact,
    leftTokens,
    centerTokens,
    rightTokens,
    left,
    center,
    right,
    bottomCorner: row.bottomCorner,
    moreItems,
    syncPresentation,
    syncLabelStyle,
    documentSyncPresentation,
    showTitleInMore,
    hasUndoRedoGap,
    leftSlotWidth,
  };
}

/**
 * Pure deterministic layout solver for vertical side-docked toolbars (`dock=left|right`).
 * Consumed by B3's vertical docks.
 */
export function dockRowFor(height: number, items: readonly ToolbarItem[]): DockRowResult {
  const row = matchVerticalRow(height);
  const bySlot = new Map<ToolbarSlotId, ToolbarItem>();
  for (const item of items) {
    bySlot.set(item.slot, item);
  }
  const resolved = resolveSequence(row.items, bySlot);
  const moreItems: ToolbarItem[] = [];
  for (const slot of row.moreItems) {
    const item = bySlot.get(slot);
    if (item) {
      moreItems.push(item);
    }
  }
  return {
    row,
    tokens: row.items,
    items: resolved,
    moreItems,
    hasUndoRedoGap: hasAdjacentUndoRedo(row.items),
  };
}
