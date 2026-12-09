import {
  useEffect,
  useId,
  useRef,
  useState,
  type JSX,
  type ReactNode,
  type RefObject,
} from 'react';
import { IconButton } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { useOverlayBehavior } from './OverlayHost';
import { getFocusableElements } from './overlayStack';
import styles from './Overlays.module.css';

export type SheetDetent = 'medium' | 'large';

export interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly detent?: SheetDetent;
  readonly compact?: boolean;
  /** Uses tighter block padding and gap on the body while keeping inline alignment with the title. */
  readonly dense?: boolean;
  readonly leadingAction?: ReactNode;
  readonly trailingAction?: ReactNode;
  readonly footer?: ReactNode;
  readonly returnFocusTo?: HTMLElement | RefObject<HTMLElement | null> | null | undefined;
  readonly children: ReactNode;
  readonly className?: string;
}

function detectCompact(): boolean {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-width');
    if (attr) return attr === 'compact';
  }
  if (typeof window !== 'undefined') {
    return window.innerWidth < 507;
  }
  return false;
}

export function Sheet({
  open,
  onClose,
  title,
  detent = 'large',
  compact,
  dense = false,
  leadingAction,
  trailingAction,
  footer,
  returnFocusTo,
  children,
  className,
}: SheetProps): JSX.Element | null {
  const id = useId();
  const titleId = `${id}-title`;
  const containerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [needsBodyTabStop, setNeedsBodyTabStop] = useState(false);

  useOverlayBehavior({
    id,
    open,
    onClose,
    containerRef,
    returnFocusTo,
    trapFocus: true,
  });

  // D3 re-check m5: a scrollable body with no focusable child gets tabindex=0 + role=region + aria-label=title
  useEffect(() => {
    if (!open || !bodyRef.current) return;
    const focusables = getFocusableElements(bodyRef.current);
    setNeedsBodyTabStop(focusables.length === 0);
  }, [open, children]);

  if (!open) {
    return null;
  }

  const isCompact = compact ?? detectCompact();

  return (
    <div
      className={[styles.scrim, isCompact ? styles.scrimCompact : ''].filter(Boolean).join(' ')}
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          ev.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-sheet-detent={detent}
        className={[
          styles.sheet,
          isCompact ? styles.sheetCompact : '',
          isCompact && detent === 'medium' ? styles.sheetDetentMedium : '',
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {isCompact ? <span className={styles.grabber} aria-hidden="true" /> : null}
        <div className={styles.sheetHead}>
          {leadingAction ?? null}
          <h2 id={titleId} className={styles.sheetTitle}>
            {title}
          </h2>
          {trailingAction ?? <IconButton icon="x" label={t('common.close')} onClick={onClose} />}
        </div>
        <div
          ref={bodyRef}
          className={[styles.sheetBody, dense ? styles.sheetBodyDense : '']
            .filter(Boolean)
            .join(' ')}
          tabIndex={needsBodyTabStop ? 0 : undefined}
          role={needsBodyTabStop ? 'region' : undefined}
          aria-label={needsBodyTabStop ? title : undefined}
        >
          {children}
        </div>
        {footer ? <div className={styles.sheetFoot}>{footer}</div> : null}
      </div>
    </div>
  );
}
