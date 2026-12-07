import type { JSX } from 'react';
import { Icon } from '@/ui/icons';
import styles from './Indicators.module.css';

export interface ColorSwatchProps {
  /** CSS token color expression (e.g. `var(--ink-lavender)`). */
  readonly color: string;
  /** Human-readable color name (e.g. `"Deep Teal"`), never raw hex alone. */
  readonly label: string;
  readonly selected?: boolean;
  readonly checkTone?: 'light' | 'dark';
  readonly roleMode?: 'radio' | 'button';
  readonly disabled?: boolean;
  readonly onSelect: () => void;
  readonly className?: string;
}

export function ColorSwatch({
  color,
  label,
  selected = false,
  checkTone = 'light',
  roleMode = 'button',
  disabled = false,
  onSelect,
  className,
}: ColorSwatchProps): JSX.Element {
  return (
    <button
      type="button"
      role={roleMode === 'radio' ? 'radio' : undefined}
      aria-checked={roleMode === 'radio' ? selected : undefined}
      aria-pressed={roleMode === 'button' ? selected : undefined}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={[styles.swatchBtn, selected ? styles.swatchSelected : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      onClick={onSelect}
    >
      <span
        className={[styles.swatchDot, checkTone === 'dark' ? styles.swatchCheckDark : '']
          .filter(Boolean)
          .join(' ')}
        style={{ backgroundColor: color }}
        aria-hidden="true"
      >
        {selected ? <Icon name="check" size="sm" /> : null}
      </span>
    </button>
  );
}
