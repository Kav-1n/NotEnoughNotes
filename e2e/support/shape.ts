import { encodeStroke } from '../../src/ink/codec/index.ts';
import { shapeSamples } from '../../src/ink/shapes/index.ts';
import type { StrokeData } from '../../src/ink/types.ts';
import { expect, waitForAppReady, type Page } from './test.ts';

/** A triangle shape stroke (page pt vertices), encoded by the app's own codec. */
export function triangleBytes(): number[] {
  const raw: StrokeData = {
    tool: 1,
    style: { color: '#000000FF', width: 2.5, stabiliser: 0, dashed: false, nibAngle: 'auto' },
    algorithmVersion: 1,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([120, 300]),
      y: new Float64Array([200, 200]),
      t: new Float64Array([0, 10]),
    },
  };
  const shaped = shapeSamples({ kind: 3, params: [120, 200, 300, 200, 210, 340] }, raw);
  if (!shaped) throw new Error('triangle did not encode');
  return [...encodeStroke(shaped)];
}

interface Hooks {
  readonly services?: {
    seedNotebook(i: {
      pages: number;
      strokesPerPage: number;
      title: string;
    }): Promise<{ notebookId: string; pageIds: readonly string[] }>;
    readonly services: {
      readonly docStore: {
        open(id: string): Promise<{
          getMap(name: string): { set(k: string, v: unknown): void };
          transact(fn: () => void, origin?: unknown): void;
        }>;
        flush(): Promise<void>;
      };
    };
  };
}

/** Opens a notebook whose only page already holds one triangle shape stroke. */
export async function openEditorWithShape(page: Page): Promise<void> {
  const bytes = triangleBytes();
  await page.goto('./');
  await waitForAppReady(page);
  const notebookId = await page.evaluate(async (data) => {
    const { __nen } = globalThis as unknown as { __nen: Hooks };
    if (!__nen.services) throw new Error('Missing services hooks');
    const seeded = await __nen.services.seedNotebook({
      title: 'Shapes',
      pages: 1,
      strokesPerPage: 0,
    });
    const pageId = seeded.pageIds[0];
    if (pageId === undefined) throw new Error('no page');
    const doc = await __nen.services.services.docStore.open(`pg:${pageId}`);
    doc.transact(() => {
      doc.getMap('strokes').set('shape-1', new Uint8Array(data));
    }, 'local');
    await __nen.services.services.docStore.flush();
    return seeded.notebookId;
  }, bytes);
  await page.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await expect(page.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await page.waitForFunction(
    () =>
      ((
        globalThis as unknown as { __nen?: { editor?: { strokeIds(): string[] } } }
      ).__nen?.editor?.strokeIds().length ?? 0) === 1,
  );
}
