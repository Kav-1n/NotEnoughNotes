import { useRef, type JSX, type KeyboardEvent } from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Forms.module.css';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly roleMode?: 'radiogroup' | 'tablist';
  readonly className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  roleMode = 'radiogroup',
  className,
}: SegmentedControlProps<T>): JSX.Element {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const itemRole = roleMode === 'tablist' ? 'tab' : 'radio';

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>): void => {
    const enabledIndices = options.map((opt, i) => (opt.disabled ? -1 : i)).filter((i) => i >= 0);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(index);
    let nextIdx: number | undefined;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (event.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    } else {
      return;
    }

    if (nextIdx === undefined) return;
    event.preventDefault();
    const target = options[nextIdx];
    if (target) {
      onChange(target.value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role={roleMode}
      aria-label={label}
      className={[styles.segmented, className ?? ''].filter(Boolean).join(' ')}
    >
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={itemRole}
            aria-checked={roleMode === 'radiogroup' ? selected : undefined}
            aria-selected={roleMode === 'tablist' ? selected : undefined}
            tabIndex={selected ? 0 : -1}
            disabled={opt.disabled}
            className={[styles.segBtn, selected ? styles.segBtnActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              if (!opt.disabled) {
                onChange(opt.value);
              }
            }}
            onKeyDown={(ev) => {
              handleKeyDown(idx, ev);
            }}
          >
            {opt.icon ? <Icon name={opt.icon} size="sm" /> : null}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
