import type { IconName } from '@/ui/icons';
import type { AnchorRect } from '@/ui/overlays';

export type { AnchorRect };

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

export type PuckCorner = 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

export type ToolbarSyncPresentation = 'moreBadge' | 'icon' | 'chip';
export type ToolbarSyncLabelStyle = 'none' | 'short' | 'full';
export type DocumentSyncPresentation = 'chipShort' | 'chipFull' | 'icon';

export type MoreRowGroup = 'tools' | 'page' | 'share' | 'help';

export interface ToolbarItem {
  readonly id: string;
  readonly slot: ToolbarSlotId;
  readonly label: string;
  readonly icon: IconName;
  readonly pressed?: boolean;
  readonly expanded?: boolean;
  readonly hasPopover?: boolean;
  /** When true, touch/pen long-press, right-click, Shift+F10, or ContextMenu invokes `onItemMenu`. */
  readonly menu?: boolean;
  readonly disabled?: boolean;
  readonly ariaKeyShortcuts?: string;
  readonly badge?: 'warning' | 'danger';
  /** When true, renders the corner pin badge on lockable tool buttons (C8). */
  readonly locked?: boolean;
  /** Optional ink color CSS variable (e.g. `var(--ink-lavender)`) for pen/highlighter bars. */
  readonly inkColor?: string;
  // region C6
  /** A dashed or dotted preset masks its ink bar to the pattern (C6 item 10); absent is solid. */
  readonly inkLineStyle?: 'dashed' | 'dotted';
  // endregion C6
  /** True when the preset's ink swatch has < 3:1 contrast against the light toolbar surface (WCAG 1.4.11). */
  readonly lowContrastLight?: boolean;
  /** True when the preset's ink swatch has < 3:1 contrast against the dark toolbar surface (WCAG 1.4.11). */
  readonly lowContrastDark?: boolean;
  /** Preset rendering variant: `'filled'` renders pen glyph + ink bar + width badge; `'add'` renders dashed well. */
  readonly presetKind?: 'filled' | 'add';
  /** Formatted stroke width shown in the width badge on filled preset slots (e.g. `'1.5'`). */
  readonly widthBadge?: string;
  /** Ephemeral feedback state for preset slots (`'enter'` on save, `'highlight'` on duplicate). */
  readonly presetFeedback?: 'enter' | 'highlight';
  /** Optional concise visible label used in MoreMenu rows while `label` stays the full `aria-label`. */
  readonly menuLabel?: string;
  /** Optional secondary detail text shown in MoreMenu rows (e.g. `'Ballpoint · 1.5'`). */
  readonly menuDetail?: string;
  readonly group?: 'tools' | 'page' | 'share';
}

export interface MoreRowItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly group: MoreRowGroup;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly ariaKeyShortcuts?: string;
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

export const EMPTY_ANCHOR_RECT: AnchorRect = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
};

export function elementToAnchorRect(el: HTMLElement): AnchorRect {
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}
