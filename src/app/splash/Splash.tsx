import { useEffect, useState, type JSX } from 'react';
import { Wordmark } from '@/ui/brand';
import { t } from '@/ui/strings';
import styles from './Splash.module.css';

export interface SplashProps {
  /** Delay before showing the quiet shimmer rail / reduced-motion text (default 400 ms, 12-help-splash.md §2). */
  readonly indicatorDelayMs?: number;
  /** Force indicator immediately (used in gallery/E2E slow-boot testing). */
  readonly forceIndicator?: boolean;
  readonly exiting?: boolean;
}

/**
 * Cold-boot Splash screen (`12-help-splash.md` §2, PRD APP-1, U1 §11).
 * - Built from `Wordmark` (exported through `@/app/splash` so `src/main.tsx` never imports `src/ui/`).
 * - Shows zero loading indicator before 400 ms; after 400 ms reveals the 3 pt lavender shimmer rail
 *   (or static "Opening library…" text under `prefers-reduced-motion: reduce`).
 * - `<main>` wraps child `role="status"` with `aria-label="Opening NotEnoughNotes"` (D2f R5).
 */
export function Splash({
  indicatorDelayMs = 400,
  forceIndicator = false,
  exiting = false,
}: SplashProps): JSX.Element {
  const [timerElapsed, setTimerElapsed] = useState(false);

  useEffect(() => {
    if (forceIndicator) {
      return;
    }
    const timer = window.setTimeout(() => {
      setTimerElapsed(true);
    }, indicatorDelayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [indicatorDelayMs, forceIndicator]);

  const showIndicator = forceIndicator || timerElapsed;

  return (
    <main
      id="nen-main"
      tabIndex={-1}
      aria-label={t('brand.name')}
      data-testid="nen-splash"
      className={[styles.splash, exiting ? styles.exiting : ''].filter(Boolean).join(' ')}
    >
      <div className={styles.inner}>
        <Wordmark variant="hero" asHeading />
        <div
          role="status"
          aria-live="polite"
          aria-label={t('splash.openingA11y')}
          className={styles.statusSlot}
        >
          {showIndicator ? (
            <>
              <div className={styles.rail} data-testid="nen-splash-rail" aria-hidden="true">
                <div className={styles.railFill} />
              </div>
              <span className={styles.reducedLabel} data-testid="nen-splash-reduced-label">
                {t('splash.openingLibrary')}
              </span>
            </>
          ) : null}
        </div>
      </div>
    </main>
  );
}
