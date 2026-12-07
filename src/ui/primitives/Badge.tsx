import type { JSX, ReactNode } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Indicators.module.css';

export type StatusTone = 'neutral' | 'accent' | 'success' | 'info' | 'warning' | 'danger';

const TONE_CLASS: Readonly<Record<StatusTone, string>> = {
  neutral: styles.toneNeutral ?? '',
  accent: styles.toneAccent ?? '',
  success: styles.toneSuccess ?? '',
  info: styles.toneInfo ?? '',
  warning: styles.toneWarning ?? '',
  danger: styles.toneDanger ?? '',
};

export interface BadgeProps {
  readonly icon: IconName;
  readonly tone?: StatusTone;
  readonly children: ReactNode;
  readonly className?: string;
}

export function Badge({ icon, tone = 'neutral', children, className }: BadgeProps): JSX.Element {
  return (
    <span className={[styles.badge, TONE_CLASS[tone], className ?? ''].filter(Boolean).join(' ')}>
      <Icon name={icon} size="sm" />
      <span>{children}</span>
    </span>
  );
}

export interface StatusPillProps {
  readonly icon: IconName;
  readonly tone?: StatusTone;
  readonly children: ReactNode;
  readonly onClick?: () => void;
  /** Accessible name — MUST start with the visible text (WCAG 2.5.3, D2f R6). */
  readonly ariaLabel?: string;
  readonly expanded?: boolean;
  readonly className?: string;
}

export function StatusPill({
  icon,
  tone = 'neutral',
  children,
  onClick,
  ariaLabel,
  expanded,
  className,
}: StatusPillProps): JSX.Element {
  const classes = [styles.statusPill, TONE_CLASS[tone], className ?? ''].filter(Boolean).join(' ');

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        aria-label={ariaLabel}
        aria-expanded={expanded}
        onClick={onClick}
      >
        <Icon name={icon} size="sm" />
        <span>{children}</span>
      </button>
    );
  }

  return (
    <span className={classes} aria-label={ariaLabel}>
      <Icon name={icon} size="sm" />
      <span>{children}</span>
    </span>
  );
}
