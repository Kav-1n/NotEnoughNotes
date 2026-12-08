import {
  armFirstPaintClock,
  darkPixelBox,
  firstPaintMs,
  importPdfFromLibrary,
  openLibrary,
  waitForImportedEditor,
} from './support/pdf.ts';
import { shot } from './support/shot.ts';
import { expect, test } from './support/test.ts';

test.describe('[PDF-1] import', () => {
  test('[PDF-1] smoke: import links.pdf from the Library', async ({ page }, testInfo) => {
    await openLibrary(page);
    await armFirstPaintClock(page);
    await importPdfFromLibrary(page, 'links.pdf');
    await waitForImportedEditor(page);
    await expect.poll(() => darkPixelBox(page), { timeout: 30_000 }).not.toBeNull();
    const ms = await firstPaintMs(page);
    process.stdout.write(`[B7] first paint ${String(ms)} ms\n`);
    await shot(page, testInfo, 'smoke-import');
  });
});
