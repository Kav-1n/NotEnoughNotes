/**
 * The canvas context menu and its `menu.context` action (B3s item 11; B3s-fix ruling 12; 03-tool-options §3.2;
 * components.md §2.3). A long press or right-click runs `menu.context` with the press point; the menu opens there,
 * extending away from the writing hand, with Paste, Insert text box, Insert image, Add page and Paper & template.
 * - The action is registered while this component is mounted (an effect, unregistered on unmount) and the open state
 *   is per instance: nothing lives at module level.
 * - A row shows only when its action is registered, is disabled from the action's `enabled`, and runs with the press
 *   point. The registry's version counter re-renders the menu on every `changed()`.
 * - The top pill opens the radial palette (shown once `palette.radial` is registered, disabled from its `enabled`).
 */
import { useEffect, useRef, useState, type JSX } from 'react';
import type { Action, ActionContext } from '@/engine/actions/types';
import { useServices } from '@/app/services/context';
import type { IconName } from '@/ui/icons';
import { ContextMenu, type ContextMenuItem, type WritingHand } from '@/ui/overlays';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import styles from './CanvasContextMenu.module.css';
import {
  actionEnabled,
  useActionsVersion,
  useDismissOnOutside,
  useMeasuredSize,
  useWindowSize,
} from './hooks';
import { placeAtPoint } from './placeSelectionBar';

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Row {
  readonly id: string;
  readonly labelKey: StringKeyWithoutParams;
  readonly icon: IconName;
}

/** 03-tool-options §3.2, in order. */
export const CANVAS_MENU_ROWS: readonly Row[] = [
  { id: 'edit.paste', labelKey: 'selection.paste', icon: 'clipboard-paste' },
  { id: 'text.insertAt', labelKey: 'editor.insertTextBox', icon: 'type' },
  { id: 'image.insert', labelKey: 'editor.insertImage', icon: 'image-plus' },
  // region B3e
  { id: 'elements.open', labelKey: 'editor.elements', icon: 'sticker' },
  // endregion B3e
  { id: 'page.insertAfter', labelKey: 'editor.addPage', icon: 'file-plus' },
  { id: 'page.paperTemplate', labelKey: 'editor.paperTemplate', icon: 'layout-grid' },
];

export const RADIAL_ACTION_ID = 'palette.radial';

export interface CanvasContextMenuProps {
  /** The writing hand: the menu extends to the other side of the press point. */
  readonly hand: WritingHand;
}

export function CanvasContextMenu({ hand }: CanvasContextMenuProps): JSX.Element | null {
  const { actions } = useServices();
  useActionsVersion(actions);
  const viewport = useWindowSize();
  const rootRef = useRef<HTMLDivElement>(null);
  // `point` is the press point; `null` when `menu.context` ran without one (the viewport centre is used).
  const [menu, setMenu] = useState<{ readonly point: Point | null } | null>(null);
  const open = menu !== null;
  const size = useMeasuredSize(rootRef, open);

  useEffect(() => {
    const action: Action<undefined> = {
      id: 'menu.context',
      group: 'edit',
      title: t('editor.contextMenu'),
      enabled: () => true,
      run: (ctx) => {
        setMenu({ point: ctx.point ?? null });
      },
    };
    return actions.register(action);
  }, [actions]);

  const close = (): void => {
    setMenu(null);
  };
  useDismissOnOutside(open, [rootRef], close);

  if (menu === null) return null;
  const point = menu.point ?? { x: viewport.w / 2, y: viewport.h / 2 };
  const ctx: ActionContext = { screen: 'editor', source: 'menu', point };
  const items: ContextMenuItem[] = CANVAS_MENU_ROWS.filter(
    (r) => actions.get(r.id) !== undefined,
  ).map((r) => ({
    id: r.id,
    label: t(r.labelKey),
    icon: r.icon,
    disabled: !actionEnabled(actions, r.id, ctx),
    onSelect: () => {
      void actions.invoke(r.id, ctx);
    },
  }));
  const radialEnabled = actionEnabled(actions, RADIAL_ACTION_ID, ctx);
  const radial =
    actions.get(RADIAL_ACTION_ID) === undefined ? undefined : (
      <button
        type="button"
        className={styles.radialPill}
        disabled={!radialEnabled}
        onClick={() => {
          close();
          void actions.invoke(RADIAL_ACTION_ID, ctx);
        }}
      >
        {t('editor.radialPalette')}
      </button>
    );
  const place = placeAtPoint(point, size ?? { w: 0, h: 0 }, viewport, hand);
  return (
    <div ref={rootRef} className={styles.anchor} style={{ left: place.left, top: place.top }}>
      <ContextMenu
        open
        onClose={close}
        label={t('editor.contextMenu')}
        groups={items.length > 0 ? [{ id: 'canvas', items }] : []}
        topSlot={radial}
      />
    </div>
  );
}
