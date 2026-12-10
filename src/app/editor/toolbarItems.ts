/**
 * Editor toolbar row id → action id map and item builder (B1b item 17, B3 item 12).
 */
import { THEME_COLORS } from '@/design/tokens';
import { ariaKeyShortcuts, type ActionRegistry } from '@/engine/actions';
import type { ToolSettingsSnapshot } from '@/engine/types';
import { DEFAULT_PEN_STYLE, DEFAULT_TOOL_LOCKS, type ToolbarPrefs } from '@/engine/tools/prefs';
import type { LockableToolId } from '@/engine/types';
import { contrastRatio } from '@/ink';
import { isIconName, type IconName } from '@/ui/icons';
import type { MoreRowItem, ToolbarItem, ToolbarSlotId } from '@/ui/toolbar';
import { t } from '@/ui/strings';
import {
  PRESET_SLOTS,
  buildPresetAriaLabel,
  buildPresetMoreDetail,
  buildPresetShortLabel,
  formatPresetWidth,
  penTypeIcon,
  presetIcon,
  resolvePresetSlots,
  type PresetFeedbackState,
} from './tools';
import { applyToolbarOrder } from './tools/toolbarOrder';

const SLOTS: Partial<Record<ToolbarSlotId, string>> = {
  pen: 'tool.select:pen',
  highlighter: 'tool.select:highlighter',
  eraser: 'tool.select:eraser',
  lasso: 'tool.select:lasso',
  shapes: 'tool.select:shape',
  text: 'tool.select:text',
  image: 'image.insert',
  previousTool: 'tool.previous',
  undo: 'history.undo',
  redo: 'history.redo',
  record: 'audio.recordToggle', // B8
  addPage: 'page.insertAfter',
  pageNavigator: 'page.navigatorToggle',
  share: 'notebook.share',
  focus: 'view.focusToggle',
  // region B3x
  // endregion B3x
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // region B10
  // endregion B10
};

const EXTRA_MORE = [
  ['palette.radial', 'tools', 'palette'],
  ['toolbar.dockOptions', 'tools', 'dock'],
  ['page.prev', 'page', 'chevron-left'],
  ['page.next', 'page', 'chevron-right'],
  ['page.paperTemplate', 'page', 'layers'],
  ['page.toggleRightMargin', 'page', 'panel-right'],
  ['view.zoom100', 'page', 'crop'],
  ['view.zoomFit', 'page', 'crop'],
  ['help.shortcuts', 'help', 'keyboard'],
  // region B3x
  ['tool.select:tape', 'tools', 'study-tape'],
  ['zoomBox.toggle', 'tools', 'zoom-window'],
  ['tape.revealAll', 'page', 'eye'],
  ['tape.hideAll', 'page', 'eye-off'],
  // endregion B3x
  // region B3e
  ['elements.open', 'tools', 'sticker'],
  // endregion B3e
  // region B6
  // endregion B6
  // region B7
  ['pdf.insertPages', 'page', 'file-text'],
  // endregion B7
  // region B8
  ['audio.openPlayer', 'tools', 'audio-lines'],
  // endregion B8
  // region B10
  ['find.inNotebook', 'page', 'file-search'],
  // endregion B10
  // region B14p
  ['tool.select:laser', 'tools', 'laser'],
  ['view.presentToggle', 'share', 'presentation'],
  // endregion B14p
] as const;

export interface ToolbarItemsOptions {
  readonly mounted?: boolean;
  readonly toolSettings?: ToolSettingsSnapshot;
  readonly toolbarPrefs?: ToolbarPrefs;
  readonly selectionFiltersActive?: boolean;
  readonly readOnly?: boolean;
  readonly presetFeedback?: PresetFeedbackState | null;
  readonly openToolPopoverId?: string | null;
}

const LOCKABLE_SLOT_TOOL: Partial<Record<ToolbarSlotId, LockableToolId>> = {
  eraser: 'eraser',
  shapes: 'shape',
  text: 'text',
};

