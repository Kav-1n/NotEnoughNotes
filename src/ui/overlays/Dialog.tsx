import { useId, useRef, type JSX, type ReactNode, type RefObject } from 'react';
import { Button } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useOverlayBehavior } from './OverlayHost';
import styles from './Overlays.module.css';

export interface DialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
  readonly title: string;
  readonly body: ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  readonly destructive?: boolean;
  /** Optional ARIA role (`'alertdialog'` default; `'dialog'` for non-alert forms like rename). // B8 (fix) */
  readonly role?: 'dialog' | 'alertdialog';
  /** Disables the confirm action (e.g. when a required rename field is empty). // B8 (fix) */
  readonly confirmDisabled?: boolean;
  readonly returnFocusTo?: HTMLElement | RefObject<HTMLElement | null> | null | undefined;
  readonly className?: string;
}

export function Dialog({
  open,
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  cancelLabel = t('common.cancel'),
  destructive = false,
  role = 'alertdialog', // B8 (fix)
  confirmDisabled = false, // B8 (fix)
  returnFocusTo,
  className,
}: DialogProps): JSX.Element | null {
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const containerRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  // Destructive dialogs place initial focus on the safe Cancel button (components.md §2.5, ia.md S7/S16)
  useOverlayBehavior({
    id,
    open,
    onClose,
    containerRef,
    initialFocusRef: destructive ? cancelBtnRef : undefined,
    returnFocusTo,
    trapFocus: true,
  });

  if (!open) {
    return null;
  }

  return (
    <div
      className={[styles.scrim, styles.scrimModal].join(' ')}
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className={[styles.dialog, className ?? ''].filter(Boolean).join(' ')}
      >
        <h2 id={titleId} className={styles.dialogTitle}>
          {title}
        </h2>
        <div id={descId} className={styles.dialogBody}>
          {body}
        </div>
        <div className={styles.dialogActions}>
          <Button ref={cancelBtnRef} variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'dangerSolid' : 'primary'}
            disabled={confirmDisabled}
            onClick={() => {
              if (confirmDisabled) return;
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
