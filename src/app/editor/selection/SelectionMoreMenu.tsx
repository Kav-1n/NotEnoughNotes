/**
 * The selection bar's More menu (B3s item 7; B3s-fix rulings 5, 8, 13, 14 and 17; B3s-fix2 ruling 1;
 * 04-selection-objects §1.1): Share image, Move to page…, Move here | Rotate left and right 90°, and for images Crop and
 * the z-order rows | Delete, with the Size Stepper below the list (Stroke width lives in the recolour row). A row shows
 * only when its action is registered and is disabled from the action's `enabled`, so read-only keeps the rows visible
 * but inert. It opens one row above or below the bar, away from the box, lined up with More on the side away from the
 * writing hand. It never covers the bar: when it does not fit away from the box (a short landscape window), it stays
 * there while that room shows at least half of it, even if it would fit whole over the box, so the Size preview stays
 * visible, else it takes the roomier side; either way it is capped to the room on its side and scrolls (`placeBeside`).
 */
import { useState, type JSX, type ReactNode, type RefObject } from 'react';
import type { SelectionSnapshot } from '@/engine';
import type { ActionContext, ActionRegistry } from '@/engine/actions/types';
import { SIZE_STEP_PCT } from '@/engine/selection/constants';
import { useServices } from '@/app/services/context';
import { isIconName, type IconName } from '@/ui/icons';
import {
  ContextMenu,
  type ContextMenuGroup,
  type ContextMenuItem,
  type WritingHand,
} from '@/ui/overlays';
import { Stepper } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { imagesOnly, sizeStepPercent } from './barModel';
import { actionEnabled, useActionsVersion, useNaturalSize } from './hooks';
import { placeBeside, type BarRect, type Size } from './placeSelectionBar';
import styles from './SelectionActionBar.module.css';
// region C3
import { ArrowheadsRow, showArrowheads } from './ArrowheadsRow';
// endregion C3
// region C6
import { FillDashRows, fillDashRowsShow } from './FillDashRows';
// endregion C6

const MENU: ActionContext = { screen: 'editor', source: 'menu' };
/** The Size Stepper starts at 100% each time More opens: sizes are relative to the selection as it was then. */
const SIZE_START_PCT = 100;

type MenuActions = Pick<ActionRegistry, 'get' | 'invoke'>;
type MenuSnap = Pick<SelectionSnapshot, 'hasInk' | 'kinds'>;

interface RowOptions {
  readonly key?: string;
  readonly args?: unknown;
  readonly danger?: boolean;
}

function row(
  actions: MenuActions,
  id: string,
  label: string,
  icon: IconName,
  opts: RowOptions = {},
): ContextMenuItem[] {
  if (actions.get(id) === undefined) return [];
  return [
    {
      id: opts.key ?? id,
      label,
      icon,
      danger: opts.danger,
      disabled: !actionEnabled(actions, id, MENU),
      onSelect: () => {
        void actions.invoke(id, MENU, opts.args);
      },
    },
  ];
}

/** A row named and drawn by its action's owner (the image z-order rows; B3s-fix ruling 14). */
function ownedRow(actions: MenuActions, id: string): ContextMenuItem[] {
  const action = actions.get(id);
  if (action === undefined) return [];
  return row(actions, id, action.title, isIconName(action.icon) ? action.icon : 'layers');
}

