import type { ButtonHTMLAttributes, JSX } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Button.module.css';

export interface ToolButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly icon: IconName;
  readonly label: string;
  readonly selected?: boolean | undefined;
  /** When false, pressed toggles keep `.selected` without the solid tool tile (Ruling 6). Defaults to true. */
  readonly tile?: boolean | undefined;
  readonly expanded?: boolean | undefined;
  readonly hasPopover?: boolean | undefined;
  /** CSS color token (e.g. `var(--ink-lavender)`) rendered as the bottom ink bar on color-bearing tools. */
  readonly inkColor?: string | undefined;
  readonly badge?: 'warning' | 'danger' | undefined;
  readonly locked?: boolean | undefined;
  readonly accentSubtle?: boolean | undefined;
  readonly ariaKeyShortcuts?: string | undefined;
}

export function ToolButton({
  icon,
  label,
  selected,
  tile = true,
  expanded,
  hasPopover = false,
  inkColor,
  badge,
  locked = false,
  accentSubtle = false,
  ariaKeyShortcuts,
  type = 'button',
  className,
  ...rest
}: ToolButtonProps): JSX.Element {
  const classes = [
    styles.iconBtn,
    selected === true ? styles.selected : '',
    selected === true && tile ? styles.toolSelected : '',
    accentSubtle ? styles.accentSubtle : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      aria-label={label}
      aria-pressed={selected}
      aria-expanded={expanded}
      aria-haspopup={hasPopover ? 'dialog' : rest['aria-haspopup']}
      aria-keyshortcuts={ariaKeyShortcuts}
      data-tool-locked={locked ? 'true' : undefined}
      title={rest.title ?? label}
      {...rest}
    >
      <Icon name={icon} size="md" />
      {inkColor ? (
        <span className={styles.inkBar} style={{ backgroundColor: inkColor }} aria-hidden="true" />
      ) : null}
      {locked ? (
        <span className={styles.lockBadge} aria-hidden="true">
          <Icon name="pin" size={10} />
        </span>
      ) : null}
      {badge ? (
        <span
          className={[
            styles.badgeDot,
            badge === 'danger' ? styles.badgeDanger : styles.badgeWarning,
          ].join(' ')}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
