import { useId, type JSX } from 'react';
import { Icon } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import { NEW_CONTEXT_LINK } from '../links';
import type { SyncControls } from '../store';
import { cx } from './cx';
import type { ProblemAction, ProblemCommand, ProblemRow, ProblemTone } from './problems';
import styles from './SyncUi.module.css';

/** Maps a row's command to the controls; a link navigates by itself, so it needs no call. */
export function runProblemCommand(controls: SyncControls, command: ProblemCommand): void {
  switch (command.type) {
    case 'resolve':
      void controls.resolve(command.action);
      return;
    case 'signIn':
      void controls.signIn();
      return;
    case 'syncNow':
      void controls.syncNow();
      return;
    case 'link':
      return;
  }
}

export const TONE_CLASS: Readonly<Record<ProblemTone, string | undefined>> = {
  danger: styles.cardDanger,
  warning: styles.cardWarning,
  info: styles.cardInfo,
};

export interface ProblemActionsProps {
  readonly actions: readonly ProblemAction[];
  readonly controls: SyncControls;
  /** Runs before a command (the popover closes before a redirect or a dialog). */
  readonly onAction?: (action: ProblemAction) => void;
}

/** A row's actions as 44 pt filled pills: the first primary, the rest secondary. */
export function ProblemActions({
  actions,
  controls,
  onAction,
}: ProblemActionsProps): JSX.Element | null {
  if (actions.length === 0) {
    return null;
  }
  return (
    <div className={styles.cardActions}>
      {actions.map((action, index) => {
        const { command } = action;
        if (command.type === 'link') {
          return (
            <a
              key={action.id}
              href={command.href}
              {...NEW_CONTEXT_LINK}
              className={styles.linkButton}
              data-sync-action={action.id}
              onClick={() => onAction?.(action)}
            >
              <span>{action.label}</span>
              {action.icon === undefined ? null : <Icon name={action.icon} size="sm" />}
            </a>
          );
        }
        return (
          <Button
            key={action.id}
            variant={index === 0 ? 'primary' : 'secondary'}
            pill
            {...(action.icon === undefined ? {} : { icon: action.icon })}
            data-sync-action={action.id}
            onClick={() => {
              onAction?.(action);
              runProblemCommand(controls, command);
            }}
          >
            {action.label}
          </Button>
        );
      })}
    </div>
  );
}

export interface ProblemCardProps {
  readonly row: ProblemRow;
  readonly controls: SyncControls;
  readonly onAction?: (action: ProblemAction) => void;
}

/** One problem in the popover (never a SafetyBanner there: the banner is the editor's, the card is the detail). */
export function ProblemCard({ row, controls, onAction }: ProblemCardProps): JSX.Element {
  const titleId = useId();
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-sync-problem={row.id}
      className={cx(styles.card, TONE_CLASS[row.tone])}
    >
      <p id={titleId} className={styles.cardTitle}>
        <span className={styles.cardIcon}>
          <Icon name={row.icon} size="sm" />
        </span>
        <span>{row.title}</span>
      </p>
      {row.subject === undefined ? null : <p className={styles.cardSubject}>{row.subject}</p>}
      {row.body === undefined ? null : <p className={styles.cardBody}>{row.body}</p>}
      <ProblemActions
        actions={row.actions}
        controls={controls}
        {...(onAction === undefined ? {} : { onAction })}
      />
    </div>
  );
}
