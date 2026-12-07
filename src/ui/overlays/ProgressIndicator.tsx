import type { JSX } from 'react';
import styles from './Overlays.module.css';

export interface ProgressIndicatorProps {
  readonly label: string;
  /** 0–100 for determinate bar; omit for indeterminate spinner. */
  readonly value?: number;
  readonly showLabel?: boolean;
  readonly className?: string;
}

export function ProgressIndicator({
  label,
  value,
  showLabel = false,
  className,
}: ProgressIndicatorProps): JSX.Element {
  if (value === undefined) {
    return (
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        className={[styles.spinner, className ?? ''].filter(Boolean).join(' ')}
      />
    );
  }

  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={[styles.progressWrap, className ?? ''].filter(Boolean).join(' ')}>
      {showLabel ? <span className={styles.progressLabel}>{label}</span> : null}
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        className={styles.progressTrack}
      >
        <div className={styles.progressFill} style={{ width: `${String(clamped)}%` }} />
      </div>
    </div>
  );
}
