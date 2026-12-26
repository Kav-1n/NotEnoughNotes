// PEN-STOP: with two pages on screen and the Pencil on the LOWER one, a change to the pages above it leaves the written
// page where it is, and the stroke is stored where the Pencil drew it. Each change is made while the Pencil is down.
import { PDFDocument } from '@cantoo/pdf-lib';
import { openNotebook } from './support/editor.ts';
import { pageStrokes } from './support/fillDash.ts';
import { invokeAction } from './support/selection.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

// The held PDF worker has to come from the network.
test.use({ serviceWorkers: 'block' });

interface Win {
  document: {
    querySelector(selector: string): {
      getBoundingClientRect(): { left: number; top: number; width: number };
      dispatchEvent(event: object): boolean;
    } | null;
  };
  PointerEvent: new (type: string, init: Record<string, unknown>) => object;
  WheelEvent: new (type: string, init: Record<string, unknown>) => object;
  requestAnimationFrame(cb: () => void): void;
  __nen: {
    editor: {
      snapshot(topic: 'page'): { readonly total: number };
      probe(x: number, y: number): { top: { layer: string } | null };
    };
  };
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

const A4_WIDTH = 595.28;

const total = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis as unknown as Win).__nen.editor.snapshot('page').total);

/** Where page `id` is on screen, once it has not moved for 20 frames. */
async function rest(page: Page, id: string): Promise<Box> {
  return page.evaluate(async (selector) => {
    const g = globalThis as unknown as Win;
    let box = { left: 0, top: 0, width: 0 };
    let last = '';
    for (let still = 0; still < 20;) {
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
      const r = g.document.querySelector(selector)?.getBoundingClientRect();
      box = { left: r?.left ?? 0, top: r?.top ?? 0, width: r?.width ?? 0 };
      const now = Object.values(box).map(Math.round).join(' ');
      still = now === last && r !== undefined ? still + 1 : 0;
      last = now;
    }
    return box;
  }, `.page[data-page-id="${id}"]`);
}

/** The same place, within the pixel the camera's rounding may move a page. */
function expectSame(now: Box, before: Box): void {
  expect(Math.abs(now.left - before.left)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(now.top - before.top)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(now.width - before.width)).toBeLessThanOrEqual(1.5);
}

async function pen(page: Page, type: string, at: { x: number; y: number }): Promise<void> {
  await page.evaluate(
    ([kind, x, y]) => {
      const g = globalThis as unknown as Win;
      g.document.querySelector('.viewport')?.dispatchEvent(
        new g.PointerEvent(kind, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 7,
          pointerType: 'pen',
          isPrimary: true,
          clientX: x,
          clientY: y,
          pressure: kind === 'pointerup' ? 0 : 0.5,
          button: kind === 'pointermove' ? -1 : 0,
          buttons: kind === 'pointerup' ? 0 : 1,
        }),
      );
    },
    [type, at.x, at.y] as const,
  );
}

/** Whether ink (wet or committed) shows at a client point. */
function inked(page: Page, at: { x: number; y: number }): Promise<boolean> {
  return page.evaluate(
    ([x, y]) => {
      const g = globalThis as unknown as Win;
      return [-3, -2, -1, 0, 1, 2, 3].some((dy) => {
        const layer = g.__nen.editor.probe(x, y + dy).top?.layer;
        return layer === 'ink' || layer === 'wet';
      });
    },
    [at.x, at.y] as const,
  );
}

/** Scrolls so that the end of page `upper` is 200 px down the canvas, with the next page below it. */
async function showBoth(page: Page, upper: string): Promise<void> {
  await page.evaluate((selector) => {
    const g = globalThis as unknown as Win;
    const view = g.document.querySelector('.viewport');
    const sheet = g.document.querySelector(selector);
    if (!view || !sheet) throw new Error('no page');
    const r = sheet.getBoundingClientRect();
    const end = r.top + (r.width * 841.89) / 595.28;
    view.dispatchEvent(
      new g.WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: end - (view.getBoundingClientRect().top + 200),
      }),
    );
  }, `.page[data-page-id="${upper}"]`);
}

/**
 * Draws a level stroke on page `lower`, makes `change` while the Pencil is down, and checks the view, the ink and the
 * stored points. `stays`: the view is also still there after the lift (not so where it springs back from past an end).
 */
