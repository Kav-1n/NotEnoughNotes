import { openEditor } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { expect, test, type Page } from './support/test.ts';

/** The widths B1b checks at 200% text (B1b.md n2): iPad mini portrait, 11-inch and 13-inch landscape. */
const LARGE_TEXT_VIEWPORTS: readonly (readonly [number, number])[] = [
  [744, 1133],
  [1024, 768],
  [1180, 820],
];

async function resizeAndSettle(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as {
          requestAnimationFrame(callback: () => void): number;
        };
        g.requestAnimationFrame(() => {
          g.requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

test('[APP-1][PAGE-1] the editor fits at 200% text at 744, 1024 and 1180 px @layout', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'webkit-1024',
    'Sets its own 744, 1024 and 1180 px viewports, so it runs once (B1b-fix ruling 11)',
  );
  await openEditor(page);
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      document: { documentElement: { style: { fontSize: string } } };
    };
    g.document.documentElement.style.fontSize = '200%';
  });
  for (const [width, height] of LARGE_TEXT_VIEWPORTS) {
    await resizeAndSettle(page, width, height);
    await expect(page.locator('html')).toHaveAttribute('data-large-text', 'true');
    await expect(page.getByRole('main', { name: 'Notebook canvas' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Page 1 of 1' })).toBeVisible();
    for (const name of ['Back to Library', 'Undo']) {
      await expect(page.getByRole('button', { name, exact: true }).first()).toBeVisible();
    }
    await expectGeometryPass(page);
  }
});