function isSlotLocked(
  slot: ToolbarSlotId,
  toolSettings: ToolSettingsSnapshot | undefined,
): boolean {
  const lockId = LOCKABLE_SLOT_TOOL[slot];
  if (lockId === undefined) return false;
  if (lockId === 'eraser') {
    if (toolSettings?.eraser !== undefined) return !toolSettings.eraser.autoDeselect;
    return toolSettings?.toolLocks?.eraser ?? DEFAULT_TOOL_LOCKS.eraser;
  }
  return toolSettings?.toolLocks?.[lockId] ?? DEFAULT_TOOL_LOCKS[lockId];
}

function popoverSlotForTool(toolId: string | null | undefined): ToolbarSlotId | null {
  if (!toolId) return null;
  if (
    toolId === 'ballpoint' ||
    toolId === 'fountain' ||
    toolId === 'fineliner' ||
    toolId === 'pencil'
  ) {
    return 'pen';
  }
  if (toolId === 'highlighter') return 'highlighter';
  if (toolId === 'eraser') return 'eraser';
  if (toolId === 'shape') return 'shapes';
  if (toolId === 'lasso') return 'lasso';
  if (toolId === 'text') return 'text';
  return null;
}

export function toolbarItems(
  actions: ActionRegistry,
  options: ToolbarItemsOptions = {},
): {
  items: ToolbarItem[];
  more: MoreRowItem[];
} {
  const {
    mounted = true,
    toolSettings,
    toolbarPrefs,
    selectionFiltersActive = false,
    presetFeedback = null,
    openToolPopoverId = null,
  } = options;
  const openPopoverSlot = popoverSlotForTool(openToolPopoverId);
  const ctx = { screen: 'editor', source: 'toolbar' } as const;
  const items: ToolbarItem[] = [
    { id: 'back', slot: 'back', label: t('nav.backToLibrary'), icon: 'chevron-left' },
    { id: 'more', slot: 'more', label: t('editor.more'), icon: 'ellipsis' },
  ];
  // No stub tool buttons before the engine reports mounted (no pop-in; B1b Stage A ruling).
  if (!mounted) {
    return { items, more: [] };
  }

  const penType = toolSettings?.penType ?? 'ballpoint';
  const stylesMap = toolSettings?.styles as Record<string, { readonly color?: string }> | undefined;
  const penColor = (stylesMap?.[penType]?.color ?? DEFAULT_PEN_STYLE.color).slice(0, 7);
  const hlColor = (stylesMap?.highlighter?.color ?? DEFAULT_PEN_STYLE.color).slice(0, 7);

  for (const [slotKey, mappedId] of Object.entries(SLOTS)) {
    const slot = slotKey as ToolbarSlotId;
    const id = slot === 'pen' && !actions.get(mappedId) ? 'tool.select:ballpoint' : mappedId;
    const action = actions.get(id);
    if (!action) continue;
    const fallback: IconName = slot === 'undo' ? 'undo-2' : slot === 'redo' ? 'redo-2' : 'pen';
    let icon: IconName = action.icon && isIconName(action.icon) ? action.icon : fallback;
    if (slot === 'pen') {
      icon = penType === 'pencil' ? 'pencil-line' : penTypeIcon(penType);
    } else if (slot === 'lasso' && selectionFiltersActive) {
      icon = 'lasso-select';
    }
    const shortcut = ariaKeyShortcuts(action.shortcuts);
    const hasPopover =
      slot === 'pen' ||
      slot === 'highlighter' ||
      slot === 'eraser' ||
      slot === 'shapes' ||
      slot === 'lasso' ||
      slot === 'text';
    const lockableTool = LOCKABLE_SLOT_TOOL[slot];
    const locked = lockableTool !== undefined && isSlotLocked(slot, toolSettings);
    const label = locked ? t('editor.toolLockedLabel', { label: action.title }) : action.title;
    items.push({
      id,
      slot,
      label,
      icon,
      disabled: !action.enabled(ctx),
      ...(action.checked && { pressed: action.checked(ctx) }),
      ...(shortcut && { ariaKeyShortcuts: shortcut }),
      ...(slot === 'pen' ? { inkColor: penColor } : {}),
      ...(slot === 'highlighter' ? { inkColor: hlColor } : {}),
      ...(hasPopover ? { hasPopover: true, expanded: openPopoverSlot === slot } : {}),
      ...(slot === 'previousTool' || lockableTool !== undefined ? { menu: true } : {}),
      ...(locked ? { locked: true } : {}),
    });
  }

  // Preset slots 1–4 (U2; components.md §1.3): filled presets + at most one add slot while P < 4.
  const presets = toolSettings?.presets ?? [];
  const { slotEntries } = resolvePresetSlots(PRESET_SLOTS.length, presets);
  const saveAction = actions.get('preset.saveCurrent');
  for (const entry of slotEntries) {
    if (entry.kind === 'filled') {
      const applyId = `preset.apply:${String(entry.index + 1)}`;
      const applyAction = actions.get(applyId);
      if (!applyAction) continue;
      const shortcut = ariaKeyShortcuts(applyAction.shortcuts);
      const feedback =
        presetFeedback?.presetId === entry.preset.id ? presetFeedback.kind : undefined;
      const inkHex = entry.preset.color.slice(0, 7);
      const validRgbHex = /^#[0-9a-fA-F]{6}$/.test(inkHex);
      const lowContrastLight =
        validRgbHex && contrastRatio(inkHex, THEME_COLORS.light.bg.surface) < 3;
      const lowContrastDark =
        validRgbHex && contrastRatio(inkHex, THEME_COLORS.dark.bg.surface) < 3;
      items.push({
        id: applyId,
        slot: entry.slot,
        label: buildPresetAriaLabel(entry.preset, entry.index + 1),
        menuLabel: buildPresetShortLabel(entry.preset, entry.index + 1),
        menuDetail: buildPresetMoreDetail(entry.preset),
        icon: presetIcon(entry.preset),
        inkColor: inkHex,
        // region C6
        ...(entry.preset.lineStyle !== undefined && { inkLineStyle: entry.preset.lineStyle }),
        // endregion C6
        ...(lowContrastLight && { lowContrastLight: true }),
        ...(lowContrastDark && { lowContrastDark: true }),
        presetKind: 'filled',
        widthBadge: formatPresetWidth(entry.preset.width),
        menu: true,
        pressed: applyAction.checked?.(ctx) === true,
        disabled: !applyAction.enabled(ctx),
        ...(shortcut && { ariaKeyShortcuts: shortcut }),
        ...(feedback && { presetFeedback: feedback }),
      });
    } else if (saveAction) {
      items.push({
        id: 'preset.saveCurrent',
        slot: entry.slot,
        label: saveAction.title,
        icon: 'plus',
        presetKind: 'add',
        disabled: !saveAction.enabled(ctx),
      });
    }
  }

  // Apply user tool-cluster order & hidden tools (B3 item 12).
  const ordered = toolbarPrefs
    ? applyToolbarOrder(items, toolbarPrefs.order, toolbarPrefs.hidden)
    : { items, hiddenMoreItems: [] as readonly MoreRowItem[] };

  const more: MoreRowItem[] = [];
  for (const [id, group, icon] of EXTRA_MORE) {
    const action = actions.get(id);
    if (action) {
      const menuCtx = { ...ctx, source: 'menu' } as const;
      const shortcut = ariaKeyShortcuts(action.shortcuts);
      more.push({
        id,
        group,
        icon,
        label: action.title,
        disabled: !action.enabled(menuCtx),
        ...(action.checked && { pressed: action.checked(menuCtx) }),
        ...(shortcut && { ariaKeyShortcuts: shortcut }),
      });
    }
  }
  for (const hiddenItem of ordered.hiddenMoreItems) {
    more.push(hiddenItem);
  }

  return { items: [...ordered.items], more };
}