async function writeThrough(
  page: Page,
  lower: string,
  change: () => Promise<void>,
  stays: boolean,
): Promise<void> {
  const before = await rest(page, lower);
  const at = (i: number) => ({ x: before.left + 100 + i * 30, y: before.top + 90 });
  await pen(page, 'pointerdown', at(0));
  await pen(page, 'pointermove', at(1));
  await change();
  expectSame(await rest(page, lower), before);
  for (const i of [2, 3, 4]) await pen(page, 'pointermove', at(i));
  await rest(page, lower);
  expect(await inked(page, at(3))).toBe(true);
  await pen(page, 'pointerup', at(4));
  const after = await rest(page, lower);
  if (stays) {
    expectSame(after, before);
    expect(await inked(page, at(1))).toBe(true);
    expect(await inked(page, at(3))).toBe(true);
  }
  const strokes = await pageStrokes(page, lower);
  expect(strokes).toHaveLength(1);
  const { x, y } = strokes[0]?.stroke.samples ?? { x: [], y: [] };
  const scale = before.width / A4_WIDTH;
  const want = { from: (at(0).x - before.left) / scale, to: (at(4).x - before.left) / scale };
  const level = (at(0).y - before.top) / scale;
  expect(Math.abs(Math.min(...x) - want.from)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(Math.max(...x) - want.to)).toBeLessThanOrEqual(1.5);
  expect(Math.max(...[...y].map((v) => Math.abs(v - level)))).toBeLessThanOrEqual(1.5);
}

/** Three pages, the first two on screen; the Pencil will write on the second. */
async function open(page: Page): Promise<{ notebookId: string; one: string; two: string }> {
  const { notebookId, pageIds } = await openNotebook(page, 3);
  const [one, two] = pageIds;
  if (one === undefined || two === undefined) throw new Error('no pages');
  await rest(page, one);
  await showBoth(page, one);
  return { notebookId, one, two };
}

/** Invokes a page action and waits for the page count it leads to. */
async function act(page: Page, id: string, args: object, pages: number): Promise<void> {
  await invokeAction(page, id, args);
  await expect.poll(() => total(page)).toBe(pages);
}

for (const [name, id, pages] of [
  ['a page added between', 'page.insertAfter', 4],
  ['Duplicate', 'page.duplicate', 4],
] as const) {
  test(`[PEN-STOP] lower page: ${name}`, async ({ page }) => {
    const { one, two } = await open(page);
    const args = id === 'page.duplicate' ? { pageIds: [one] } : { pageId: one };
    await writeThrough(page, two, () => act(page, id, args, pages), true);
  });
}

test('[PEN-STOP] lower page: a page deleted above', async ({ page }) => {
  const { one, two } = await open(page);
  await writeThrough(page, two, () => act(page, 'page.delete', { pageIds: [one] }, 2), false);
});

test('[PEN-STOP] lower page: the page above moved below it', async ({ page }) => {
  const { one, two } = await open(page);
  await writeThrough(
    page,
    two,
    async () => {
      await invokeAction(page, 'page.moveDown', { pageId: one });
    },
    false,
  );
});

test('[PEN-STOP] lower page: the page above changes size', async ({ page }) => {
  const { one, two } = await open(page);
  await writeThrough(
    page,
    two,
    async () => {
      await invokeAction(page, 'page.toggleRightMargin', { pageId: one });
    },
    true,
  );
});

test('[PEN-STOP] lower page: Undo restores a page above', async ({ page }) => {
  const { pageIds } = await openNotebook(page, 3);
  const [one, two, three] = pageIds;
  if (one === undefined || two === undefined || three === undefined) throw new Error('no pages');
  await act(page, 'page.delete', { pageIds: [one] }, 2);
  await rest(page, two);
  await showBoth(page, two);
  await writeThrough(page, three, () => act(page, 'history.undo', {}, 3), true);
});

test('[PEN-STOP] lower page: a page added by another window', async ({ page, context }) => {
  const { notebookId, one, two } = await open(page);
  const other = await context.newPage();
  await other.goto(`./#/n/${encodeURIComponent(notebookId)}`);
  await waitForAppReady(other);
  await expect(other.locator('.viewport canvas.tile.ink').first()).toBeVisible();
  await other.waitForFunction(() =>
    Boolean((globalThis as unknown as { __nen?: { editor?: unknown } }).__nen?.editor),
  );
  await expect.poll(() => total(other)).toBe(3);
  await page.bringToFront();
  await writeThrough(
    page,
    two,
    async () => {
      await invokeAction(other, 'page.insertAfter', { pageId: one });
      await expect.poll(() => total(page)).toBe(4);
    },
    true,
  );
});

test('[PEN-STOP] lower page: Insert PDF', async ({ page, context }) => {
  let release = (): void => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  let asked = 0;
  await context.route(/pdf\.worker[^/]*\.js/, async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });
  const { one, two } = await open(page);
  const chooser = page.waitForEvent('filechooser');
  // Not awaited: the action ends only when the insert does.
  void invokeAction(page, 'pdf.insertPages', { afterPageId: one }).catch(() => undefined);
  const pdf = await PDFDocument.create();
  pdf.addPage([595.28, 841.89]);
  const buffer = Buffer.from(await pdf.save());
  await (await chooser).setFiles({ name: 'a4.pdf', mimeType: 'application/pdf', buffer });
  await expect.poll(() => asked).toBeGreaterThan(0);
  await writeThrough(
    page,
    two,
    async () => {
      release();
      await expect.poll(() => total(page)).toBe(4);
    },
    true,
  );
});
