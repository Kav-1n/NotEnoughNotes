/**
 * Radial Quick Palette (`RadialQuickMenu`; TOOL-3; components.md §1.6; 03-tool-options §3.1, §4; B3 item 14).
 *
 * 216 pt halo placed via `placeRadial`, 6 evenly spaced 48×48 pt slots on a 72 pt orbit
 * (0°, 60°, 120°, 180°, 240°, 300°), 44×44 pt center dismiss hub showing aimed slot name or ×.
 * `role="menu"`, roving `menuitem`s, Arrow/Tab move, Enter runs (`source: 'radial'`), Escape
 * and outside tap dismiss via U1's overlay host.
 */
import { useId, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import type { ActionRegistry } from '@/engine/actions';
import type { RadialSlotSpec } from '@/engine/tools/prefs';
import { Icon, isIconName, type IconName } from '@/ui/icons';
import { useOverlayBehavior } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { placeRadial, RADIAL_ORBIT_PT, RADIAL_RADIUS_PT } from '../placeRadial';
import { penTypeIcon } from '../presets';
import styles from './ToolsUi.module.css';

export interface RadialQuickMenuProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly point: { readonly x: number; readonly y: number };
  readonly viewport: { readonly width: number; readonly height: number };
  readonly slots: readonly RadialSlotSpec[];
  readonly actions: ActionRegistry;
  readonly penType?: string;
}

const SLOT_ANGLES_DEG = [0, 60, 120, 180, 240, 300] as const;

export function RadialQuickMenu({
  open,
  onClose,
  point,
  viewport,
  slots,
  actions,
  penType = 'ballpoint',
}: RadialQuickMenuProps): JSX.Element | null {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [aimedLabel, setAimedLabel] = useState<string | null>(null);

  useOverlayBehavior({
    id,
    open,
    onClose,
    containerRef,
    trapFocus: true,
  });

  if (!open) return null;

  const placement = placeRadial(point, viewport);
  const ctx = { screen: 'editor', source: 'radial', point } as const;

  const resolvedSlots = SLOT_ANGLES_DEG.map((deg, idx) => {
    const spec = slots[idx];
    const action = spec ? actions.get(spec.actionId) : undefined;
    if (!spec || !action) return null;
    const rad = ((deg - 90) * Math.PI) / 180;
    const x = RADIAL_RADIUS_PT + Math.cos(rad) * RADIAL_ORBIT_PT;
    const y = RADIAL_RADIUS_PT + Math.sin(rad) * RADIAL_ORBIT_PT;
    const icon: IconName =
      spec.actionId === 'tool.select:pen'
        ? penTypeIcon(penType)
        : action.icon && isIconName(action.icon)
          ? action.icon
          : 'pen';
    return {
      idx,
      spec,
      action,
      icon,
      x,
      y,
      disabled: !action.enabled(ctx),
    };
  });

  const activeIndices = resolvedSlots
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .map((s) => s.idx);

  const moveFocus = (delta: number): void => {
    if (activeIndices.length === 0) return;
    const pos = activeIndices.indexOf(focusedIndex);
    const nextPos = pos < 0 ? 0 : (pos + delta + activeIndices.length) % activeIndices.length;
    const nextIdx = activeIndices[nextPos] ?? 0;
    setFocusedIndex(nextIdx);
    const btn = itemRefs.current[nextIdx];
    btn?.focus();
    const slot = resolvedSlots[nextIdx];
    if (slot) setAimedLabel(slot.action.title);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      // APG menu pattern (B3-fix nit 23): Tab leaves the menu.
      onClose();
    }
  };

  const firstActive = activeIndices[0] ?? 0;

  return (
    <div
      role="region"
      aria-label={t('editor.radialPalette')}
      className={styles.radialBackdrop}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        className={styles.radialHalo}
        style={{ left: `${String(placement.left)}px`, top: `${String(placement.top)}px` }}
        onKeyDown={handleKeyDown}
      >
        <div
          role="menu"
          aria-label={t('editor.radialPalette')}
          style={{ position: 'absolute', inset: 0 }}
        >
          {resolvedSlots.map((slot) => {
            if (slot === null) return null;
            const isTabbable =
              slot.idx === focusedIndex ||
              (!activeIndices.includes(focusedIndex) && slot.idx === firstActive);
            return (
              <button
                key={slot.idx}
                ref={(el) => {
                  itemRefs.current[slot.idx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={isTabbable ? 0 : -1}
                aria-label={slot.action.title}
                aria-disabled={slot.disabled ? 'true' : undefined}
                className={styles.radialSlot}
                style={{ left: `${String(slot.x)}px`, top: `${String(slot.y)}px` }}
                onMouseEnter={() => {
                  setAimedLabel(slot.action.title);
                }}
                onFocus={() => {
                  setFocusedIndex(slot.idx);
                  setAimedLabel(slot.action.title);
                }}
                onClick={() => {
                  if (slot.disabled) return;
                  void actions.invoke(slot.spec.actionId, ctx, slot.spec.args);
                  onClose();
                }}
              >
                <Icon name={slot.icon} size={20} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={styles.radialHub}
          aria-label={
            aimedLabel ? `${aimedLabel}, ${t('editor.radialClose')}` : t('editor.radialClose')
          }
          onClick={onClose}
        >
          {aimedLabel ?? <Icon name="x" size={16} />}
        </button>
      </div>
    </div>
  );
}
