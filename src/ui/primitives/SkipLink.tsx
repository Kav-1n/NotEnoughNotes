import type { JSX, MouseEvent } from 'react';
import styles from './Indicators.module.css';

export interface SkipLinkProps {
  readonly targetId: string;
  readonly label: string;
  readonly className?: string;
}

const SKIP_FOCUSED_ATTR = 'data-skip-link-focused';

/**
 * Keyboard-accessible skip link (WCAG 2.2, D2f R5, n1, m8).
 * - Positions clear of the 20 pt edge band and 72x44 top-left window controls when focused.
 * - Sets `data-skip-link-focused="true"` on `<html>` while focused so top chrome offsets cleanly and
 *   the focused skip link covers zero controls (D3 re-check n1).
 * - Programmatically focuses `#targetId` (supporting `tabIndex={-1}` targets like the canvas, m8).
 */
export function SkipLink({ targetId, label, className }: SkipLinkProps): JSX.Element {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    const target = document.getElementById(targetId);
    if (target) {
      event.preventDefault();
      target.focus();
    }
  };

  return (
    <a
      href={`#${targetId}`}
      className={['nen-skip-link', styles.skipLink, className ?? ''].filter(Boolean).join(' ')}
      onClick={handleClick}
      onFocus={() => {
        document.documentElement.setAttribute(SKIP_FOCUSED_ATTR, 'true');
      }}
      onBlur={() => {
        document.documentElement.removeAttribute(SKIP_FOCUSED_ATTR);
      }}
    >
      {label}
    </a>
  );
}
