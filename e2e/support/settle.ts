import type { Page } from './test.ts';

/**
 * Waits until no finite CSS animation or transition is running (`document.getAnimations()`).
 * Infinite animations (spinners, pulses) never finish, so they are ignored. Use before axe or geometry
 * checks so they sample steady-state colours and positions, not mid-interpolation values.
 * Does not emulate reduced motion and does not skip anything: it only waits for the page to settle.
 */
export async function waitForAnimations(page: Page, timeoutMs = 10_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const doc = (
        globalThis as unknown as {
          document: {
            getAnimations(): {
              playState: string;
              effect: { getComputedTiming(): { iterations: number } } | null;
            }[];
          };
        }
      ).document;
      return !doc
        .getAnimations()
        .some(
          (a) =>
            a.playState === 'running' &&
            Number.isFinite(a.effect?.getComputedTiming().iterations ?? 1),
        );
    },
    undefined,
    { timeout: timeoutMs },
  );
}

/**
 * Waits until the editor hooks (`__nen.editor`) exist again, e.g. after `page.reload()` or `page.goto()`.
 * WebKit under server load reopens a notebook in about 5 s; call this before polling stroke count or zoom.
 */
export async function waitForEditorReady(page: Page, timeoutMs = 15_000): Promise<void> {
  await page.waitForFunction(
    () => Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
    undefined,
    { timeout: timeoutMs }, // correct but slow under load: WebKit reopen takes ~5 s at load 35-50
  );
}
