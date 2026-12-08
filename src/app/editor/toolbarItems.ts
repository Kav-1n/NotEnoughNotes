/**
 * Editor toolbar row id → action id map and item builder (B1b item 17, B3 item 12).
 */
import { ariaKeyShortcuts, type ActionRegistry } from '@/engine/actions';
import type { ToolSettingsSnapshot } from '@/engine/types';
import {
  DEFAULT_PEN_STYLE,
  TOOL_CODE_TO_ID,
  type StoredPreset,
  type ToolbarPrefs,
} from '@/engine/tools/prefs';
import { isIconName, type IconName } from '@/ui/icons';
import type { MoreRowItem, ToolbarItem, ToolbarSlotId } from '@/ui/toolbar';
import { t } from '@/ui/strings';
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
  record: 'audio.record',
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

const PRESET_SLOTS: readonly ToolbarSlotId[] = ['preset1', 'preset2', 'preset3', 'preset4'];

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
  // region B6
  // endregion B6
  // region B7
  // endregion B7
  // region B8
  // endregion B8
  // region B10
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
}

function presetIcon(preset: StoredPreset): IconName {
  const id = TOOL_CODE_TO_ID[preset.tool];
  if (id === 'fountain') return 'fountain-pen';
  if (id === 'highlighter') return 'highlighter';
  if (id === 'ballpoint') return 'pencil';
  // B3x: pencil preset icon
  if (id === 'pencil') return 'pencil-line';
  return 'pen';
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
    readOnly = false,
  } = options;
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
      icon =
        penType === 'fountain'
          ? 'fountain-pen'
          : penType === 'ballpoint'
            ? 'pencil'
            : penType === 'pencil'
              ? 'pencil-line' // B3x
              : 'pen';
    } else if (slot === 'lasso' && selectionFiltersActive) {
      icon = 'lasso-select';
    }
    const shortcut = ariaKeyShortcuts(action.shortcuts);
    items.push({
      id,
      slot,
      label: action.title,
      icon,
      disabled: !action.enabled(ctx),
      ...(action.checked && { pressed: action.checked(ctx) }),
      ...(shortcut && { ariaKeyShortcuts: shortcut }),
      ...(slot === 'pen' ? { inkColor: penColor, hasPopover: true } : {}),
      ...(slot === 'highlighter' ? { inkColor: hlColor, hasPopover: true } : {}),
      ...(slot === 'eraser' || slot === 'shapes' || slot === 'lasso' || slot === 'text'
        ? { hasPopover: true }
        : {}),
      ...(slot === 'previousTool' ? { menu: true } : {}),
    });
  }

  // Preset slots 1–4 with menu: true; empty slot shows '+' and pins current pen (B3 item 11).
  const presets = toolSettings?.presets ?? [];
  for (let i = 0; i < PRESET_SLOTS.length; i++) {
    const slot = PRESET_SLOTS[i];
    if (!slot) continue;
    const preset = presets[i];
    const applyId = `preset.apply:${String(i + 1)}`;
    const applyAction = actions.get(applyId);
    if (preset && applyAction) {
      const shortcut = ariaKeyShortcuts(applyAction.shortcuts);
      items.push({
        id: applyId,
        slot,
        label: preset.name ?? applyAction.title,
        icon: presetIcon(preset),
        inkColor: preset.color.slice(0, 7),
        menu: true,
        disabled: !applyAction.enabled(ctx),
        ...(shortcut && { ariaKeyShortcuts: shortcut }),
      });
    } else if (actions.get('tool.select:pen')) {
      items.push({
        id: `preset.pin:${String(i + 1)}`,
        slot,
        label: t('toolOptions.presetAdd', { n: i + 1 }),
        icon: 'plus',
        disabled: readOnly,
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
