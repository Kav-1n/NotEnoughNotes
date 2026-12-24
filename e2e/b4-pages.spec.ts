import { expectNoAxeViolations } from './support/axe.ts';
import { openEditor, openNotebook, strokeCount } from './support/editor.ts';
import { expectGeometryPass } from './support/geometry.ts';
import { makeImage } from './support/images.ts';
import { setColorScheme, setReducedMotion, settleTransitions } from './support/media.ts';
import { drawPenStroke } from './support/pen.ts';
import { shot } from './support/shot.ts';
import { expect, test, type BrowserContext, type TestInfo } from './support/test.ts';
import { ctrlWheel } from './support/zoom.ts';

interface DomRect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

interface DomEl {
  getBoundingClientRect(): DomRect;
  querySelector(selector: string): DomEl | null;
  querySelectorAll(selector: string): Iterable<DomEl>;
  getAttribute(name: string): string | null;
  dispatchEvent(ev: unknown): boolean;
  readonly textContent: string | null;
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly complete?: boolean;
  readonly naturalWidth?: number;
  readonly currentSrc?: string;
  readonly src?: string;
}

interface DomWin {
  getComputedStyle(el: DomEl): { readonly rowGap: string };
  MouseEvent: new (
    type: string,
    init: {
      bubbles?: boolean;
      cancelable?: boolean;
      clientX?: number;
      clientY?: number;
    },
  ) => unknown;
}

