/**
 * The More menu's Arrowheads row (C3 item 9): a group named "Arrowheads" with two 44 x 44 pt
 * toggle buttons, Start arrowhead and End arrowhead (`aria-pressed`), each showing the direction
 * that end of the line points. It shows only while the selection is one pen line, polyline or
 * arrow and both actions are registered; a read-only page keeps it visible but inert, as every
 * More row. Buttons take Tab focus and toggle with Space or Return.
 */
import type { JSX } from 'react';
import type { SelectionSnapshot } from '@/engine';
import type { ActionContext, ActionRegistry } from '@/engine/actions/types';
import { arrowKit, SHAPE_KIND, type ArrowDirection } from '@/ink';
import type { IconName } from '@/ui/icons';
import { IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { ARROW_END_ACTION, ARROW_START_ACTION } from './arrows';
import { actionEnabled } from './hooks';
import styles from './SelectionActionBar.module.css';

const MENU: ActionContext = { screen: 'editor', source: 'menu' };

type RowActions = Pick<ActionRegistry, 'get' | 'invoke'>;
type RowSnap = Pick<SelectionSnapshot, 'hasPen' | 'shape'>;

/** Whether the row shows: both toggles registered and the selection one pen line or polyline. */
export function showArrowheads(actions: Pick<ActionRegistry, 'get'>, snap: RowSnap): boolean {
  const kind = snap.shape?.kind;
  return (
    actions.get(ARROW_START_ACTION) !== undefined &&
    actions.get(ARROW_END_ACTION) !== undefined &&
    snap.hasPen &&
    (kind === SHAPE_KIND.line || kind === SHAPE_KIND.polyline)
  );
}

/** The nearest of the four move icons to a page direction (y grows downwards). */
export function directionIcon(d: ArrowDirection | undefined, fallback: IconName): IconName {
  if (d === undefined || (d.x === 0 && d.y === 0)) return fallback;
  if (Math.abs(d.x) >= Math.abs(d.y)) return d.x < 0 ? 'move-left' : 'move-right';
  return d.y < 0 ? 'move-up' : 'move-down';
}

function isChecked(actions: RowActions, id: string): boolean {
  try {
    return actions.get(id)?.checked?.(MENU) === true;
  } catch {
    return false;
  }
}

export interface ArrowheadsRowProps {
  readonly actions: RowActions;
  readonly snap: RowSnap;
}

export function ArrowheadsRow({ actions, snap }: ArrowheadsRowProps): JSX.Element {
  const label = t('selection.arrowheads');
  const directions =
    snap.shape === null ? null : (arrowKit()?.arrowEndDirections(snap.shape) ?? null);
  const toggle = (id: string, name: string, icon: IconName): JSX.Element => (
    <IconButton
      icon={icon}
      label={name}
      pressed={isChecked(actions, id)}
      disabled={!actionEnabled(actions, id, MENU)}
      onClick={() => {
        void actions.invoke(id, MENU);
      }}
    />
  );
  return (
    <div className={styles.steppers} role="group" aria-label={label}>
      <div className={styles.stepRow}>
        <span className={styles.stepLabel} aria-hidden="true">
          {label}
        </span>
        <div className={styles.pageRow}>
          {toggle(
            ARROW_START_ACTION,
            t('selection.arrowStart'),
            directionIcon(directions?.start, 'move-left'),
          )}
          {toggle(
            ARROW_END_ACTION,
            t('selection.arrowEnd'),
            directionIcon(directions?.end, 'move-right'),
          )}
        </div>
      </div>
    </div>
  );
}
