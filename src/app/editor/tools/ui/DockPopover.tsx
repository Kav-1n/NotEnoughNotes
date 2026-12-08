/**
 * Toolbar dock & Focus puck corner popover (`toolbar.dockOptions`; B3 items 12, 15, 17).
 *
 * Single-pointer alternative to dragging the toolbar dock and dragging the FocusPuck (WCAG 2.5.7).
 */
import { useRef, type JSX, type KeyboardEvent } from 'react';
import type { ToolbarDock } from '@/engine/tools/prefs';
import { Popover, type AnchorRect, type WritingHand } from '@/ui/overlays';
import { SegmentedControl } from '@/ui/primitives';
import { t } from '@/ui/strings';
import type { PuckCorner } from '@/ui/toolbar';
import styles from './ToolsUi.module.css';

export type PuckCornerSetting = 'auto' | PuckCorner;

export interface DockPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly anchorRect: AnchorRect | null;
  readonly hand: WritingHand;
  readonly compact: boolean;
  readonly dock: ToolbarDock;
  readonly onDockChange: (dock: ToolbarDock) => void;
  readonly puckCorner: PuckCornerSetting;
  readonly onPuckCornerChange: (corner: PuckCornerSetting) => void;
}

const PUCK_CORNER_OPTIONS = [
  ['auto', 'editor.puckCornerAuto'],
  ['topLeft', 'editor.puckCornerTopLeft'],
  ['topRight', 'editor.puckCornerTopRight'],
  ['bottomLeft', 'editor.puckCornerBottomLeft'],
  ['bottomRight', 'editor.puckCornerBottomRight'],
] as const;

export function PuckCornerRadioGroup({
  value,
  onChange,
}: {
  readonly value: PuckCornerSetting;
  readonly onChange: (corner: PuckCornerSetting) => void;
}): JSX.Element {
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIdx = Math.max(
    0,
    PUCK_CORNER_OPTIONS.findIndex(([v]) => v === value),
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const count = PUCK_CORNER_OPTIONS.length;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (activeIdx + 1) % count;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (activeIdx - 1 + count) % count;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = count - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    const nextOption = PUCK_CORNER_OPTIONS[nextIdx];
    if (nextOption) {
      onChange(nextOption[0]);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      className={styles.puckCornerGrid}
      role="radiogroup"
      aria-label={t('editor.puckCorner')}
      onKeyDown={handleKeyDown}
    >
      {PUCK_CORNER_OPTIONS.map(([val, key], idx) => (
        <button
          key={val}
          ref={(el) => {
            btnRefs.current[idx] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === val}
          tabIndex={idx === activeIdx ? 0 : -1}
          className={styles.puckCornerBtn}
          onClick={() => {
            onChange(val);
          }}
        >
          {t(key)}
        </button>
      ))}
    </div>
  );
}

export function DockPopover({
  open,
  onClose,
  anchorRect,
  hand,
  compact,
  dock,
  onDockChange,
  puckCorner,
  onPuckCornerChange,
}: DockPopoverProps): JSX.Element {
  return (
    <Popover
      open={open}
      onClose={onClose}
      title={t('editor.dockToolbar')}
      anchorRect={anchorRect}
      hand={hand}
      compact={compact}
      showHeader
    >
      <div className={styles.panel}>
        <div className={styles.section}>
          <p className={styles.sectionTitle}>{t('editor.dockToolbar')}</p>
          <SegmentedControl<ToolbarDock>
            label={t('editor.dockToolbar')}
            value={dock}
            onChange={onDockChange}
            options={[
              { value: 'top', label: t('editor.dockTop') },
              { value: 'bottom', label: t('editor.dockBottom') },
              { value: 'left', label: t('editor.dockLeft') },
              { value: 'right', label: t('editor.dockRight') },
            ]}
          />
        </div>

        <div className={styles.section}>
          <p className={styles.sectionTitle}>{t('editor.puckCorner')}</p>
          <PuckCornerRadioGroup value={puckCorner} onChange={onPuckCornerChange} />
        </div>
      </div>
    </Popover>
  );
}