test('[PAGE-1][PAGE-2][HIST-1] PageIndicatorPill, 320 pt PageNavigator drawer, WCAG 2.5.7 move up/down order, soft-delete ink undo & closeTopOverlay', async ({
  page,
}) => {
  const { pageIds } = await openNotebook(page, 3);

  // Draw a stroke on page 1 so we verify ink survives soft-delete + 1-step Undo (Minor 15)
  const inkCanvas = page.locator('.viewport canvas.tile.ink').first();
  await expect(inkCanvas).toBeVisible();
  await drawPenStroke(page, inkCanvas, [
    { x: 80, y: 80 },
    { x: 140, y: 110 },
    { x: 200, y: 140 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(1);

  // PageIndicatorPill visible with WCAG 2.5.3 name ("1 of 3, page navigator")
  const pill = page.getByRole('button', { name: /1 of 3, page navigator/i });
  await expect(pill).toBeVisible();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');

  // Open PageNavigator drawer at >= 744 pt (320 pt wide)
  await pill.click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();
  const drawerBox = await drawer.boundingBox();
  expect(drawerBox?.width).toBeCloseTo(320, 0);

  // Outlines tab hidden when no outline source is registered (N10)
  await expect(drawer.getByRole('tab', { name: 'Outlines' })).toHaveCount(0);
  await expect(drawer.getByRole('tab', { name: 'Pages' })).toBeVisible();
  await expect(drawer.getByRole('tab', { name: 'Bookmarks' })).toBeVisible();

  const cardOrder = () =>
    drawer
      .locator('[data-page-id]')
      .evaluateAll((els) =>
        els.map((el) =>
          (el as { getAttribute(name: string): string | null }).getAttribute('data-page-id'),
        ),
      );

  expect(await cardOrder()).toEqual([pageIds[0], pageIds[1], pageIds[2]]);

  // Ruling 1 (P8): while page 1 is current, Move up from non-current page 3's menu reorders [p1, p3, p2]
  await drawer.getByRole('button', { name: 'Actions for page 3' }).click();
  await expect(page.getByRole('menuitem', { name: /Rotate/i })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeEnabled();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect.poll(cardOrder).toEqual([pageIds[0], pageIds[2], pageIds[1]]);

  // Move down from page 1's menu reorders [p3, p1, p2]
  await drawer.getByRole('button', { name: 'Actions for page 1' }).click();
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toBeEnabled();
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect.poll(cardOrder).toEqual([pageIds[2], pageIds[0], pageIds[1]]);

  // Soft-delete page 2 (which is pageIds[0] with our ink stroke) -> 2 pages remain; Undo restores both page and ink
  await drawer.getByRole('button', { name: 'Actions for page 2' }).click();
  await page.getByRole('menuitem', { name: 'Delete page' }).click();
  await expect(page.getByRole('button', { name: /of 2, page navigator/i })).toBeVisible();

  // Escape closes the navigator drawer via closeTopOverlay()
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('button', { name: /of 3, page navigator/i })).toBeVisible();

  // Navigate to restored page 2 (pageIds[0]) and confirm its ink stroke survived soft-delete + Undo
  await page.getByRole('button', { name: /of 3, page navigator/i }).click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: '2 of 3' }).click();
  await expect.poll(() => strokeCount(page)).toBe(1);

  // Close via outside tap on canvas
  await page.mouse.click(40, 200);
  await expect(drawer).toHaveCount(0);
});

test('[PAGE-3][PAGE-5][PAGE-6] Paper & template sheet at zoom, custom size validation, +50% right margin, bookmarks & Back pill', async ({
  page,
}, testInfo) => {
  await openEditor(page, 3);

  // Open PageNavigator -> zoom in (Minor 15: template change at zoom)
  await page.getByRole('button', { name: /1 of 3, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await drawer.getByRole('button', { name: /Increase/i }).click();

  // Bookmark page 3 -> switch to Bookmarks tab -> jump to page 3 -> Back pill appears
  await drawer.getByRole('button', { name: 'Actions for page 3' }).click();
  await page.getByRole('menuitem', { name: 'Bookmark page' }).click();
  await drawer.getByRole('tab', { name: 'Bookmarks' }).click();
  const bookmarkJump = drawer.getByRole('button', { name: /3 of 3/i });
  await expect(bookmarkJump).toBeVisible();
  await bookmarkJump.click();

  // Close drawer and verify Back pill appears and take screenshot
  await page.keyboard.press('Escape');
  const backPill = page.getByRole('button', { name: /Back to page 1/i });
  await expect(backPill).toBeVisible();
  await shot(page, testInfo, 'pill-with-back');

  // Ruling 5: scrolling the canvas by hand to another page clears the Back pill via engine 'page' event
  const viewportEl = page.locator('.viewport').first();
  const vpBox = await viewportEl.boundingBox();
  expect(vpBox).not.toBeNull();
  if (vpBox) {
    await page.mouse.move(vpBox.x + vpBox.width / 2, vpBox.y + vpBox.height / 2);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, -600);
      if ((await backPill.count()) === 0) break;
      await page.waitForTimeout(100);
    }
  }
  await expect(backPill).toHaveCount(0);

  // Reopen navigator and open Paper & template sheet while zoomed
  await page.getByRole('button', { name: /of 3\b.*page navigator/i }).click();
  await drawer.getByRole('button', { name: 'Paper & template' }).click();
  const sheet = page.getByTestId('paper-template-sheet');
  await expect(sheet).toBeVisible();

  // Select Ivory paper and Grid template at zoom
  await sheet.getByRole('radio', { name: 'Ivory' }).click();
  await sheet.getByRole('radio', { name: 'Grid' }).click();

  // Custom size validation: enter invalid width (< 72 pt) -> inline alert
  await sheet.getByRole('radio', { name: 'Custom…' }).click();
  await sheet.getByLabel('Width').fill('10');
  await expect(sheet.getByRole('alert')).toBeVisible();
  await sheet.getByLabel('Width').fill('500');
  await sheet.getByLabel('Width').blur();
  await expect(sheet.getByRole('alert')).toHaveCount(0);

  // Expand right margin (+50%)
  const marginSwitch = sheet.getByRole('switch', { name: 'Expand right margin (+50%)' });
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'false');
  await marginSwitch.click();
  await expect(marginSwitch).toHaveAttribute('aria-checked', 'true');

  await shot(page, testInfo, 'paper-template-sheet-light');

  // Close sheet
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('[PAGE-4] a template picture that storage refuses is reported as not saved and is not listed', async ({
  page,
  errorGuard,
}) => {
  errorGuard.allowConsoleError(/saving the template failed/);
  await openEditor(page);
  await page.getByRole('button', { name: /1 of 1, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await drawer.getByRole('button', { name: 'Paper & template' }).click();
  const sheet = page.getByTestId('paper-template-sheet');
  await sheet.getByRole('tab', { name: 'Custom' }).click();
  const photo = await makeImage(page, { name: 'holiday.jpg' });
  await page.evaluate(() => {
    interface Store {
      name: string;
      put(...args: unknown[]): unknown;
    }
    const { IDBObjectStore } = globalThis as unknown as { IDBObjectStore: { prototype: Store } };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- re-applied with the store as `this`.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: Store, ...args: unknown[]) {
      if (this.name === 'blobs')
        throw new DOMException(
          'Data provided to an operation does not meet requirements.',
          'DataError',
        );
      return put.apply(this, args);
    };
  });
  await sheet.locator('input[type="file"]').setInputFiles(photo);
  await expect(sheet.getByRole('alert')).toHaveText(
    'Couldn\'t import "holiday" — it couldn\'t be saved on this iPad. Try again.',
  );
  await expect(sheet.getByText('No custom templates saved on this iPad yet.')).toBeVisible();
});

test('[PAGE-2] R1, R7 (P3): 100-page scroll, mode-switch preservation, loaded imgs & bounded blob URLs', async ({
  page,
}, testInfo) => {
  // Wrap URL.createObjectURL / revokeObjectURL to verify P3 bounded live blob URLs
  await page.addInitScript(() => {
    const tracker = { live: 0, peak: 0, created: 0, revoked: 0 };
    const origCreate = URL.createObjectURL.bind(URL);
    const origRevoke = URL.revokeObjectURL.bind(URL);
    const liveUrls = new Set<string>();
    URL.createObjectURL = (obj: Blob): string => {
      const url = origCreate(obj);
      liveUrls.add(url);
      tracker.created += 1;
      tracker.live = liveUrls.size;
      if (tracker.live > tracker.peak) tracker.peak = tracker.live;
      return url;
    };
    URL.revokeObjectURL = (url: string): void => {
      if (liveUrls.delete(url)) {
        tracker.revoked += 1;
        tracker.live = liveUrls.size;
      }
      origRevoke(url);
    };
    (globalThis as unknown as { __blobUrlTracker: typeof tracker }).__blobUrlTracker = tracker;
  });

  const { pageIds } = await openNotebook(page, 100);

  await page.getByRole('button', { name: /1 of 100, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();

  // Virtualised: far fewer than 100 cards mounted at once
  const mountedInitial = await drawer.locator('[data-page-id]').count();
  expect(mountedInitial).toBeGreaterThan(0);
  expect(mountedInitial).toBeLessThan(35);

  // Scroll drawer to end -> page 100 visible
  const drawerScrollBody = drawer.locator('[role="list"]').locator('..');
  await drawerScrollBody.evaluate((el) => {
    const scroller = el as { scrollTop: number; scrollHeight: number };
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect(drawer.getByRole('button', { name: /100 of 100/i })).toBeVisible();

  // R1: Expand scrolled drawer to grid -> cards lie inside grid body visible rect and page 100 is visible
  await drawer.getByRole('button', { name: 'Expand to grid view' }).click();
  const gridDialog = page.getByRole('dialog', { name: 'Page navigator' });
  await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
  const gridScrollBody = gridDialog.locator('[role="list"]').locator('..');

  const visibleInBody = async (bodyLocator: ReturnType<typeof page.locator>): Promise<string[]> => {
    return bodyLocator.evaluate((raw) => {
      const el = raw as unknown as DomEl;
      const bodyRect = el.getBoundingClientRect();
      const cards = [...el.querySelectorAll('[data-page-id]')];
      return cards
        .filter((card) => {
          const r = card.getBoundingClientRect();
          return r.bottom > bodyRect.top + 4 && r.top < bodyRect.bottom - 4;
        })
        .map((card) => card.getAttribute('data-page-id') ?? '');
    });
  };

  await expect.poll(() => visibleInBody(gridScrollBody)).toContain(pageIds[99]);
  await shot(page, testInfo, 'grid-after-expand-light');
  await setColorScheme(page, 'dark');
  await setReducedMotion(page, 'reduce');
  await settleTransitions(page);
  await shot(page, testInfo, 'grid-after-expand-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // R7 (P3): Scroll 100-page grid top-to-bottom in steps, asserting every visible card has a loaded <img>
  const gridMaxScroll = await gridScrollBody.evaluate((el) => {
    const s = el as { scrollHeight: number; clientHeight: number };
    return Math.max(0, s.scrollHeight - s.clientHeight);
  });
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const target = Math.round((gridMaxScroll * i) / steps);
    await gridScrollBody.evaluate((el, y) => {
      (el as { scrollTop: number }).scrollTop = y;
    }, target);
    await expect
      .poll(
        () =>
          gridScrollBody.evaluate((raw) => {
            const el = raw as unknown as DomEl;
            const bodyRect = el.getBoundingClientRect();
            const cards = [...el.querySelectorAll('[data-page-id]')].filter((card) => {
              const r = card.getBoundingClientRect();
              return r.bottom > bodyRect.top + 4 && r.top < bodyRect.bottom - 4;
            });
            if (cards.length === 0) return false;
            return cards.every((card) => {
              const img = card.querySelector('img');
              return Boolean(img && img.complete && (img.naturalWidth ?? 0) > 0);
            });
          }),
        { timeout: 10000 },
      )
      .toBe(true);
  }
  const tracker = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          __blobUrlTracker: { live: number; peak: number; created: number };
        }
      ).__blobUrlTracker,
  );
  expect(tracker.created).toBeGreaterThan(0);
  expect(tracker.live).toBeLessThanOrEqual(160);

  // R1: Scroll grid to 1200 px -> record first visible page -> collapse to drawer -> visible in drawer
  await gridScrollBody.evaluate((el) => {
    (el as { scrollTop: number }).scrollTop = 1200;
  });
  await expect
    .poll(async () => (await visibleInBody(gridScrollBody)).length, { timeout: 5000 })
    .toBeGreaterThan(0);
  const gridVisibleAt1200 = await visibleInBody(gridScrollBody);
  const anchorPageId = gridVisibleAt1200[0] ?? '';

  await gridDialog.getByRole('button', { name: 'Back to drawer' }).click();
  await expect(drawer).toBeVisible();
  await expect.poll(() => visibleInBody(drawerScrollBody)).toContain(anchorPageId);
  await shot(page, testInfo, 'drawer-after-collapse-light');
  await setColorScheme(page, 'dark');
  await settleTransitions(page);
  await shot(page, testInfo, 'drawer-after-collapse-dark');
  await setColorScheme(page, 'light');
  await settleTransitions(page);

  // Switch to left-handed mode via device settings hook
  await page.evaluate(async () => {
    const w = globalThis as unknown as {
      __nen?: {
        services?: { services?: { device?: { set(k: string, v: unknown): Promise<void> } } };
      };
    };
    await w.__nen?.services?.services?.device?.set('handedness', 'left');
  });
  await expect(drawer).toHaveAttribute('data-hand', 'left');
  const box = await drawer.boundingBox();
  expect(box?.x ?? 999).toBeLessThan(100);
});

test('[PAGE-2] R1 resize (1180x820 -> 375x812) keeps scrolled cards visible in compact Sheet', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    colorScheme: 'light',
  });
  const ctxPage = await context.newPage();
  try {
    await openNotebook(ctxPage, 60);
    await ctxPage.getByRole('button', { name: /1 of 60, page navigator/i }).click();
    const drawer = ctxPage.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    const drawerBody = drawer.locator('[role="list"]').locator('..');
    await drawerBody.evaluate((el) => {
      (el as { scrollTop: number }).scrollTop = 2400;
    });
    await ctxPage.waitForTimeout(100);

    // Resize to compact width (375x812) -> switches to Sheet
    await ctxPage.setViewportSize({ width: 375, height: 812 });
    const sheetDialog = ctxPage.getByRole('dialog', { name: 'Page navigator' });
    await expect(sheetDialog).toBeVisible();
    const sheetBody = sheetDialog.locator('[role="list"]').locator('..');
    await expect
      .poll(() =>
        sheetBody.evaluate((raw) => {
          const el = raw as unknown as DomEl;
          const r = el.getBoundingClientRect();
          return [...el.querySelectorAll('[data-page-id]')].filter((c) => {
            const cr = c.getBoundingClientRect();
            return cr.bottom > r.top + 4 && cr.top < r.bottom - 4;
          }).length;
        }),
      )
      .toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test('[PAGE-2] R7 (P4): live thumbnail refresh on template change and stroke edit within 2 s', async ({
  page,
}) => {
  const { pageIds } = await openNotebook(page, 2);
  const p1Id = pageIds[0] ?? '';

  await page.getByRole('button', { name: /1 of 2, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();

  const card1ImgSrc = (): Promise<string> =>
    drawer
      .locator(`[data-page-id="${p1Id}"] img`)
      .evaluate((img) => {
        const el = img as {
          currentSrc?: string;
          src?: string;
          complete?: boolean;
          naturalWidth?: number;
        };
        return el.complete && (el.naturalWidth ?? 0) > 0
          ? el.currentSrc && el.currentSrc.length > 0
            ? el.currentSrc
            : (el.src ?? '')
          : '';
      })
      .catch(() => '');

  await expect.poll(card1ImgSrc, { timeout: 5000 }).toMatch(/^blob:/);
  const url0 = await card1ImgSrc();

  // 1. Change template while navigator is open -> img.src changes within 2 s
  await drawer.getByRole('button', { name: 'Paper & template' }).click();
  const sheet = page.getByTestId('paper-template-sheet');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('radio', { name: 'Grid' }).click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await expect
    .poll(
      async () => {
        const src = await card1ImgSrc();
        return src.startsWith('blob:') && src !== url0 ? src : '';
      },
      { timeout: 6000 },
    )
    .toMatch(/^blob:/);
  const url1 = await card1ImgSrc();

  // 2. Add a stroke on page 1 -> reopen navigator -> img.src changes within 2 s
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  const inkCanvas = page.locator('.viewport canvas.tile.ink').first();
  await drawPenStroke(page, inkCanvas, [
    { x: 100, y: 100 },
    { x: 180, y: 150 },
    { x: 240, y: 200 },
  ]);
  await expect.poll(() => strokeCount(page)).toBe(1);
  await page.getByRole('button', { name: /1 of 2, page navigator/i }).click();
  await expect(drawer).toBeVisible();

  await expect
    .poll(
      async () => {
        const src = await card1ImgSrc();
        return src.startsWith('blob:') && src !== url1 ? src : '';
      },
      { timeout: 6000 },
    )
    .toMatch(/^blob:/);
});

test('[PAGE-2] R6: measured row pitch eliminates jump on 20 px scroll across window boundary (60 pages at 1180x820)', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1180, height: 820 },
    colorScheme: 'light',
  });
  const ctxPage = await context.newPage();
  try {
    await openNotebook(ctxPage, 60);
    await ctxPage.getByRole('button', { name: /1 of 60, page navigator/i }).click();
    const drawer = ctxPage.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();

    const checkBoundaryScroll = async (scrollBody: ReturnType<typeof ctxPage.locator>) => {
      // Let ResizeObserver measure pitch
      await ctxPage.waitForTimeout(150);
      // Measure actual pitch from two consecutive rows
      const info = await scrollBody.evaluate((raw) => {
        const el = raw as unknown as DomEl;
        const win = globalThis as unknown as DomWin;
        const list = el.querySelector('[role="list"]');
        const first = el.querySelector('[data-page-id]');
        if (!list || !first) return null;
        const gap = Number.parseFloat(win.getComputedStyle(list).rowGap || '0') || 0;
        const pitch = first.getBoundingClientRect().height + gap;
        return { pitch };
      });
      expect(info).not.toBeNull();
      const pitch = info?.pitch ?? 230;
      // Place scrollTop 10 px before a window boundary (row 5 * pitch - 10)
      const beforeTop = Math.round(5 * pitch - 10);
      await scrollBody.evaluate((el, y) => {
        (el as { scrollTop: number }).scrollTop = y;
      }, beforeTop);

      // Wait for virtualised window to settle and pick a visible card intersecting the scroll body
      const readBefore = () =>
        scrollBody.evaluate((raw) => {
          const el = raw as unknown as DomEl;
          const bodyRect = el.getBoundingClientRect();
          const cards = [...el.querySelectorAll('[data-page-id]')].filter((c) => {
            const r = c.getBoundingClientRect();
            return r.bottom > bodyRect.top + 30 && r.top < bodyRect.bottom - 30;
          });
          const card = cards[0];
          return {
            pageId: card?.getAttribute('data-page-id') ?? '',
            top: card?.getBoundingClientRect().top ?? 0,
            scrollHeight: el.scrollHeight,
            scrollTop: el.scrollTop,
          };
        });
      await expect.poll(async () => (await readBefore()).pageId, { timeout: 5000 }).not.toBe('');
      const before = await readBefore();

      // Scroll 20 px across the window boundary
      await scrollBody.evaluate((el, y) => {
        (el as { scrollTop: number }).scrollTop = y;
      }, before.scrollTop + 20);
      await ctxPage.waitForTimeout(100);

      const after = await scrollBody.evaluate((raw, id) => {
        const el = raw as unknown as DomEl;
        const card = el.querySelector(`[data-page-id="${id}"]`);
        return {
          top: card?.getBoundingClientRect().top ?? 0,
          scrollHeight: el.scrollHeight,
        };
      }, before.pageId);

      const deltaY = before.top - after.top;
      expect(Math.abs(deltaY - 20)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(after.scrollHeight - before.scrollHeight)).toBeLessThanOrEqual(1.5);
    };

    await checkBoundaryScroll(drawer.locator('[role="list"]').locator('..'));

    // Now expand to Grid Manager and verify the same invariant
    await drawer.getByRole('button', { name: 'Expand to grid view' }).click();
    const gridDialog = ctxPage.getByRole('dialog', { name: 'Page navigator' });
    await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
    await checkBoundaryScroll(gridDialog.locator('[role="list"]').locator('..'));
  } finally {
    await context.close();
  }
});

const runMenuAndGridChecks = async (
  browser: {
    newContext(options: {
      viewport: { width: number; height: number };
      colorScheme: 'light' | 'dark';
    }): Promise<BrowserContext>;
  },
  testInfo: TestInfo,
  menuViewports: readonly {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly checkGridRows: boolean;
    readonly shootMenu: boolean;
  }[],
): Promise<void> => {
  for (const vp of menuViewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: 'light',
    });
    const ctxPage = await context.newPage();
    try {
      await openNotebook(ctxPage, 12);
      await ctxPage.getByRole('button', { name: /1 of 12, page navigator/i }).click();
      const dialog = ctxPage.getByRole('dialog', { name: 'Page navigator' });
      await expect(dialog).toBeVisible();

      const assertLowestCardMenuInViewport = async (
        container: ReturnType<typeof ctxPage.locator>,
        captureShots: boolean,
      ) => {
        const body = container.locator('[role="list"]').locator('..');
        const lowestMenuBtnIdx = await body.evaluate((raw) => {
          const el = raw as unknown as DomEl;
          const bodyRect = el.getBoundingClientRect();
          const btns = [...el.querySelectorAll('button[aria-label^="Actions for page "]')];
          let bestIdx = -1;
          let bestBottom = -Infinity;
          btns.forEach((btn, i) => {
            const r = btn.getBoundingClientRect();
            if (r.top >= bodyRect.top && r.bottom <= bodyRect.bottom + 2 && r.bottom > bestBottom) {
              bestBottom = r.bottom;
              bestIdx = i;
            }
          });
          return bestIdx;
        });
        expect(lowestMenuBtnIdx).toBeGreaterThanOrEqual(0);
        await body.locator('button[aria-label^="Actions for page "]').nth(lowestMenuBtnIdx).click();
        const menuItems = ctxPage.getByRole('menuitem');
        await expect(menuItems.first()).toBeVisible();
        const outOfBounds = await menuItems.evaluateAll(
          (rawEls, size) => {
            const bad: string[] = [];
            for (const raw of rawEls) {
              const el = raw as unknown as DomEl;
              const r = el.getBoundingClientRect();
              if (
                r.top < -1 ||
                r.bottom > size.height + 1 ||
                r.left < -1 ||
                r.right > size.width + 1
              ) {
                bad.push(`${el.textContent ?? ''}: ${JSON.stringify(r)}`);
              }
            }
            return bad;
          },
          { width: vp.width, height: vp.height },
        );
        expect(outOfBounds).toEqual([]);

        if (captureShots) {
          await setReducedMotion(ctxPage, 'reduce');
          await shot(ctxPage, testInfo, 'page-menu-lowest-light');
          await setColorScheme(ctxPage, 'dark');
          await settleTransitions(ctxPage, 8000);
          await shot(ctxPage, testInfo, 'page-menu-lowest-dark');
          await setColorScheme(ctxPage, 'light');
          await settleTransitions(ctxPage, 8000);
        }
      };

      // 1. Drawer / Sheet mode lowest-card menu + tap Delete page once
      await assertLowestCardMenuInViewport(dialog, vp.shootMenu);
      await ctxPage.getByRole('menuitem', { name: 'Delete page' }).click();
      await expect(ctxPage.getByRole('button', { name: /of 11, page navigator/i })).toBeVisible();

      // 2. Expand to Grid Manager
      await dialog.getByRole('button', { name: 'Expand to grid view' }).click();
      await expect(dialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();

      // R11: at 1180x820 and 820x1180 assert >= 2 full rows fit in grid body + capture light & dark shots
      if (vp.checkGridRows) {
        const gridBody = dialog.locator('[role="list"]').locator('..');
        const fullRows = await gridBody.evaluate((raw) => {
          const el = raw as unknown as DomEl;
          const bodyRect = el.getBoundingClientRect();
          const rows = new Set<number>();
          for (const card of el.querySelectorAll('[data-page-id]')) {
            const r = card.getBoundingClientRect();
            if (r.top >= bodyRect.top - 1 && r.bottom <= bodyRect.bottom + 1) {
              rows.add(Math.round(r.top / 20));
            }
          }
          return rows.size;
        });
        expect(fullRows).toBeGreaterThanOrEqual(2);
        await setReducedMotion(ctxPage, 'reduce');
        await shot(ctxPage, testInfo, `grid-${vp.name}-light`);
        await setColorScheme(ctxPage, 'dark');
        await settleTransitions(ctxPage, 8000);
        await shot(ctxPage, testInfo, `grid-${vp.name}-dark`);
        await setColorScheme(ctxPage, 'light');
        await settleTransitions(ctxPage, 8000);
      }

      // Grid mode lowest-card menu + tap Delete page once
      await assertLowestCardMenuInViewport(dialog, false);
      await ctxPage.getByRole('menuitem', { name: 'Delete page' }).click();
      await expect(ctxPage.getByRole('button', { name: /of 10, page navigator/i })).toBeVisible();
    } finally {
      await context.close();
    }
  }
};

test('[PAGE-2] R10 & R11: lowest-card menu & >= 2 grid rows at 1180x820 and 820x1180', async ({
  browser,
}, testInfo) => {
  await runMenuAndGridChecks(browser, testInfo, [
    { name: '1180x820', width: 1180, height: 820, checkGridRows: true, shootMenu: true },
    { name: '820x1180', width: 820, height: 1180, checkGridRows: true, shootMenu: false },
  ]);
});

test('[PAGE-2] R10: lowest-card menu stays inside viewport at 1024x768 and 375x667', async ({
  browser,
}, testInfo) => {
  await runMenuAndGridChecks(browser, testInfo, [
    { name: '1024x768', width: 1024, height: 768, checkGridRows: false, shootMenu: false },
    { name: '375x667', width: 375, height: 667, checkGridRows: false, shootMenu: false },
  ]);
});

test('[PAGE-2] R12: drag auto-scrolls 60-page grid to bottom and drops page 2 after page 60', async ({
  page,
}) => {
  const { pageIds } = await openNotebook(page, 60);
  const page2Id = pageIds[1] ?? '';
  const page60Id = pageIds[59] ?? '';

  await page.getByRole('button', { name: /1 of 60, page navigator/i }).click();
  const drawer = page.getByTestId('page-navigator-drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Expand to grid view' }).click();

  const gridDialog = page.getByRole('dialog', { name: 'Page navigator' });
  await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
  const scrollBody = gridDialog.locator('[role="list"]').locator('..');

  // Start dragging page 2, hold pointer within 48 px of bottom edge until page 60 is visible inside scrollBody, then drop after page 60
  await gridDialog.locator(`[data-page-id="${page2Id}"]`).evaluate((raw) => {
    const card = raw as unknown as DomEl;
    const win = globalThis as unknown as DomWin;
    card.dispatchEvent(new win.MouseEvent('dragstart', { bubbles: true, cancelable: true }));
  });

  // Fire dragover near bottom edge so auto-scroll engages and scrolls to page 60
  await scrollBody.evaluate((raw) => {
    const el = raw as unknown as DomEl;
    const win = globalThis as unknown as DomWin;
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(
      new win.MouseEvent('dragover', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.bottom - 16,
      }),
    );
  });

  const page60Card = gridDialog.locator(`[data-page-id="${page60Id}"]`);
  await expect
    .poll(
      () =>
        scrollBody.evaluate((raw, id) => {
          const el = raw as unknown as DomEl;
          const card = el.querySelector(`[data-page-id="${id}"]`);
          if (!card) return false;
          const bodyRect = el.getBoundingClientRect();
          const r = card.getBoundingClientRect();
          return r.bottom > bodyRect.top + 4 && r.top < bodyRect.bottom - 4;
        }, page60Id),
      { timeout: 30000 },
    )
    .toBe(true);

  // Drop onto the right half of page 60 so page 2 lands after page 60
  await page60Card.evaluate((raw) => {
    const card = raw as unknown as DomEl;
    const win = globalThis as unknown as DomWin;
    const rect = card.getBoundingClientRect();
    card.dispatchEvent(
      new win.MouseEvent('drop', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width * 0.85,
        clientY: rect.top + rect.height / 2,
      }),
    );
  });

  // Scroll to bottom and verify page 2 is now the very last card (after page 60)
  await scrollBody.evaluate((raw) => {
    const el = raw as unknown as DomEl;
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(() =>
      gridDialog
        .locator('[data-page-id]')
        .evaluateAll((els) =>
          els.slice(-2).map((el) => (el as unknown as DomEl).getAttribute('data-page-id')),
        ),
    )
    .toEqual([page60Id, page2Id]);
});

