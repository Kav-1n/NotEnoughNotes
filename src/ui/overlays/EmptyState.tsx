import type { JSX, ReactNode } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Overlays.module.css';

export interface EmptyStateProps {
  readonly icon: IconName;
  readonly title: string;
  readonly body?: string;
  readonly actions?: ReactNode;
  readonly className?: string;
}

export function EmptyState({
  icon,
  title,
  body,
  actions,
  className,
}: EmptyStateProps): JSX.Element {
  return (
    <div className={[styles.empty, className ?? ''].filter(Boolean).join(' ')}>
      <div className={styles.emptyIcon} aria-hidden="true">
        <Icon name={icon} size="lg" />
      </div>
      <h2 className={styles.emptyTitle}>{title}</h2>
      {body ? <p className={styles.emptyBody}>{body}</p> : null}
      {actions ? <div className={styles.emptyActions}>{actions}</div> : null}
    </div>
  );
}
