/**
 * The Move to page picker (B3s item 7; 04-selection-objects §1.1 item 6): a popover anchored to the selection bar
 * with a page Stepper and a Move button, on the side of the bar away from the box (B3s-fix2 ruling 2). It starts on
 * the next page (the previous one from the last page). The page
 * count is the `page` topic's `total` (B3s-fix ruling 6). The Stepper and Move are disabled from
 * `selection.moveToPage`'s `enabled` (ruling 8), and Move is also disabled on the selection's own page.
 */
import { useState, type JSX } from 'react';
import { Popover, type WritingHand } from '@/ui/overlays';
import { Button, Stepper } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { defaultTargetPage } from './barModel';
import type { BarRect } from './placeSelectionBar';
import styles from './SelectionActionBar.module.css';

export interface MoveToPagePickerProps {
  /** The selection's page number, 1-based (0 when unknown). */
  readonly ownPageNo: number;
  /** The notebook's page count. */
  readonly total: number;
  /** `selection.moveToPage` is enabled. */
  readonly enabled: boolean;
  /** The bar's rectangle (client px). */
  readonly anchor: BarRect;
  /** Open above the bar (the bar sits above the box) rather than below it. */
  readonly preferAbove: boolean;
  readonly hand: WritingHand;
  readonly compact: boolean;
  /** Moves the selection to `pageNo` (1-based). */
  readonly onMove: (pageNo: number) => void;
  readonly onClose: () => void;
}

export function MoveToPagePicker({
  ownPageNo,
  total,
  enabled,
  anchor,
  preferAbove,
  hand,
  compact,
  onMove,
  onClose,
}: MoveToPagePickerProps): JSX.Element {
  const max = Math.max(1, total);
  const [picked, setPicked] = useState(() => defaultTargetPage(ownPageNo, max));
  const pageNo = Math.min(Math.max(picked, 1), max);
  const canMove = enabled && pageNo !== ownPageNo;
  const label = t('selection.page');
  return (
    <Popover
      open
      onClose={onClose}
      title={t('selection.moveToPageTitle')}
      anchorRect={{
        left: anchor.x,
        top: anchor.y,
        right: anchor.x + anchor.w,
        bottom: anchor.y + anchor.h,
        width: anchor.w,
        height: anchor.h,
      }}
      hand={hand}
      compact={compact}
      side={preferAbove ? 'above' : 'below'}
      className={styles.pagePicker ?? ''}
    >
      <div className={styles.pageRow}>
        <span className={styles.stepLabel} aria-hidden="true">
          {label}
        </span>
        <Stepper
          label={label}
          value={pageNo}
          min={1}
          max={max}
          displayValue={t('editor.pageIndicator', { current: pageNo, total: max })}
          disabled={!enabled}
          onChange={setPicked}
        />
      </div>
      <Button
        variant="primary"
        pill
        aria-disabled={canMove ? undefined : 'true'}
        onClick={() => {
          if (!canMove) return;
          onMove(pageNo);
          onClose();
        }}
      >
        {t('selection.moveToPageConfirm')}
      </Button>
    </Popover>
  );
}
