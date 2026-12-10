/**
 * Width / Size Picker (components.md §1.5; 03-tool-options §2.1–§2.3; B3 item 10).
 *
 * 3 quick preset buttons (44×44 pt), `<Slider>` with `aria-valuetext`, and a 44 pt
 * `role="img"` live SVG preview strip.
 */
import type { JSX } from 'react';
import { Slider } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ToolsUi.module.css';

export interface WidthPickerProps {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly quickWidths: readonly number[];
  readonly color?: string;
  readonly mode: 'pen' | 'highlighter' | 'eraser';
  readonly onChange: (width: number) => void;
  readonly compact?: boolean;
  // region C6
  /** The pen's line style, drawn by the preview strip (C6 item 9); absent is solid. */
  readonly lineStyle?: 'solid' | 'dashed' | 'dotted';
  // endregion C6
}

export function WidthPicker({
  label,
  value,
  min,
  max,
  step = 0.5,
  quickWidths,
  color = 'var(--ink-obsidian)',
  mode,
  onChange,
  compact = false,
  // region C6
  lineStyle = 'solid',
  // endregion C6
}: WidthPickerProps): JSX.Element {
  const formatted = value.toFixed(1);
  const strokeColor = color.startsWith('#') ? color.slice(0, 7) : color;
  // region C6
  // The preview strip's pattern: DASH_CONFIG's lengths (src/ink/dash.ts) at the strip's width, as round-capped SVG
  // dashes (each cap adds half the width at both ends, so the dash shrinks by one width and the gap grows by one).
  const previewWidth = Math.min(28, Math.max(1, value));
  const dashArray =
    mode !== 'pen' || lineStyle === 'solid'
      ? undefined
      : lineStyle === 'dashed'
        ? `${String(Math.max(4 * previewWidth, 4) - previewWidth)} ${String(Math.max(2 * previewWidth, 2.5) + previewWidth)}`
        : `0 ${String(Math.max(2 * previewWidth, previewWidth + 2))}`;
  // endregion C6

  return (
    <div className={styles.section}>
      <div className={styles.quickRow} role="group" aria-label={label}>
        {quickWidths.map((w) => {
          const active = Math.abs(value - w) < 0.01;
          const dotPx = Math.min(24, Math.max(4, (w / max) * 24));
          return (
            <button
              key={w}
              type="button"
              className={styles.quickWidthBtn}
              aria-pressed={active}
              aria-label={t('toolOptions.widthValue', { value: w.toFixed(1) })}
              onClick={() => {
                onChange(w);
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: `${String(dotPx)}px`,
                  height: `${String(dotPx)}px`,
                  borderRadius: '9999px',
                  background: mode === 'eraser' ? 'transparent' : 'currentColor',
                  border: mode === 'eraser' ? '2px solid currentColor' : 'none',
                  display: 'block',
                }}
              />
            </button>
          );
        })}
      </div>

      {!compact && (
        <>
          <Slider
            label={label}
            min={min}
            max={max}
            step={step}
            value={value}
            displayValue={`${formatted} pt`}
            valueText={t('toolOptions.widthValue', { value: formatted })}
            onChange={onChange}
          />

          <div
            className={styles.strokePreview}
            role="img"
            aria-label={`${t('toolOptions.strokePreview')}: ${t('toolOptions.widthValue', { value: formatted })}`}
          >
            {mode === 'eraser' ? (
              <svg width="260" height="44" viewBox="0 0 260 44" aria-hidden="true">
                <circle
                  cx="130"
                  cy="22"
                  r={Math.min(18, Math.max(3, value / 2))}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              </svg>
            ) : (
              <svg width="260" height="44" viewBox="0 0 260 44" aria-hidden="true">
                <path
                  d="M 16 26 Q 76 10, 130 22 T 244 20"
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={Math.min(28, Math.max(1, value))}
                  strokeLinecap={mode === 'highlighter' ? 'butt' : 'round'}
                  strokeOpacity={mode === 'highlighter' ? 0.48 : 1}
                  // region C6
                  strokeDasharray={dashArray}
                  data-line-style={mode === 'pen' ? lineStyle : undefined}
                  // endregion C6
                />
              </svg>
            )}
          </div>
        </>
      )}
    </div>
  );
}
