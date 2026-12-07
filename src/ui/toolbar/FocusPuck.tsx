import { useEffect, useRef, type JSX, type KeyboardEvent, type PointerEvent } from 'react';
import { isTouchBlockedByPalmGuard } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import type { WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
import styles from './Toolbar.module.css';

export interface FocusPuckProps {
  /** Required long-press threshold in ms from engine config (passed by B1b). */
  readonly longPressMs: number;
  readonly onRestore: () => void;
  readonly onOpenMenu?: (() => void) | undefined;
  readonly icon?: IconName | undefined;
  readonly inkColor?: string | undefined;
  /** Non-writing bottom corner: bottom-left for right-handed (default), bottom-right for left-handed (R12). */
  readonly hand?: WritingHand | undefined;
  readonly className?: string | undefined;
}

/**
 * 44x44 Focus Mode Exit Puck (`TOOL-2`, `02-editor.md` §3.3).
 * - Single tap restores editor chrome.
 * - Long-press (`longPressMs`) or `Shift+F10` opens its radial/context menu without leaving Focus Mode.
 * - Dragging is owned by B3.
 */
export function FocusPuck({
  longPressMs,
  onRestore,
  onOpenMenu,
  icon = 'focus-mode',
  inkColor,
  hand = 'right',
  className,
}: FocusPuckProps): JSX.Element {
  const timerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const clearTimer = (): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (isTouchBlockedByPalmGuard(event)) {
      return;
    }
    longPressedRef.current = false;
    clearTimer();
    if (onOpenMenu && longPressMs > 0) {
      timerRef.current = window.setTimeout(() => {
        longPressedRef.current = true;
        onOpenMenu();
      }, longPressMs);
    }
  };

  const handlePointerEnd = (): void => {
    clearTimer();
  };

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>): void => {
    if (isTouchBlockedByPalmGuard(event)) {
      event.preventDefault();
      return;
    }
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onRestore();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.shiftKey && event.key === 'F10' && onOpenMenu) {
      event.preventDefault();
      onOpenMenu();
    }
  };

  return (
    <button
      type="button"
      data-testid="nen-focus-puck"
      data-hand={hand}
      data-palm-guarded="true"
      aria-label={t('editor.exitFocus')}
      title={t('editor.exitFocus')}
      className={[
        styles.focusPuck,
        styles.palmGuarded,
        hand === 'left' ? styles.cornerLeftHand : styles.cornerRightHand,
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onPointerLeave={handlePointerEnd}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <Icon name={icon} size="md" />
      {inkColor ? (
        <span
          className={styles.focusPuckDot}
          style={{ backgroundColor: inkColor }}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
