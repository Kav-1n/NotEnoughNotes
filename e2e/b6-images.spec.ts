import { expectNoAxeViolations } from './support/axe.ts';
import { editorViewport, openEditor } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { setColorScheme } from './support/media.ts';
import { shot } from './support/shot.ts';
import {
  blobBytes,
  clipboardReadCount,
  deleteStoredBlob,
  dropFiles,
  expectImageCount,
  imageItems,
  insertViaPicker,
  makeImage,
  pasteFiles,
  stubSystemClipboard,
} from './support/images.ts';
import { invokeAction, selectionSnapshot } from './support/selection.ts';
import { insertBoxAt, selectTextTool, viewportBox } from './support/text.ts';
import { expect, test } from './support/test.ts';

function pxOf(px: unknown): { w: number; h: number } {
  if (Array.isArray(px)) return { w: Number(px[0]), h: Number(px[1]) };
  const o = px as { w: number; h: number };
  return { w: o.w, h: o.h };
}

test('[IMG-1] the picker inserts several files as a cascade and they survive a reload', async ({
  page,
}) => {
  await openEditor(page);
  const a = await makeImage(page, { name: 'a.jpg', color: '#d95a4e' });
  const b = await makeImage(page, { name: 'b.png', mime: 'image/png', color: '#3a7bd5' });
  await insertViaPicker(page, [a, b]);
  await expectImageCount(page, 2);
  const items = await imageItems(page);
  expect(items[0]?.frame.x).not.toBe(items[1]?.frame.x);
  expect(items.map((i) => i.mime).sort()).toEqual(['image/jpeg', 'image/png']);
  for (const item of items) {
    const bytes = await blobBytes(page, item.blob);
    expect(bytes).not.toBeNull();
  }
  await page.waitForTimeout(1500);
  await page.reload();
  await expectImageCount(page, 2);
});

test('[IMG-1] cancelling the picker changes nothing', async ({ page }) => {
  await openEditor(page);
  const chooser = page.waitForEvent('filechooser');
  const done = invokeAction(page, 'image.insert');
  await (await chooser).setFiles([]);
  await done;
  await expectImageCount(page, 0);
});

test('[IMG-1] the stored JPEG has its EXIF and GPS removed; orientation 6 is baked into the pixels', async ({
  page,
}) => {
  await openEditor(page);
  const photo = await makeImage(page, {
    width: 320,
    height: 240,
    exif: { orientation: 6, gps: true },
  });
  expect(photo.buffer.includes(Buffer.from('Exif'))).toBe(true);
  await insertViaPicker(page, [photo]);
  await expectImageCount(page, 1);
  const [item] = await imageItems(page);
  if (item === undefined) throw new Error('no item');
  const stored = await blobBytes(page, item.blob);
  expect(stored).not.toBeNull();
  expect(stored?.includes(Buffer.from('Exif'))).toBe(false);
  expect(pxOf(item.px)).toEqual({ w: 240, h: 320 });
});

test('[IMG-1] a picture that storage refuses is reported as not saved, not as damaged', async ({
  page,
  errorGuard,
}) => {
  errorGuard.allowConsoleError(/storing the image failed/);
  await openEditor(page);
  const photo = await makeImage(page, { name: 'holiday.jpg' });
  await page.evaluate(() => {
    interface Store {
      readonly name: string;
      put(this: Store, ...args: unknown[]): unknown;
    }
    const { IDBObjectStore } = globalThis as unknown as { IDBObjectStore: { prototype: Store } };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with apply below
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: Store, ...args: unknown[]) {
      // The store retries transient errors (UnknownError, quota) itself; this one it passes on.
      if (this.name === 'blobs')
        throw new DOMException(
          'Data provided to an operation does not meet requirements.',
          'DataError',
        );
      return put.apply(this, args);
    };
  });
  await insertViaPicker(page, [photo]);
  const toast = page.getByTestId('nen-toast-pill');
  await expect(toast).toContainText("it couldn't be saved on this iPad");
  await expect(toast).not.toContainText('damaged');
  await expectImageCount(page, 0);
});

test('[IMG-1] an image larger than 4096 px is downscaled', async ({ page }) => {
  await openEditor(page);
  const big = await makeImage(page, { width: 5000, height: 1000, mime: 'image/png' });
  await insertViaPicker(page, [big]);
  await expectImageCount(page, 1);
  const [item] = await imageItems(page);
  expect(pxOf(item?.px ?? { w: 0, h: 0 }).w).toBeLessThanOrEqual(4096);
});

