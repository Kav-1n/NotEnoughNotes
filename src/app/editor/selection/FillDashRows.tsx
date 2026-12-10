/**
 * More's Fill and Line style rows (C6 item 11), below the Size Stepper in the menu's bottom slot ("Size and style").
 * The Fill `Switch` shows while the selection has a fillable shape (`fill` not null) and is on when every one is
 * filled; the Line style `SegmentedControl` shows while it has a Ballpoint or Fineliner stroke (`lineStyle` not null)
 * and checks no segment when the styles are mixed. A row shows only when its action is registered and is inert while
 * the action is disabled (read-only), like the menu's other rows.
 */
import type { FocusEvent, JSX } from 'react';
import type { LineStyle } from '@/ink';
import type { SelectionSnapshot } from '@/engine';
import type { ActionContext, ActionRegistry } from '@/engine/actions/types';
import { SegmentedControl, Switch } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { FILL_ACTION_ID, LINE_STYLES, lineStyleActionId } from './fillDash';
import { actionEnabled } from './hooks';
import styles from './SelectionActionBar.module.css';

const MENU: ActionContext = { screen: 'editor', source: 'menu' };

type RowActions = Pick<ActionRegistry, 'get' | 'invoke'>;
type RowSnap = Pick<SelectionSnapshot, 'fill' | 'lineStyle'>;

function showsFill(actions: RowActions, snap: RowSnap): boolean {
  return (snap.fill ?? null) !== null && actions.get(FILL_ACTION_ID) !== undefined;
}

function showsLineStyle(actions: RowActions, snap: RowSnap): boolean {
  return (snap.lineStyle ?? null) !== null && actions.get(lineStyleActionId('solid')) !== undefined;
}

/** True when at least one of the rows shows for this selection. */
export function fillDashRowsShow(actions: RowActions, snap: RowSnap): boolean {
  return showsFill(actions, snap) || showsLineStyle(actions, snap);
}

const LINE_LABEL: Readonly<
  Record<LineStyle, 'toolOptions.lineSolid' | 'toolOptions.lineDashed' | 'toolOptions.lineDotted'>
> = {
  solid: 'toolOptions.lineSolid',
  dashed: 'toolOptions.lineDashed',
  dotted: 'toolOptions.lineDotted',
};

export interface FillDashRowsProps {
  readonly actions: RowActions;
  readonly snap: RowSnap;
}

export function FillDashRows({ actions, snap }: FillDashRowsProps): JSX.Element {
  const fill = snap.fill ?? null;
  const lineStyle = snap.lineStyle ?? null;
  const fillEnabled = actionEnabled(actions, FILL_ACTION_ID, MENU);
  const lineEnabled = actionEnabled(actions, lineStyleActionId('solid'), MENU);
  const options = LINE_STYLES.map((value) => ({
    value,
    label: t(LINE_LABEL[value]),
    disabled: !lineEnabled,
  }));
  // A mixed selection checks no segment, so none is in the tab order: the wrapper takes Tab and hands focus to the
  // first segment (arrow keys then move and apply, as in any radiogroup); focus coming back from inside stays on it.
  const mixed = lineStyle === 'mixed';
  const onWrapperFocus = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return;
    const from = event.relatedTarget;
    if (from instanceof Node && event.currentTarget.contains(from)) return;
    event.currentTarget.querySelector<HTMLButtonElement>('[role="radio"]:not(:disabled)')?.focus();
  };
  return (
    <div className={styles.steppers} data-testid="nen-fill-dash-rows">
      {fill !== null && showsFill(actions, snap) && (
        <div className={styles.stepRow}>
          {/* The label and its switch share one 44 pt row (C6 review minor 4). */}
          <div className={styles.pageRow}>
            <span className={styles.stepLabel} aria-hidden="true">
              {t('selection.fill')}
            </span>
            <Switch
              checked={fill === 'all'}
              label={t('selection.fill')}
              disabled={!fillEnabled}
              onChange={(on) => {
                void actions.invoke(FILL_ACTION_ID, MENU, { on });
              }}
            />
          </div>
        </div>
      )}
      {lineStyle !== null && showsLineStyle(actions, snap) && (
        <div className={styles.stepRow}>
          <span className={styles.stepLabel} aria-hidden="true">
            {t('toolOptions.lineStyle')}
          </span>
          <div
            tabIndex={mixed && lineEnabled ? 0 : undefined}
            onFocus={mixed ? onWrapperFocus : undefined}
          >
            <SegmentedControl<LineStyle | 'mixed'>
              label={t('toolOptions.lineStyle')}
              value={lineStyle}
              options={options}
              onChange={(value) => {
                if (value !== 'mixed') void actions.invoke(lineStyleActionId(value), MENU);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
