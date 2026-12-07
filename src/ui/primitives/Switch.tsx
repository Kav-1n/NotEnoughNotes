import type { JSX } from 'react';
import styles from './Forms.module.css';

export interface SwitchProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label?: string;
  readonly labelledBy?: string;
  readonly disabled?: boolean;
  readonly id?: string;
  readonly className?: string;
}

export function Switch({
  checked,
  onChange,
  label,
  labelledBy,
  disabled = false,
  id,
  className,
}: SwitchProps): JSX.Element {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      className={[styles.switchBtn, checked ? styles.switchOn : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      onClick={() => {
        if (!disabled) {
          onChange(!checked);
        }
      }}
    >
      <span className={styles.switchTrack} aria-hidden="true">
        <span className={styles.switchThumb} />
      </span>
    </button>
  );
}