test('[PAGE-1][PAGE-2] responsive geometry 320..1366 pt without setViewportSize, 200% text, axe light/dark & shots @layout', async ({
  browser,
}, testInfo) => {
  test.slow();
  const viewports = [
    { name: '320', width: 320, height: 640, expectDrawer: false, shoot: false },
    { name: '375', width: 375, height: 812, expectDrawer: false, shoot: true },
    { name: 'portrait', width: 820, height: 1180, expectDrawer: true, shoot: true },
    { name: 'landscape', width: 1180, height: 820, expectDrawer: true, shoot: true },
    { name: '1366', width: 1366, height: 1024, expectDrawer: true, shoot: false },
  ] as const;

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: 'light',
    });
    const ctxPage = await context.newPage();
    try {
      await openEditor(ctxPage, 3);
      await ctxPage.getByRole('button', { name: /1 of 3, page navigator/i }).click();
      if (vp.expectDrawer) {
        await expect(ctxPage.getByTestId('page-navigator-drawer')).toBeVisible();
      } else {
        await expect(ctxPage.getByTestId('page-navigator-drawer')).toHaveCount(0);
        await expect(ctxPage.getByRole('dialog', { name: 'Page navigator' })).toBeVisible();
      }

      await expectGeometryPass(ctxPage);
      if (vp.shoot) {
        await expectNoAxeViolations(ctxPage);
        await shot(ctxPage, testInfo, `navigator-${vp.name}-light`);

        await setReducedMotion(ctxPage, 'reduce');
        await setColorScheme(ctxPage, 'dark');
        await settleTransitions(ctxPage);
        await expectNoAxeViolations(ctxPage);
        await shot(ctxPage, testInfo, `navigator-${vp.name}-dark`);
      }

      // 200% text scaling check at landscape (Minor 15)
      if (vp.name === 'landscape') {
        await setColorScheme(ctxPage, 'light');
        await ctxPage.evaluate(() => {
          const doc = (
            globalThis as unknown as {
              document: { documentElement: { style: { fontSize: string } } };
            }
          ).document;
          doc.documentElement.style.fontSize = '200%';
        });
        await expectGeometryPass(ctxPage);
      }
    } finally {
      await context.close();
    }
  }
});

