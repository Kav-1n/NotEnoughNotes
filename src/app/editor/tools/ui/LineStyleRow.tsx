/**
 * Line style row (C6 item 9; 03-tool-options §2.1 order): Solid, Dashed and Dotted for the Ballpoint and Fineliner.
 *
 * A U1 `SegmentedControl` (`radiogroup`, Left/Right arrows, 44 pt segments) named `toolOptions.lineStyle`. It renders
 * nothing for pens that cannot dash (fountain, pencil), so the pen popover and the Shapes popover hide it for them.
 */
import type { JSX } from 'react';
import { isDashable, lineStyleOf, type LineStyle, type StrokeStyle, type ToolCode } from '@/ink';
import { TOOL_ID_TO_CODE, type PenToolId } from '@/engine/tools/prefs';
import { SegmentedControl } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ToolsUi.module.css';

export interface LineStyleRowProps {
  /** The pen the row edits (the Shapes popover passes the active pen). */
  readonly penType: PenToolId;
  /** That pen's stored style. */
  readonly style: StrokeStyle;
  readonly onChange: (lineStyle: LineStyle) => void;
}

export function LineStyleRow({ penType, style, onChange }: LineStyleRowProps): JSX.Element | null {
  const code = TOOL_ID_TO_CODE[penType];
  if (code === undefined || !isDashable(code)) return null;
  const value = lineStyleOf({ tool: code, style });
  const options = [
    { value: 'solid' as const, label: t('toolOptions.lineSolid') },
    { value: 'dashed' as const, label: t('toolOptions.lineDashed') },
    { value: 'dotted' as const, label: t('toolOptions.lineDotted') },
  ];
  return (
    <div className={styles.section}>
      <SegmentedControl<LineStyle>
        label={t('toolOptions.lineStyle')}
        value={value}
        onChange={onChange}
        options={options}
      />
    </div>
  );
}

/**
 * The preset `lineStyle` member for a pen's stored style (C6 item 10): present only for a dashed or dotted Ballpoint
 * or Fineliner, so a solid preset keeps today's shape. Presets never carry fill.
 */
export function presetLineStyle(
  tool: ToolCode,
  style: StrokeStyle,
): { readonly lineStyle?: 'dashed' | 'dotted' } {
  const lineStyle = lineStyleOf({ tool, style });
  return lineStyle === 'solid' ? {} : { lineStyle };
}
