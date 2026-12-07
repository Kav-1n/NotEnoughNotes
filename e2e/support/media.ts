import type { Page } from './test.ts';

export async function setColorScheme(page: Page, scheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
}

export async function setReducedMotion(
  page: Page,
  motion: 'reduce' | 'no-preference' = 'reduce',
): Promise<void> {
  await page.emulateMedia({ reducedMotion: motion });
}

/**
 * Waits until no `CSSTransition` is running in the document (bounded). CSS animations are ignored on purpose:
 * infinite spinners and pulses never finish. Call it after `setColorScheme` before axe, geometry or `shot()`,
 * because axe samples colours mid-interpolation otherwise.
 */
export async function settleTransitions(page: Page, timeoutMs = 3_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const doc = (
        globalThis as unknown as {
          document: {
            getAnimations(): { constructor: { name: string }; playState: string }[];
          };
        }
      ).document;
      return !doc
        .getAnimations()
        .some((a) => a.constructor.name === 'CSSTransition' && a.playState === 'running');
    },
    undefined,
    { timeout: timeoutMs },
  );
}