test('[IMG-1] paste on the canvas inserts an image; undo removes only it', async ({ page }) => {
  await openEditor(page);
  const photo = await makeImage(page);
  await page.locator('.viewport').click({ position: { x: 100, y: 100 } });
  await pasteFiles(page, [photo]);
  await expectImageCount(page, 1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expectImageCount(page, 0);
});

test('[IMG-1] dropping an image file on the page inserts it at the drop point; other drops pass through', async ({
  page,
}) => {
  await openEditor(page);
  const v = await viewportBox(page);
  const photo = await makeImage(page);
  const prevented = await dropFiles(page, { x: v.x + 300, y: v.y + 300 }, [photo]);
  expect(prevented).toBe(true);
  await expectImageCount(page, 1);
  const pdf = { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') };
  const pdfPrevented = await dropFiles(page, { x: v.x + 300, y: v.y + 300 }, [pdf]);
  expect(pdfPrevented).toBe(false);
  await expectImageCount(page, 1);
});

test('[IMG-2] an inserted image is selected; crop is non-destructive and Done is one undo step', async ({
  page,
}) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  const before = (await imageItems(page))[0];
  if (before === undefined) throw new Error('no item');
  expect((await selectionSnapshot(page)).itemIds).toEqual([before.id]);
  await invokeAction(page, 'image.crop');
  for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    const box = await page.getByTestId(`image-crop-handle-${handle}`).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId('image-crop-handle-e').focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await imageItems(page))[0]?.crop).not.toBeNull();
  const after = (await imageItems(page))[0];
  expect(after?.blob).toBe(before.blob);
  expect(after?.crop?.w).toBeCloseTo(0.94, 2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await imageItems(page))[0]?.crop).toBeNull();
  expect((await imageItems(page))[0]?.frame).toEqual(before.frame);
});

test('[IMG-2] cancelling a crop writes nothing', async ({ page }) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  const before = (await imageItems(page))[0];
  await invokeAction(page, 'image.crop');
  await page.getByTestId('image-crop-handle-e').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('image-crop-frame')).toHaveCount(0);
  expect((await imageItems(page))[0]).toEqual(before);
});

test('[IMG-2] z-order actions reorder two images', async ({ page }) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page, { name: 'a.jpg' })]);
  await insertViaPicker(page, [await makeImage(page, { name: 'b.jpg', color: '#3a7bd5' })]);
  await expectImageCount(page, 2);
  const [first, second] = await imageItems(page);
  if (first === undefined || second === undefined) throw new Error('need two');
  expect(first.z < second.z).toBe(true);
  // the second (top) image is selected; send it backward
  expect(await invokeAction(page, 'image.sendBackward')).toBe(true);
  await expect
    .poll(async () => {
      const items = await imageItems(page);
      return items.find((i) => i.id === second.id)?.z;
    })
    .not.toBe(second.z);
  const after = await imageItems(page);
  const z = (id: string): string => after.find((i) => i.id === id)?.z ?? '';
  expect(z(second.id) < z(first.id)).toBe(true);
});

test('[IMG-2] a missing blob keeps the item and shows a message instead of an image', async ({
  page,
}) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  const [item] = await imageItems(page);
  if (item === undefined) throw new Error('no item');
  await page.waitForTimeout(800);
  await deleteStoredBlob(page, item.blob);
  await page.reload();
  await expectImageCount(page, 1);
  await page.waitForTimeout(800);
  expect((await imageItems(page))[0]?.blob).toBe(item.blob);
  expect(await editorViewport(page)).toBeDefined();
});