/** The More menu's rows, empty groups left out. `onMoveToPage` opens the page picker. */
export function moreMenuGroups(
  actions: MenuActions,
  snap: MenuSnap,
  onMoveToPage: () => void,
): ContextMenuGroup[] {
  const moveToPage: ContextMenuItem[] =
    actions.get('selection.moveToPage') === undefined
      ? []
      : [
          {
            id: 'selection.moveToPage',
            label: t('selection.moveToPage'),
            icon: 'arrow-up-down',
            disabled: !actionEnabled(actions, 'selection.moveToPage', MENU),
            onSelect: onMoveToPage,
          },
        ];
  const imageRows = imagesOnly(snap)
    ? [
        ...row(actions, 'image.crop', t('selection.crop'), 'crop'),
        ...ownedRow(actions, 'image.bringForward'),
        ...ownedRow(actions, 'image.sendBackward'),
      ]
    : [];
  const groups: ContextMenuGroup[] = [
    {
      id: 'move',
      items: [
        ...row(actions, 'selection.shareImage', t('selection.shareImage'), 'share'),
        ...moveToPage,
        ...row(actions, 'selection.moveHere', t('selection.moveHere'), 'arrow-left-right'),
      ],
    },
    {
      id: 'arrange',
      items: [
        ...row(actions, 'selection.rotate90', t('selection.rotateLeft'), 'rotate-ccw', {
          key: 'selection.rotate90:left',
          args: { dir: 'left' },
        }),
        ...row(actions, 'selection.rotate90', t('selection.rotateRight'), 'rotate-cw', {
          key: 'selection.rotate90:right',
          args: { dir: 'right' },
        }),
        ...imageRows,
      ],
    },
    {
      id: 'delete',
      items: row(actions, 'edit.delete', t('selection.delete'), 'trash', { danger: true }),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

const noop = (): void => undefined;

/** More has a row or a Stepper to show for this selection. */
export function moreMenuHasContent(actions: MenuActions, snap: MenuSnap): boolean {
  return (
    moreMenuGroups(actions, snap, noop).length > 0 || actions.get('selection.scale') !== undefined
  );
}

export interface SelectionMoreMenuProps {
  readonly id: string;
  readonly snap: SelectionSnapshot;
  /** The More button's rectangle (client px). */
  readonly anchor: BarRect;
  readonly viewport: Size;
  /** Open above the bar (the bar sits above the box) rather than below it. */
  readonly preferAbove: boolean;
  /** Compact width class: the safe area starts below the compact top chrome. */
  readonly compact: boolean;
  readonly hand: WritingHand;
  readonly rootRef: RefObject<HTMLDivElement | null>;
  readonly onClose: () => void;
  readonly onMoveToPage: () => void;
}

export function SelectionMoreMenu({
  id,
  snap,
  anchor,
  viewport,
  preferAbove,
  compact,
  hand,
  rootRef,
  onClose,
  onMoveToPage,
}: SelectionMoreMenuProps): JSX.Element {
  const { actions } = useServices();
  useActionsVersion(actions);
  const size = useNaturalSize(rootRef);
  const [sizePct, setSizePct] = useState(SIZE_START_PCT);

  const groups = moreMenuGroups(actions, snap, onMoveToPage);
  const showSize = actions.get('selection.scale') !== undefined;
  const sizeLabel = t('selection.size');
  const steppers: ReactNode = showSize ? (
    <div className={styles.steppers}>
      <div className={styles.stepRow}>
        <span className={styles.stepLabel} aria-hidden="true">
          {sizeLabel}
        </span>
        <Stepper
          label={sizeLabel}
          value={sizePct}
          min={SIZE_STEP_PCT}
          max={Number.POSITIVE_INFINITY}
          step={SIZE_STEP_PCT}
          displayValue={t('selection.sizeValue', { value: Math.round(sizePct) })}
          disabled={!actionEnabled(actions, 'selection.scale', MENU)}
          onChange={(next) => {
            void actions.invoke('selection.scale', MENU, {
              percent: sizeStepPercent(sizePct, next),
            });
            setSizePct(next);
          }}
        />
      </div>
    </div>
  ) : undefined;

  const bottomRows: ReactNode[] = [];
  // region C3
  if (showArrowheads(actions, snap)) {
    bottomRows.push(<ArrowheadsRow key="c3.arrowheads" actions={actions} snap={snap} />);
  }
  // endregion C3
  // region C6
  if (fillDashRowsShow(actions, snap)) {
    bottomRows.push(<FillDashRows key="c6.fillDash" actions={actions} snap={snap} />);
  }
  // endregion C6
  const bottomSlot: ReactNode =
    bottomRows.length === 0 ? (
      steppers
    ) : (
      <>
        {steppers}
        {bottomRows}
      </>
    );
  const bottomSlotLabel = bottomRows.length === 0 ? sizeLabel : t('selection.sizeAndStyle');

  const place = placeBeside(
    anchor,
    size ?? { w: 0, h: 0 },
    viewport,
    preferAbove,
    hand === 'right' ? 'end' : 'start',
    compact,
  );
  return (
    <div
      ref={rootRef}
      id={id}
      className={styles.menuAnchor}
      style={{ left: place.left, top: place.top, maxHeight: place.maxHeight }}
    >
      <ContextMenu
        open
        onClose={onClose}
        label={t('selection.more')}
        groups={groups}
        bottomSlot={bottomSlot}
        bottomSlotLabel={bottomSlotLabel}
      />
    </div>
  );
}
