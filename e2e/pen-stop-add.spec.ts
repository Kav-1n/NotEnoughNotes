// PEN-STOP: a page asked for before a wait is still added, but the view does not jump to it once the Pencil has taken
// the page, during the wait or after it. Every order of events is forced: the Pencil comes down in the same script task
// as the request, or while the PDF worker is held back. Nothing is timed.
import { PDFDocument } from '@cantoo/pdf-lib';
import { openNotebook } from './support/editor.ts';
import { expect, test, type Page } from './support/test.ts';

// The held PDF worker has to come from the network.
test.use({ serviceWorkers: 'block' });

interface Win {
  document: {
    querySelector(selector: string): {
      readonly style: { transform: string };
      getBoundingClientRect(): { left: number; top: number; width: number };
      dispatchEvent(event: object): boolean;
    } | null;
  };
  PointerEvent: new (type: string, init: Record<string, unknown>) => object;
  requestAnimationFrame(cb: () => void): void;
  __nen: {
    services: { services: { actions: { invoke(id: string, context: object): unknown } } };
    editor: {
      snapshot(topic: 'page'): { readonly total: number };
      probe(x: number, y: number): { top: { layer: string } | null };
    };
  };
}

/** `after`: the Pencil comes down just after the request; `tap`: it also lifts at once; `before`: it is down first. */
type Order = 'after' | 'tap' | 'before' | 'none';

const total = (page: Page): Promise<number> =>
  page.evaluate(() => (globalThis as unknown as Win).__nen.editor.snapshot('page').total);

/**
 * Where notebook page `id` is on screen, once it has not moved for 20 frames. (A page inserted above shifts the camera's
 * coordinates and leaves the written page where it was, so the `.world` transform would not tell.)
 */
async function rest(page: Page, id: string): Promise<readonly number[]> {
  return page.evaluate(async (selector) => {
    const g = globalThis as unknown as Win;
    let last = '';
    let at: number[] = [];
    for (let still = 0; still < 20;) {
      await new Promise<void>((done) => {
        g.requestAnimationFrame(done);
      });
      const box = g.document.querySelector(selector)?.getBoundingClientRect();
      at = box ? [box.left, box.top, box.width] : [];
      const now = at.map((v) => Math.round(v)).join(' ');
      still = now === last && now !== '' ? still + 1 : 0;
      last = now;
    }
    return at;
  }, `.page[data-page-id="${id}"]`);
}

/** The same place, within the pixel the camera's rounding may move a page; a jump is hundreds of px. */
function same(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] ?? Number.NaN)) <= 1.5);
}

/** Whether ink shows on screen where the Pencil stroked. */
function inked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const g = globalThis as unknown as Win;
    const box = g.document.querySelector('.viewport')?.getBoundingClientRect();
    if (!box) return false;
    // A pen line is a few pixels thick: look up to 3 px either side of its path.
    return [-3, -2, -1, 0, 1, 2, 3].some((dy) => {
      const layer = g.__nen.editor.probe(box.left + box.width / 2 + 45, box.top + 220 + dy).top
        ?.layer;
      return layer === 'ink' || layer === 'wet';
    });
  });
}

/** Opens a three page notebook; the returned id is the page on screen. */
async function open(page: Page): Promise<string> {
  const [first] = (await openNotebook(page, 3)).pageIds;
  if (first === undefined) throw new Error('no page');
  return first;
}

/** Sends `steps` in one script task: an action, or a Pencil event at `x` px right of the canvas middle. */
async function send(
  page: Page,
  steps: readonly ({ readonly action: string } | { readonly pen: string; readonly x?: number })[],
): Promise<void> {
  await page.evaluate((list) => {
    const g = globalThis as unknown as Win;
    const canvas = g.document.querySelector('.viewport');
    if (!canvas) throw new Error('no canvas');
    const box = canvas.getBoundingClientRect();
    for (const step of list) {
      if ('action' in step) {
        g.__nen.services.services.actions.invoke(step.action, { screen: 'editor', source: 'menu' });
        continue;
      }
      canvas.dispatchEvent(
        new g.PointerEvent(step.pen, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 7,
          pointerType: 'pen',
          isPrimary: true,
          clientX: box.left + box.width / 2 + (step.x ?? 0),
          clientY: box.top + 220,
          pressure: step.pen === 'pointerup' ? 0 : 0.5,
          button: step.pen === 'pointermove' ? -1 : 0,
          buttons: step.pen === 'pointerup' ? 0 : 1,
        }),
      );
    }
  }, steps);
}

const DOWN = [{ pen: 'pointerdown' }] as const;
const UP = [
  { pen: 'pointermove', x: 90 },
  { pen: 'pointerup', x: 90 },
] as const;

for (const action of ['page.insertAfter', 'page.insertBefore', 'page.duplicate']) {
  for (const order of ['after', 'tap', 'before'] as const satisfies readonly Order[]) {
    test(`[PEN-STOP] ${action}, Pencil ${order}: the page is added and the view stays`, async ({
      page,
    }) => {
      const id = await open(page);
      const before = await rest(page, id);
      const asked = { action };
      if (order === 'after') await send(page, [asked, ...DOWN]);
      if (order === 'tap') await send(page, [asked, ...DOWN, ...UP]);
      if (order === 'before') await send(page, [...DOWN, asked]);
      await expect.poll(() => total(page)).toBe(4);
      expect(same(await rest(page, id), before)).toBe(true);
      if (order !== 'tap') await send(page, UP);
      // A screen reader is told, since nothing moved.
      await expect(page.getByTestId('nen-live-region')).toHaveText(/^Page \d of 4\u200B?$/);
      // Nor after the lift: the Pencil is writing here.
      expect(same(await rest(page, id), before)).toBe(true);
      expect(await inked(page)).toBe(true);
    });
  }
}

test('[PEN-STOP] without the Pencil an added page is still jumped to', async ({ page }) => {
  const id = await open(page);
  const before = await rest(page, id);
  await send(page, [{ action: 'page.insertAfter' }]);
  await expect.poll(() => total(page)).toBe(4);
  expect(same(await rest(page, id), before)).toBe(false);
});

for (const order of ['tap', 'after', 'none'] as const satisfies readonly Order[]) {
  test(`[PEN-STOP] Insert PDF with the worker held back, Pencil ${order}`, async ({
    page,
    context,
  }) => {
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
    const id = await open(page);
    const before = await rest(page, id);
    const chooser = page.waitForEvent('filechooser');
    await send(page, [{ action: 'pdf.insertPages' }]);
    // The notebook's own page size, so that fit width does not rescale when the page arrives.
    const pdf = await PDFDocument.create();
    pdf.addPage([595.28, 841.89]);
    const buffer = Buffer.from(await pdf.save());
    await (await chooser).setFiles({ name: 'a4.pdf', mimeType: 'application/pdf', buffer });
    await expect.poll(() => asked).toBeGreaterThan(0);
    expect(await total(page)).toBe(3);
    if (order === 'tap') await send(page, [...DOWN, ...UP]);
    if (order === 'after') await send(page, DOWN);
    release();
    await expect.poll(() => total(page)).toBe(4);
    if (order === 'none') {
      expect(same(await rest(page, id), before)).toBe(false);
      return;
    }
    expect(same(await rest(page, id), before)).toBe(true);
    if (order === 'after') await send(page, UP);
    expect(same(await rest(page, id), before)).toBe(true);
    expect(await inked(page)).toBe(true);
  });
}
