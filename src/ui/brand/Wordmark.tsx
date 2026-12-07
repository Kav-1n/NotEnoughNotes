import type { JSX } from 'react';
import { t } from '@/ui/strings';
import styles from './Wordmark.module.css';

export type WordmarkVariant = 'inline' | 'compact' | 'hero';

export interface WordmarkProps {
  readonly variant?: WordmarkVariant;
  /** Render the brand name as an `<h1>` (use only on Splash, where the wordmark is the screen heading). */
  readonly asHeading?: boolean;
  readonly className?: string;
}

/**
 * Original NotEnoughNotes brand mark + lockup ("NotEnoughNotes" + muted "Made by Kav1n").
 * Appears ONLY in Library root, Cold-Boot Splash, Welcome notebook page 1, and Settings -> About (PRD §8).
 * Never rendered inside the open notebook editor chrome.
 */
export function Wordmark({
  variant = 'inline',
  asHeading = false,
  className,
}: WordmarkProps): JSX.Element {
  const classes = [
    styles.wordmark,
    variant === 'compact' ? styles.compact : '',
    variant === 'hero' ? styles.hero : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-wordmark-variant={variant}>
      <svg className={styles.mark} viewBox="0 0 44 44" aria-hidden="true" focusable="false">
        <rect x="0.5" y="0.5" width="43" height="43" rx="11" className={styles.markContainer} />
        <path
          d="M12.5 10.5 H25 L30.5 16 V32.5 C30.5 33.6 29.6 34.5 28.5 34.5 H12.5 C11.4 34.5 10.5 33.6 10.5 32.5 V12.5 C10.5 11.4 11.4 10.5 12.5 10.5 Z"
          className={styles.markSheet}
        />
        <path d="M24.5 10.5 V16 H30.5" className={styles.markFold} />
        <line x1="14.5" y1="19" x2="23.5" y2="19" className={styles.markRule} />
        <path
          d="M14.5 24.5 C16.5 21.8, 18.8 21.8, 20.5 24.5 C21.8 26.6, 23.6 26.6, 25.5 23.8"
          className={styles.markWave}
        />
        <line x1="14.5" y1="29.5" x2="21.5" y2="29.5" className={styles.markRule} />
        <path
          d="M33.2 15.2 L36 18 L27.6 26.4 L24.2 27.2 L25 23.8 L33.2 15.2 Z"
          className={styles.markStylus}
        />
      </svg>
      <div className={styles.copy}>
        {asHeading ? (
          <h1 className={styles.name}>{t('brand.name')}</h1>
        ) : (
          <span className={styles.name}>{t('brand.name')}</span>
        )}
        <span className={styles.subtitle}>{t('brand.subtitle')}</span>
      </div>
    </div>
  );
}
