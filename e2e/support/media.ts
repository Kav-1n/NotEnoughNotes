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
 * Waits until the document lists no `CSSTransition` at all (bounded). CSS animations are ignored on purpose:
 * infinite spinners and pulses never finish. Call it after `setColorScheme` before axe, geometry or `shot()`,
 * because axe samples colours mid-interpolation otherwise.
 *
 * Two frames pass first: WebKit applies an emulated media change in its next rendering update, so an earlier check
 * finds no transition yet. A `finished` transition still counts as unsettled: WebKit can list one as finished while
 * computed styles keep a mid-transition colour until its next animation update (U2 polish re-check, probe B1; the
 * B4 dark-mode axe flake in train 6 CI).
 */
export async function settleTransitions(page: Page, timeoutMs = 5_000): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame: (cb: () => void) => void };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  await page.waitForFunction(
    () => {
      const doc = (
        globalThis as unknown as {
          document: { getAnimations(): { constructor: { name: string } }[] };
        }
      ).document;
      return !doc.getAnimations().some((a) => a.constructor.name === 'CSSTransition');
    },
    undefined,
    { timeout: timeoutMs },
  );
}
