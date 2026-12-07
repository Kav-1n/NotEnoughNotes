import type { JSX, ReactNode } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Forms.module.css';

export interface ListRowProps {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly icon?: IconName;
  readonly iconBadge?: boolean;
  readonly trailing?: ReactNode;
  readonly chevron?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
  readonly className?: string;
  readonly ariaLabel?: string;
}

export function ListRow({
  title,
  subtitle,
  icon,
  iconBadge = false,
  trailing,
  chevron = false,
  selected = false,
  disabled = false,
  onClick,
  className,
  ariaLabel,
}: ListRowProps): JSX.Element {
  const classes = [styles.listRow, selected ? styles.listRowSelected : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <span className={styles.listLead}>
        {icon ? (
          iconBadge ? (
            <span className={styles.listIconBadge} aria-hidden="true">
              <Icon name={icon} size="sm" />
            </span>
          ) : (
            <Icon name={icon} size="md" />
          )
        ) : null}
        <span className={styles.listText}>
          <span className={styles.listTitle}>{title}</span>
          {subtitle ? <span className={styles.listSub}>{subtitle}</span> : null}
        </span>
      </span>
      {trailing !== undefined || chevron ? (
        <span className={styles.listTrail}>
          {trailing}
          {chevron ? <Icon name="chevron-right" size="sm" /> : null}
        </span>
      ) : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        disabled={disabled}
        aria-pressed={selected || undefined}
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return <div className={classes}>{content}</div>;
}
