import { ariaKeyShortcuts, type ActionRegistry } from '@/engine/actions';
import { isIconName } from '@/ui/icons';
import type { MoreRowItem, ToolbarItem, ToolbarSlotId } from '@/ui/toolbar';
import { t } from '@/ui/strings';

const slots: Partial<Record<ToolbarSlotId, string>> = {
  pen: 'tool.select:ballpoint',
  highlighter: 'tool.select:highlighter',
  eraser: 'tool.select:eraser',
  lasso: 'tool.select:lasso',
  shapes: 'tool.select:shape',
  text: 'tool.select:text',
  image: 'image.insert',
  previousTool: 'tool.previous',
  preset1: 'preset.apply:1',
  preset2: 'preset.apply:2',
  preset3: 'preset.apply:3',
  preset4: 'preset.apply:4',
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

const extra = [
  ['page.prev', 'page', 'chevron-left'],
  ['page.next', 'page', 'chevron-right'],
  ['page.paperTemplate', 'page', 'layers'],
  ['page.toggleRightMargin', 'page', 'panel-right'],
  ['view.zoom100', 'page', 'crop'],
  ['view.zoomFit', 'page', 'crop'],
  ['help.shortcuts', 'help', 'keyboard'],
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
] as const;

export function toolbarItems(actions: ActionRegistry): {
  items: ToolbarItem[];
  more: MoreRowItem[];
} {
  const ctx = { screen: 'editor', source: 'toolbar' } as const;
  const items: ToolbarItem[] = [
    { id: 'back', slot: 'back', label: t('nav.backToLibrary'), icon: 'chevron-left' },
    { id: 'more', slot: 'more', label: t('editor.more'), icon: 'ellipsis' },
  ];
  for (const [slot, id] of Object.entries(slots)) {
    const action = actions.get(id);
    if (!action) continue;
    const fallback = slot === 'undo' ? 'undo-2' : slot === 'redo' ? 'redo-2' : 'pen';
    const shortcut = ariaKeyShortcuts(action.shortcuts);
    items.push({
      id,
      slot: slot as ToolbarSlotId,
      label: action.title,
      icon: action.icon && isIconName(action.icon) ? action.icon : fallback,
      disabled: !action.enabled(ctx),
      ...(action.checked && { pressed: action.checked(ctx) }),
      ...(shortcut && { ariaKeyShortcuts: shortcut }),
    });
  }
  const more: MoreRowItem[] = [];
  for (const [id, group, icon] of extra) {
    const action = actions.get(id);
    if (action)
      more.push({
        id,
        group,
        icon,
        label: action.title,
        disabled: !action.enabled({ ...ctx, source: 'menu' }),
      });
  }
  return { items, more };
}