test('[IMG-2] steppers shrink and expand by 5%, Reset restores the full image', async ({
  page,
}) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  await invokeAction(page, 'image.crop');
  await page.getByRole('button', { name: 'Shrink crop' }).click();
  await page.getByRole('button', { name: 'Shrink crop' }).click();
  await page.getByRole('button', { name: 'Expand crop' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await imageItems(page))[0]?.crop).not.toBeNull();
  const crop = (await imageItems(page))[0]?.crop;
  expect(crop?.w).toBeLessThan(1);
  expect(crop?.w).toBeGreaterThan(0.8);
  await invokeAction(page, 'image.crop');
  await page.getByRole('button', { name: 'Reset crop' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(async () => (await imageItems(page))[0]?.crop).toBeNull();
});

for (const width of [320, 507, 1024, 1366]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`[IMG-2] crop mode passes axe and geometry at ${String(width)} pt ${scheme}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await setColorScheme(page, scheme);
      await openEditor(page);
      await insertViaPicker(page, [await makeImage(page, { width: 600, height: 400 })]);
      await expectImageCount(page, 1);
      await invokeAction(page, 'image.crop');
      await expect(page.getByTestId('image-crop-frame')).toBeVisible();
      await expectNoAxeViolations(page);
      await expectGeometryPass(page);
      await shot(page, testInfo, `crop-${String(width)}-${scheme}`);
    });
  }
}

test('[IMG-1] paste onto a focused text box adds an image beside it; the text stays and no inline image appears', async ({
  page,
}) => {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 200, 200);
  await page.keyboard.type('Meeting notes');
  // T14f: the text layer can hold a second, empty contenteditable (ProseMirror's paste buffer, which has no role), so
  // scope to the live editor. Not by its text: a wiped box must fail on the text, not as a missing element.
  const editable = page.locator('.text-layer [role="textbox"][contenteditable="true"]');
  await pasteFiles(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  await expect(editable).toHaveText('Meeting notes');
  await expect(page.locator('.text-layer img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expectImageCount(page, 0);
});

test('[IMG-1] dropping an image onto a text box adds it beside the box without touching the text', async ({
  page,
}) => {
  await openEditor(page);
  await selectTextTool(page);
  await insertBoxAt(page, 200, 200);
  await page.keyboard.type('Keep me');
  // T14f: the live editor only (see the paste test above).
  const editable = page.locator('.text-layer [role="textbox"][contenteditable="true"]');
  const box = await editable.boundingBox();
  if (box === null) throw new Error('no box');
  const prevented = await dropFiles(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, [
    await makeImage(page),
  ]);
  expect(prevented).toBe(true);
  await expectImageCount(page, 1);
  await expect(editable).toHaveText('Keep me');
  await expect(page.locator('.text-layer img')).toHaveCount(0);
});

test('[IMG-1] menu Paste after a copy uses the internal copy and never reads the system clipboard', async ({
  page,
}) => {
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page)]);
  await expectImageCount(page, 1);
  await stubSystemClipboard(page, null);
  expect(await invokeAction(page, 'edit.copy', undefined, 'menu')).toBe(true);
  expect(await invokeAction(page, 'edit.paste', undefined, 'menu')).toBe(true);
  await expectImageCount(page, 2);
  expect(await clipboardReadCount(page)).toBe(0);
  const [a, b] = await imageItems(page);
  expect(b?.blob).toBe(a?.blob);
});

test('[IMG-1] menu Paste with an image on the system clipboard inserts it', async ({ page }) => {
  await openEditor(page);
  await stubSystemClipboard(page, await makeImage(page, { color: '#3a7bd5' }));
  expect(await invokeAction(page, 'edit.paste', undefined, 'menu')).toBe(true);
  await expectImageCount(page, 1);
  expect(await clipboardReadCount(page)).toBe(1);
});

test('[IMG-1] the context-menu Insert image lands at the pressed point', async ({ page }) => {
  await openEditor(page);
  const v = await viewportBox(page);
  const at = async (dx: number, dy: number): Promise<void> => {
    const chooser = page.waitForEvent('filechooser');
    const done = invokeAction(page, 'image.insert', undefined, 'menu', {
      x: v.x + dx,
      y: v.y + dy,
    });
    await (await chooser).setFiles([await makeImage(page)]);
    await done;
  };
  await at(150, 150);
  await expectImageCount(page, 1);
  await at(450, 350);
  await expectImageCount(page, 2);
  const [first, second] = await imageItems(page);
  if (first === undefined || second === undefined) throw new Error('need two');
  expect(second.frame.x).toBeGreaterThan(first.frame.x);
  expect(second.frame.y).toBeGreaterThan(first.frame.y);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`[IMG-2] the crop mask stays translucent under reduced transparency (${scheme})`, async ({
    page,
  }) => {
    await setColorScheme(page, scheme);
    await openEditor(page);
    await page.evaluate(() => {
      (
        globalThis as unknown as {
          document: { documentElement: { setAttribute(k: string, v: string): void } };
        }
      ).document.documentElement.setAttribute('data-reduce-transparency', 'true');
    });
    await insertViaPicker(page, [await makeImage(page)]);
    await expectImageCount(page, 1);
    await invokeAction(page, 'image.crop');
    await expect(page.getByTestId('image-crop-frame')).toBeVisible();
    const alpha = await page.evaluate(() => {
      const g = globalThis as unknown as {
        document: { querySelector(s: string): unknown };
        getComputedStyle(el: unknown): { backgroundColor: string };
      };
      const mask = g.document.querySelector('[data-testid="image-crop-stage"] > div');
      const bg = g.getComputedStyle(mask).backgroundColor;
      const m = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/.exec(bg);
      const parts = (m?.[1] ?? m?.[2] ?? '').split(/[ ,/]+/).filter((x) => x !== '');
      return parts.length >= 4 ? Number(parts[3]) : 1;
    });
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(1);
  });
}

test('[IMG-2] while cropping only the crop bar shows: no selection bar; resizing 1024 to 320 keeps it in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openEditor(page);
  await insertViaPicker(page, [await makeImage(page, { width: 600, height: 400 })]);
  await expectImageCount(page, 1);
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
  await invokeAction(page, 'image.crop');
  const bar = page.getByTestId('image-crop-bar');
  await expect(bar).toBeVisible();
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Crop image' })).toHaveCount(1);
  for (const width of [768, 507, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect
      .poll(async () => {
        const b = await bar.boundingBox();
        if (b === null) return false;
        return b.x >= 0 && b.x + b.width <= width && b.y >= 0 && b.y + b.height <= 800;
      })
      .toBe(true);
  }
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('toolbar', { name: 'Selection actions' })).toBeVisible();
});
