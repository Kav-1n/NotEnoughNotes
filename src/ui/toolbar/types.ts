import type { IconName } from '@/ui/icons';

export type ToolbarSlotId =
  | 'back'
  | 'title'
  | 'sync'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'lasso'
  | 'shapes'
  | 'text'
  | 'image'
  | 'previousTool'
  | 'preset1'
  | 'preset2'
  | 'preset3'
  | 'preset4'
  | 'undo'
  | 'redo'
  | 'record'
  | 'addPage'
  | 'pageNavigator'
  | 'share'
  | 'focus'
  | 'more';

export type RowToken = ToolbarSlotId | 'separator';

export type DockPosition = 'top' | 'bottom' | 'left' | 'right';

export type ToolbarSyncPresentation = 'moreBadge' | 'icon' | 'chip';
export type ToolbarSyncLabelStyle = 'none' | 'short' | 'full';
export type DocumentSyncPresentation = 'chipShort' | 'chipFull' | 'icon';

export interface ToolbarItem {
  readonly id: string;
  readonly slot: ToolbarSlotId;
  readonly label: string;
  readonly icon: IconName;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly ariaKeyShortcuts?: string;
  readonly badge?: 'warning' | 'danger';
  /** Optional ink color CSS variable (e.g. `var(--ink-lavender)`) for pen/highlighter bars. */
  readonly inkColor?: string;
  readonly group?: 'tools' | 'page' | 'share';
}

export interface HorizontalToolbarRow {
  readonly id: string;
  readonly widthClass: string;
  readonly layout: 'unified' | 'three-island';
  readonly minWidth: number;
  readonly maxWidth: number | null;
  readonly computedMinWidth: number;
  readonly syncPresentation: ToolbarSyncPresentation;
  readonly syncLabelStyle: ToolbarSyncLabelStyle;
  readonly left: readonly RowToken[];
  readonly center: readonly RowToken[];
  readonly right: readonly RowToken[];
  readonly bottomCorner: readonly ('pagePill' | 'addPage')[];
  readonly moreItems: readonly ToolbarSlotId[];
}

export interface VerticalToolbarRow {
  readonly id: string;
  readonly minHeight: number;
  readonly maxHeight: number | null;
  readonly computedMinHeight: number;
  readonly items: readonly RowToken[];
  readonly moreItems: readonly ToolbarSlotId[];
}

export type ResolvedRowEntry =
  | { readonly kind: 'item'; readonly item: ToolbarItem }
  | { readonly kind: 'separator' }
  | { readonly kind: 'title' }
  | { readonly kind: 'sync' };
