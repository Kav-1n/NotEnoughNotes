import { expect, waitForAppReady, type Page } from './test.ts';

interface BrowserEditor {
  readonly services?: {
    seedNotebook(input: {
      pages: number;
      strokesPerPage: number;
      title: string;
    }): Promise<{ notebookId: string; pageIds: readonly string[] }>;
  };
  readonly editor?: {
    strokeIds(): string[];
    snapshot(topic: 'viewport'): { readonly zoom: number; readonly topPt: number };
    contactCount(): number;
  };
}

export async function openEditor(page: Page, pages = 1): Promise<string> {
  await page.goto('./');
  await waitForAppReady(page);
  const notebookId = await page.evaluate(async (count) => {
    const { __nen } = globalThis as unknown as { __nen: BrowserEditor };
    if (!__nen.services) throw new Error('Missing services hooks');
    const seeded = await __nen.services.seedNotebook({
      title: 'Geometry notes',
      pages: count,
      strokesPerPage: 0,
    });
    return seeded.notebookId;
  }, pages);
  await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: BrowserEditor }).__nen?.editor),
  );
  return notebookId;
}

export function strokeCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (globalThis as unknown as { __nen?: BrowserEditor }).__nen?.editor?.strokeIds().length ?? -1,
  );
}

export function editorViewport(page: Page) {
  return page.evaluate(() =>
    (globalThis as unknown as { __nen?: BrowserEditor }).__nen?.editor?.snapshot('viewport'),
  );
}