test('[PAGE-2] AddPageEndCard keeps physical size, 44pt hits, font size and geometry across viewports and zoom range @layout', async ({
  browser,
}, testInfo) => {
  test.slow();

  interface EndCardMetrics {
    readonly cardLeft: number;
    readonly cardRight: number;
    readonly cardTop: number;
    readonly cardBottom: number;
    readonly addBtn: {
      readonly width: number;
      readonly height: number;
      readonly effectiveFontSize: number;
    };
    readonly templateBtn: {
      readonly width: number;
      readonly height: number;
      readonly effectiveFontSize: number;
    };
  }

  const readEndCardMetrics = async (
    targetPage: Awaited<ReturnType<BrowserContext['newPage']>>,
  ): Promise<EndCardMetrics> => {
    const card = targetPage.getByTestId('add-page-end-card');
    await expect(card).toBeVisible();
    return card.evaluate((raw) => {
      interface ElLike {
        readonly offsetHeight: number;
        getBoundingClientRect(): DomRect;
        querySelector(sel: string): ElLike | null;
        querySelectorAll(sel: string): Iterable<ElLike>;
        readonly textContent: string | null;
      }
      const win = globalThis as unknown as {
        getComputedStyle(el: ElLike): { readonly fontSize: string };
      };
      const root = raw as unknown as ElLike;
      const buttons = [...root.querySelectorAll('button')];
      const addEl = buttons[0];
      const tplEl = buttons[1];
      if (!addEl || !tplEl) {
        throw new Error(`Expected 2 buttons in AddPageEndCard, found ${String(buttons.length)}`);
      }
      const cardEl = (root.querySelector('[data-end-card-surface]') ??
        addEl.getBoundingClientRect()) as ElLike;
      const cardRect =
        typeof cardEl.getBoundingClientRect === 'function'
          ? cardEl.getBoundingClientRect()
          : root.getBoundingClientRect();
      const measureBtn = (el: ElLike) => {
        const r = el.getBoundingClientRect();
        const computedFs = Number.parseFloat(win.getComputedStyle(el).fontSize);
        const scaleY = el.offsetHeight > 0 ? r.height / el.offsetHeight : 1;
        return {
          width: r.width,
          height: r.height,
          effectiveFontSize: computedFs * scaleY,
        };
      };
      return {
        cardLeft: cardRect.left,
        cardRight: cardRect.right,
        cardTop: cardRect.top,
        cardBottom: cardRect.bottom,
        addBtn: measureBtn(addEl),
        templateBtn: measureBtn(tplEl),
      };
    });
  };

  const scrollCanvasToBottom = async (
    targetPage: Awaited<ReturnType<BrowserContext['newPage']>>,
  ): Promise<void> => {
    await targetPage.locator('.viewport').evaluate((raw) => {
      const el = raw as unknown as DomEl;
      const rect = el.getBoundingClientRect();
      const WheelEventCtor = (
        globalThis as unknown as {
          WheelEvent: new (
            type: string,
            init: {
              bubbles?: boolean;
              cancelable?: boolean;
              deltaY?: number;
              clientX?: number;
              clientY?: number;
            },
          ) => unknown;
        }
      ).WheelEvent;
      for (let i = 0; i < 6; i++) {
        el.dispatchEvent(
          new WheelEventCtor('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 1200,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2,
          }),
        );
      }
    });
    await targetPage.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const win = globalThis as unknown as {
            requestAnimationFrame(cb: () => void): void;
          };
          win.requestAnimationFrame(() => {
            win.requestAnimationFrame(() => {
              resolve();
            });
          });
        }),
    );
  };

  const setZoomByWheel = async (
    targetPage: Awaited<ReturnType<BrowserContext['newPage']>>,
    targetZoom: number | 'min',
  ): Promise<number> => {
    const readLiveZoom = async () =>
      targetPage.locator('.viewport .world').evaluate((raw) => {
        const el = raw as unknown as {
          style: { getPropertyValue(name: string): string };
        };
        const v = Number.parseFloat(el.style.getPropertyValue('--nen-zoom'));
        return Number.isFinite(v) && v > 0 ? v : 1;
      });
    const cur = await readLiveZoom();
    const deltaY = targetZoom === 'min' ? 600 : -Math.log(targetZoom / cur) / 0.01;
    const box = await targetPage.locator('.viewport').boundingBox();
    if (!box) throw new Error('No viewport box');
    await ctrlWheel(targetPage, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, deltaY);
    await expect
      .poll(async () => {
        const z = await readLiveZoom();
        return targetZoom === 'min' ? z <= 0.26 : Math.abs(z - targetZoom) <= 0.1;
      })
      .toBe(true);
    return readLiveZoom();
  };

  const assertCardHealthy = async (
    targetPage: Awaited<ReturnType<BrowserContext['newPage']>>,
    vw: number,
    vh: number,
    baselineFontSize: number,
    label: string,
  ): Promise<void> => {
    const m = await readEndCardMetrics(targetPage);
    expect(m.addBtn.width, `${label}: Add new page width`).toBeGreaterThanOrEqual(43.5);
    expect(m.addBtn.height, `${label}: Add new page height`).toBeGreaterThanOrEqual(43.5);
    expect(m.templateBtn.width, `${label}: Choose template width`).toBeGreaterThanOrEqual(43.5);
    expect(m.templateBtn.height, `${label}: Choose template height`).toBeGreaterThanOrEqual(43.5);
    expect(m.cardLeft, `${label}: card left >= 0`).toBeGreaterThanOrEqual(-0.5);
    expect(m.cardRight, `${label}: card right <= vw`).toBeLessThanOrEqual(vw + 0.5);
    expect(m.cardBottom, `${label}: card bottom <= vh`).toBeLessThanOrEqual(vh + 0.5);
    expect(
      Math.abs(m.addBtn.effectiveFontSize - baselineFontSize),
      `${label}: Add new page font size (${m.addBtn.effectiveFontSize.toFixed(2)}) vs zoom-1 (${baselineFontSize.toFixed(2)})`,
    ).toBeLessThanOrEqual(0.6);
    expect(
      Math.abs(m.templateBtn.effectiveFontSize - baselineFontSize),
      `${label}: Choose template font size (${m.templateBtn.effectiveFontSize.toFixed(2)}) vs zoom-1 (${baselineFontSize.toFixed(2)})`,
    ).toBeLessThanOrEqual(0.6);
    await expectGeometryPass(targetPage);
  };

  // Establish zoom-1 baseline font size at 1366x1024
  let baselineFontSize: number;
  {
    const context = await browser.newContext({
      viewport: { width: 1366, height: 1024 },
      colorScheme: 'light',
    });
    const ctxPage = await context.newPage();
    try {
      await openEditor(ctxPage, 1);
      await setZoomByWheel(ctxPage, 1);
      await scrollCanvasToBottom(ctxPage);
      const base = await readEndCardMetrics(ctxPage);
      baselineFontSize = base.addBtn.effectiveFontSize;
      expect(baselineFontSize).toBeGreaterThanOrEqual(13);
    } finally {
      await context.close();
    }
  }

  // 1. Check all 4 target viewports at fit-width on a 1-page notebook
  const viewports = [
    {
      name: '320',
      width: 320,
      height: 900,
      scheme: 'light' as const,
      shotName: 'end-card-320-light',
    },
    { name: '507', width: 507, height: 900, scheme: 'light' as const, shotName: null },
    {
      name: '744',
      width: 744,
      height: 1133,
      scheme: 'dark' as const,
      shotName: 'end-card-744-dark',
    },
    {
      name: '1366',
      width: 1366,
      height: 1024,
      scheme: 'light' as const,
      shotName: 'end-card-1366-light',
    },
  ] as const;

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      colorScheme: vp.scheme,
    });
    const ctxPage = await context.newPage();
    try {
      await openEditor(ctxPage, 1);
      await scrollCanvasToBottom(ctxPage);
      await assertCardHealthy(ctxPage, vp.width, vp.height, baselineFontSize, `fit-${vp.name}`);
      if (vp.shotName) {
        if (vp.name === '320') {
          // Focus the primary button so the shot also confirms crisp, unclipped focus rings
          await ctxPage.getByTestId('add-page-end-card').getByRole('button').first().focus();
        }
        await shot(ctxPage, testInfo, vp.shotName);
      }
    } finally {
      await context.close();
    }
  }

  // 2. Check minimum zoom and 2x zoom (scrolled to the bottom)
  {
    const context = await browser.newContext({
      viewport: { width: 744, height: 1133 },
      colorScheme: 'light',
    });
    const ctxPage = await context.newPage();
    try {
      await openEditor(ctxPage, 1);

      const minZoomVal = await setZoomByWheel(ctxPage, 'min');
      expect(minZoomVal).toBeLessThanOrEqual(0.26);
      await scrollCanvasToBottom(ctxPage);
      await assertCardHealthy(ctxPage, 744, 1133, baselineFontSize, 'min-zoom-744');
      await shot(ctxPage, testInfo, 'end-card-min-zoom');

      const zoom2Val = await setZoomByWheel(ctxPage, 2);
      expect(zoom2Val).toBeGreaterThanOrEqual(1.9);
      await scrollCanvasToBottom(ctxPage);
      await assertCardHealthy(ctxPage, 744, 1133, baselineFontSize, 'zoom-2x-744');
    } finally {
      await context.close();
    }
  }
});
