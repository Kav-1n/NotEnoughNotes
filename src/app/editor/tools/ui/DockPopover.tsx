/**
 * Toolbar dock & Focus puck corner popover (`toolbar.dockOptions`; B3 items 12, 15, 17).
 *
 * Single-pointer alternative to dragging the toolbar dock and dragging the FocusPuck (WCAG 2.5.7).
 */
import type { JSX } from 'react';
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
          <div
            className={styles.puckCornerGrid}
            role="radiogroup"
            aria-label={t('editor.puckCorner')}
          >
            {(
              [
                ['auto', t('editor.puckCornerAuto')],
                ['topLeft', t('editor.puckCornerTopLeft')],
                ['topRight', t('editor.puckCornerTopRight')],
                ['bottomLeft', t('editor.puckCornerBottomLeft')],
                ['bottomRight', t('editor.puckCornerBottomRight')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={puckCorner === val}
                className={styles.puckCornerBtn}
                onClick={() => {
                  onPuckCornerChange(val);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Popover>
  );
}
