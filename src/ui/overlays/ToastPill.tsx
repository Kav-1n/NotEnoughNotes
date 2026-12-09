import { useEffect, useRef, useState, type JSX } from 'react';
import { announce } from '@/ui/a11y';
import { Icon, type IconName } from '@/ui/icons';
import { Button } from '@/ui/primitives';
import styles from './Overlays.module.css';

export type ToastTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface ToastAction {
  readonly label: string;
  readonly onAction: () => void;
}

export interface ToastPillProps {
  readonly open: boolean;
  readonly message: string;
  readonly tone?: ToastTone;
  readonly icon?: IconName;
  /** Optional inline action; forces duration >= 8000 ms (WCAG 2.2.1/2.2.2, D2f R11). */
  readonly action?: ToastAction;
  readonly durationMs?: number;
  readonly onDismiss: () => void;
  /** Render inline inside gallery/preview boards rather than fixed at viewport bottom. */
  readonly inline?: boolean;
  readonly className?: string;
}

export const ACTION_TOAST_MIN_MS = 8000;
export const DEFAULT_TOAST_MS = 3500;

const TONE_ICON: Readonly<Record<ToastTone, IconName>> = {
  neutral: 'info',
  info: 'info',
  success: 'circle-check',
  warning: 'triangle-exclamation-point',
  danger: 'circle-exclamation-point',
};

const TONE_CLASS: Readonly<Record<ToastTone, string>> = {
  neutral: '',
  info: styles.toastToneInfo ?? '',
  success: styles.toastToneSuccess ?? '',
  warning: styles.toastToneWarning ?? '',
  danger: styles.toastToneDanger ?? '',
};

/**
 * Calm floating ToastPill (components.md §2.4, D2f R1, R11).
 * - Always announces via the app's single polite live region (never `role="alert"`).
 * - Action toasts stay >= 8 s, pause on hover or focus, and never hold the only path to their action.
 */
export function ToastPill({
  open,
  message,
  tone = 'neutral',
  icon,
  action,
  durationMs,
  onDismiss,
  inline = false,
  className,
}: ToastPillProps): JSX.Element | null {
  const effectiveDuration = action
    ? Math.max(ACTION_TOAST_MIN_MS, durationMs ?? ACTION_TOAST_MIN_MS)
    : (durationMs ?? DEFAULT_TOAST_MS);

  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(effectiveDuration);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    remainingRef.current = effectiveDuration;
    announce(message);
  }, [open, message, effectiveDuration]);

  useEffect(() => {
    if (!open || paused || effectiveDuration <= 0) {
      return;
    }
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      onDismiss();
    }, remainingRef.current);

    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        startedAtRef.current = null;
      }
    };
  }, [open, paused, effectiveDuration, onDismiss]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-testid="nen-toast-pill"
      data-toast-tone={tone}
      className={[styles.toast, inline ? styles.toastInline : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      onMouseEnter={() => {
        setPaused(true);
      }}
      onMouseLeave={() => {
        setPaused(false);
      }}
      onFocus={() => {
        setPaused(true);
      }}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget)) {
          setPaused(false);
        }
      }}
    >
      {/* B8 (fix): keep icon full-size and message wrapping cleanly at narrow widths */}
      <span
        className={[styles.toastIcon, TONE_CLASS[tone]].filter(Boolean).join(' ')}
        aria-hidden="true"
      >
        <Icon name={icon ?? TONE_ICON[tone]} size="sm" />
      </span>
      <span className={styles.toastMessage}>{message}</span>
      {action ? (
        <Button
          variant="ghostAccent"
          pill
          className={styles.toastAction}
          onClick={() => {
            action.onAction();
            onDismiss();
          }}
        >
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
