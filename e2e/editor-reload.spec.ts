import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test, type Page } from './support/test.ts';

/** DocStore's unload-stash key prefix (ADR-0003 §11 invariant 11, B1b-fix ruling 15). */
const UNLOAD_STASH_PREFIX = 'nen.unloadStash.v1.';

function unloadStashKeyCount(page: Page): Promise<number> {
  return page.evaluate((prefix) => {
    const storage = (
      globalThis as unknown as {
        readonly localStorage: { readonly length: number; key(index: number): string | null };
      }
    ).localStorage;
    let count = 0;
    for (let i = 0; i < storage.length; i++) {
      if (storage.key(i)?.startsWith(prefix) === true) {
        count += 1;
      }
    }
    return count;
  }, UNLOAD_STASH_PREFIX);
}

function saveStatus(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const g = globalThis as unknown as {
      readonly __nen?: { readonly status?: { getState(): { readonly save: string } } };
    };
    return g.__nen?.status?.getState().save ?? null;
  });
}

// WebKit drops an IndexedDB transaction still open at unload, so an edit made right before a
// reload reaches the next page load only through the synchronous `localStorage` stash.
test('[HIST-1][INK-1] a redo made right before a reload survives it through the unload stash', async ({
  page,
}, testInfo) => {
  // B1b-fix ruling 15: webkit-portrait (where B9's CIs lost the stroke) and chromium-landscape.
  test.skip(
    !['webkit-portrait', 'chromium-landscape'].includes(testInfo.project.name),
    'The unload-stash reload repro runs on webkit-portrait and chromium-landscape',
  );
  await openEditor(page);
  const viewport = page.locator('.viewport');
  await drawPenStroke(
    page,
    viewport,
    [
      { x: 130, y: 180, pressure: 0.4 },
      { x: 190, y: 200, pressure: 0.6 },
      { x: 260, y: 220, pressure: 0.5 },
    ],
    { mode: 'synthetic' },
  );
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => strokeCount(page)).toBe(0);
  await expect.poll(() => saveStatus(page)).toBe('saved');
  expect(await unloadStashKeyCount(page)).toBe(0);

  const redo = await page.getByRole('button', { name: 'Redo', exact: true }).elementHandle();
  expect(redo).not.toBeNull();
  // Redo and reload in one task. Animation frames are off, so the frame-batched commit cannot
  // run first: only the pagehide flush and the stash can carry the redo across the unload.
  await Promise.all([
    page.waitForEvent('load'),
    page
      .evaluate(
        ([button]) => {
          const g = globalThis as unknown as {
            requestAnimationFrame: (cb: () => void) => number;
            readonly location: { reload(): void };
          };
          g.requestAnimationFrame = () => 0;
          (button as unknown as { click(): void }).click();
          g.location.reload();
        },
        [redo] as const,
      )
      // The reload destroys the execution context, which may reject the evaluation.
      .catch(() => undefined),
  ]);

  await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(1);
  // The key goes only after the recovered op commits to IndexedDB.
  await expect.poll(() => unloadStashKeyCount(page)).toBe(0);

  // The recovered stroke is stored, not only shown from memory.
  await page.reload();
  await expect.poll(() => strokeCount(page)).toBe(1);
  expect(await unloadStashKeyCount(page)).toBe(0);
});
