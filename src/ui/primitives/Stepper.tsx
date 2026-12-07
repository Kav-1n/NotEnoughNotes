import type { JSX } from 'react';
import { t } from '@/ui/strings';
import styles from './Forms.module.css';

export interface StepperProps {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly onChange: (value: number) => void;
  readonly displayValue?: string;
  readonly label: string;
  readonly decreaseLabel?: string;
  readonly increaseLabel?: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  displayValue,
  label,
  decreaseLabel = t('a11y.stepperDecrease'),
  increaseLabel = t('a11y.stepperIncrease'),
  disabled = false,
  className,
}: StepperProps): JSX.Element {
  const atMin = disabled || value <= min;
  const atMax = disabled || value >= max;

  return (
    <div
      role="group"
      aria-label={label}
      className={[styles.stepper, className ?? ''].filter(Boolean).join(' ')}
    >
      <button
        type="button"
        className={styles.stepperBtn}
        aria-label={decreaseLabel}
        aria-disabled={atMin ? 'true' : undefined}
        onClick={() => {
          if (!atMin) {
            onChange(Math.max(min, value - step));
          }
        }}
      >
        <span aria-hidden="true">−</span>
      </button>
      <span className={styles.stepperVal}>
        <bdi>{displayValue ?? String(value)}</bdi>
      </span>
      <button
        type="button"
        className={styles.stepperBtn}
        aria-label={increaseLabel}
        aria-disabled={atMax ? 'true' : undefined}
        onClick={() => {
          if (!atMax) {
            onChange(Math.min(max, value + step));
          }
        }}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}
