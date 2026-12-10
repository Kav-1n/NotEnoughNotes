import { useId, type JSX } from 'react';
import styles from './Forms.module.css';

export interface SliderProps {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly displayValue?: string;
  readonly valueText?: string;
  readonly describedBy?: string | undefined;
  readonly disabled?: boolean;
  readonly className?: string;
}

export function Slider({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
  displayValue,
  valueText,
  describedBy,
  disabled = false,
  className,
}: SliderProps): JSX.Element {
  const inputId = useId();
  return (
    <div className={[styles.sliderWrap, className ?? ''].filter(Boolean).join(' ')}>
      <div className={styles.sliderHead}>
        <label htmlFor={inputId}>{label}</label>
        <span className={styles.sliderVal}>
          <bdi>{displayValue ?? String(value)}</bdi>
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        className={styles.sliderInput}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={valueText ?? displayValue}
        aria-describedby={describedBy}
        onChange={(ev) => {
          onChange(Number(ev.currentTarget.value));
        }}
      />
    </div>
  );
}
