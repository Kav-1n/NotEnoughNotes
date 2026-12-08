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
  return (await openNotebook(page, pages)).notebookId;
}

/** A seeded notebook open in the editor, with its page ids in order. */
export interface OpenedNotebook {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
}

/** Seeds a notebook of `pages` blank pages and opens it in the editor. */
export async function openNotebook(page: Page, pages = 1): Promise<OpenedNotebook> {
  await page.goto('./');
  await waitForAppReady(page);
  const seeded = await page.evaluate(async (count) => {
    const { __nen } = globalThis as unknown as { __nen: BrowserEditor };
    if (!__nen.services) throw new Error('Missing services hooks');
    return __nen.services.seedNotebook({
      title: 'Geometry notes',
      pages: count,
      strokesPerPage: 0,
    });
  }, pages);
  await page.goto(`./#/n/${encodeURIComponent(seeded.notebookId)}`);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: BrowserEditor }).__nen?.editor),
  );
  return { notebookId: seeded.notebookId, pageIds: [...seeded.pageIds] };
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
