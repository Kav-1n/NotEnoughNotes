import { encodeStroke } from '../../src/ink/codec/index.ts';
import { withArrowheads } from '../../src/ink/shapes/arrow.ts';
import { shapeSamples } from '../../src/ink/shapes/index.ts';
import type { StrokeData } from '../../src/ink/types.ts';
import { expect, waitForAppReady, type Page } from './test.ts';

export interface ArrowHeads {
  readonly start: boolean;
  readonly end: boolean;
}

/** The seeded line's ends (page pt): left to right, so the start head points left and the end head right. */
export const ARROW_FROM = { x: 160, y: 240 } as const;
export const ARROW_TO = { x: 420, y: 240 } as const;
export const ARROW_WIDTH = 2.5;

/**
 * A pen line from `ARROW_FROM` to `ARROW_TO` with the given heads (none: a plain line), encoded by the app's own
 * codec the way the Shape tool and draw-and-hold store an arrow.
 */
export function arrowBytes(heads: ArrowHeads): number[] {
  const raw: StrokeData = {
    tool: 1,
    style: {
      color: '#000000FF',
      width: ARROW_WIDTH,
      stabiliser: 0,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: 1,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([ARROW_FROM.x, ARROW_TO.x]),
      y: new Float64Array([ARROW_FROM.y, ARROW_TO.y]),
      t: new Float64Array([0, 10]),
    },
  };
  const shaft = { kind: 1, params: [ARROW_FROM.x, ARROW_FROM.y, ARROW_TO.x, ARROW_TO.y] } as const;
  const fit = withArrowheads(shaft, heads, ARROW_WIDTH);
  const shaped = shapeSamples(fit, raw);
  if (!shaped) throw new Error('arrow did not encode');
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
      readonly actions: { get(id: string): unknown };
    };
  };
}

/**
 * Waits for the lazy arrow kit (ruling 3) by a deterministic signal, never a fixed wait: the `c3.arrows` extension
 * registers its two toggles only once the kit's chunk has loaded, so until then the editor has no arrows at all.
 */
export async function waitForArrowKit(page: Page): Promise<void> {
  await page.waitForFunction(
    (ids) => {
      const actions = (globalThis as unknown as { __nen?: Hooks }).__nen?.services?.services
        .actions;
      return actions !== undefined && ids.every((id) => actions.get(id) !== undefined);
    },
    ['selection.arrowStart', 'selection.arrowEnd'],
  );
}

/** Opens a notebook whose only page already holds one pen line with the given arrowheads, once the arrow kit is in. */
export async function openEditorWithArrow(page: Page, heads: ArrowHeads): Promise<void> {
  const bytes = arrowBytes(heads);
  await page.goto('./');
  await waitForAppReady(page);
  const notebookId = await page.evaluate(async (data) => {
    const { __nen } = globalThis as unknown as { __nen: Hooks };
    if (!__nen.services) throw new Error('Missing services hooks');
    const seeded = await __nen.services.seedNotebook({
      title: 'Arrows',
      pages: 1,
      strokesPerPage: 0,
    });
    const pageId = seeded.pageIds[0];
    if (pageId === undefined) throw new Error('no page');
    const doc = await __nen.services.services.docStore.open(`pg:${pageId}`);
    doc.transact(() => {
      doc.getMap('strokes').set('arrow-1', new Uint8Array(data));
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
  await waitForArrowKit(page);
}
