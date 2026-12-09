import { useId, type JSX, type ReactNode } from 'react';
import { SegmentedControl, Slider, Switch, type SegmentedOption } from '@/ui/primitives';
import styles from './Settings.module.css';

function cx(...names: (string | undefined)[]): string {
  return names.filter((n) => n !== undefined && n !== '').join(' ');
}

export interface SettingsCardProps {
  readonly heading?: string;
  readonly padded?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
}

export function SettingsCard({
  heading,
  padded = false,
  testId,
  children,
}: SettingsCardProps): JSX.Element {
  const headingId = useId();
  return (
    <section
      className={styles.group}
      aria-labelledby={heading !== undefined ? headingId : undefined}
      data-testid={testId}
    >
      {heading !== undefined ? (
        <h3 id={headingId} className={styles.groupHeading}>
          {heading}
        </h3>
      ) : null}
      <div className={padded ? cx(styles.card, styles.cardPadded) : styles.card}>{children}</div>
    </section>
  );
}

export interface SettingsRowProps {
  readonly title: string;
  readonly titleId?: string;
  readonly subtitle?: string;
  readonly stacked?: boolean;
  readonly testId?: string;
  readonly children: ReactNode;
}

export function SettingsRow({
  title,
  titleId,
  subtitle,
  stacked = false,
  testId,
  children,
}: SettingsRowProps): JSX.Element {
  return (
    <div className={stacked ? cx(styles.row, styles.rowStacked) : styles.row} data-testid={testId}>
      <div className={styles.rowText}>
        <span id={titleId} className={styles.rowTitle}>
          {title}
        </span>
        {subtitle !== undefined ? <span className={styles.rowSubtitle}>{subtitle}</span> : null}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

export interface SettingsSwitchRowProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly onChange: (checked: boolean) => void;
}

export function SettingsSwitchRow({
  title,
  subtitle,
  checked,
  disabled,
  testId,
  onChange,
}: SettingsSwitchRowProps): JSX.Element {
  const titleId = useId();
  return (
    <SettingsRow
      title={title}
      titleId={titleId}
      {...(subtitle !== undefined ? { subtitle } : {})}
      {...(testId !== undefined ? { testId } : {})}
    >
      <Switch
        checked={checked}
        onChange={onChange}
        labelledBy={titleId}
        {...(disabled !== undefined ? { disabled } : {})}
      />
    </SettingsRow>
  );
}

export interface SettingsSegmentedRowProps<T extends string> {
  readonly title: string;
  readonly subtitle?: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly testId?: string;
  readonly onChange: (value: T) => void;
}

export function SettingsSegmentedRow<T extends string>({
  title,
  subtitle,
  value,
  options,
  testId,
  onChange,
}: SettingsSegmentedRowProps<T>): JSX.Element {
  return (
    <SettingsRow
      title={title}
      {...(subtitle !== undefined ? { subtitle } : {})}
      {...(testId !== undefined ? { testId } : {})}
    >
      <SegmentedControl<T> label={title} value={value} options={options} onChange={onChange} />
    </SettingsRow>
  );
}

export interface SettingsSliderRowProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly unit?: string;
  readonly testId?: string;
  readonly onChange: (value: number) => void;
}

export function SettingsSliderRow({
  title,
  subtitle,
  value,
  min,
  max,
  step,
  unit,
  testId,
  onChange,
}: SettingsSliderRowProps): JSX.Element {
  return (
    <SettingsRow
      title={title}
      {...(subtitle !== undefined ? { subtitle } : {})}
      stacked
      {...(testId !== undefined ? { testId } : {})}
    >
      <Slider
        label={title}
        value={value}
        min={min}
        max={max}
        {...(step !== undefined ? { step } : {})}
        {...(unit !== undefined ? { unit } : {})}
        onChange={onChange}
      />
    </SettingsRow>
  );
}

export function SettingsFootnote({ children }: { readonly children: ReactNode }): JSX.Element {
  return <p className={styles.footnote}>{children}</p>;
}
