import { openNotebook } from './support/editor.ts';
import { expect, test, type Locator } from './support/test.ts';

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
  focus(): void;
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

interface DomWin {
  MouseEvent: new (
    type: string,
    init: {
      bubbles?: boolean;
      cancelable?: boolean;
      clientX?: number;
      clientY?: number;
      relatedTarget?: unknown;
    },
  ) => unknown;
  Event: new (type: string, init?: { bubbles?: boolean; cancelable?: boolean }) => unknown;
  document: {
    readonly activeElement: DomEl | null;
    readonly body: DomEl;
  };
}

const visibleInBody = (bodyLocator: Locator): Promise<string[]> =>
  bodyLocator.evaluate((raw) => {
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

test.describe('[PAGE-2] Q2 PageNavigator regressions (KNOWN_ISSUES :221 & :226)', () => {
  test('(a) focus restores to focused card on drawer/grid swap and clears stale focus once virtualised away', async ({
    page,
  }) => {
    const { pageIds } = await openNotebook(page, 60);
    const page1Id = pageIds[0] ?? '';
    const page60Id = pageIds[59] ?? '';

    await page.getByRole('button', { name: /1 of 60, page navigator/i }).click();
    const drawer = page.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    const drawerScrollBody = drawer.locator('[role="list"]').locator('..');

    // Page 1 starts focused on open. Scroll far down so page 1 is virtualised away.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const doc = (globalThis as unknown as DomWin).document;
          return doc.activeElement?.getAttribute('data-page-button-index') ?? null;
        }),
      )
      .toBe('0');

    await drawerScrollBody.evaluate((raw) => {
      const el = raw as unknown as DomEl;
      el.scrollTop = Math.round(el.scrollHeight * 0.45);
    });
    await expect(drawer.locator(`[data-page-id="${page1Id}"]`)).toHaveCount(0);

    // Focus a non-first visible card in the drawer, then swap to grid: focus must return to that exact card.
    const visibleDrawer = await visibleInBody(drawerScrollBody);
    expect(visibleDrawer.length).toBeGreaterThanOrEqual(3);
    const targetId = visibleDrawer[2] ?? visibleDrawer[0] ?? '';
    const targetIdx = pageIds.indexOf(targetId);
    expect(targetIdx).toBeGreaterThan(5);

    const targetBtn = drawer.locator(`[data-page-id="${targetId}"] button[data-page-button-index]`);
    await targetBtn.focus();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const doc = (globalThis as unknown as DomWin).document;
          return doc.activeElement?.getAttribute('data-page-button-index') ?? null;
        }),
      )
      .toBe(String(targetIdx));

    // Swap drawer -> grid
    await drawer.getByRole('button', { name: 'Expand to grid view' }).click();
    const gridDialog = page.getByRole('dialog', { name: 'Page navigator' });
    await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();

    await expect
      .poll(() =>
        page.evaluate(() => {
          const doc = (globalThis as unknown as DomWin).document;
          return doc.activeElement?.getAttribute('data-page-button-index') ?? null;
        }),
      )
      .toBe(String(targetIdx));

    // A4: scroll the grid to a middle offset (not bottom, so anchorAtBottom stays false) so the
    // focused card is virtualised away and focus leaves the list.
    const gridScrollBody = gridDialog.locator('[role="list"]').locator('..');
    await gridScrollBody.evaluate((raw) => {
      const el = raw as unknown as DomEl;
      el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * 0.72);
    });
    await expect(gridDialog.locator(`[data-page-id="${targetId}"]`)).toHaveCount(0);
    await expect.poll(async () => (await visibleInBody(gridScrollBody)).length).toBeGreaterThan(0);
    const midVisible = await visibleInBody(gridScrollBody);
    const midAnchorId = midVisible[0] ?? '';
    expect(midAnchorId.length).toBeGreaterThan(0);
    expect(midAnchorId).not.toBe(targetId);
    expect(midAnchorId).not.toBe(page60Id);

    // Collapse back to drawer: stale focusedPageId must be cleared so drawer lands at midAnchorId, not targetId.
    await gridDialog.getByRole('button', { name: 'Back to drawer' }).click();
    await expect(drawer).toBeVisible();
    await expect.poll(() => visibleInBody(drawerScrollBody)).toContain(midAnchorId);
  });

  test('(b) cancelled drag stops auto-scroll and clears dragged id so a later foreign drop reorders nothing', async ({
    page,
  }) => {
    const { pageIds } = await openNotebook(page, 60);
    const page2Id = pageIds[1] ?? '';

    await page.getByRole('button', { name: /1 of 60, page navigator/i }).click();
    const drawer = page.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Expand to grid view' }).click();

    const gridDialog = page.getByRole('dialog', { name: 'Page navigator' });
    await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
    const scrollBody = gridDialog.locator('[role="list"]').locator('..');

    // Start dragging page 2 and engage bottom-edge auto-scroll until scrollTop moves past virtual window
    await gridDialog.locator(`[data-page-id="${page2Id}"]`).evaluate((raw) => {
      const card = raw as unknown as DomEl;
      const win = globalThis as unknown as DomWin;
      card.dispatchEvent(new win.MouseEvent('dragstart', { bubbles: true, cancelable: true }));
    });
    await scrollBody.evaluate((raw) => {
      const el = raw as unknown as DomEl;
      const win = globalThis as unknown as DomWin;
      const rect = el.getBoundingClientRect();
      el.dispatchEvent(
        new win.MouseEvent('dragover', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.bottom - 12,
        }),
      );
    });

    await expect
      .poll(() => scrollBody.evaluate((raw) => (raw as unknown as DomEl).scrollTop))
      .toBeGreaterThan(1000);

    // Dragged card remains pinned in the DOM even after scrolling past its row
    await expect(gridDialog.locator(`[data-page-id="${page2Id}"]`)).toHaveCount(1);

    // Cancel drag: dragleave leaving the scroll body, then dragend outside it
    await scrollBody.evaluate((raw) => {
      const el = raw as unknown as DomEl;
      const win = globalThis as unknown as DomWin;
      el.dispatchEvent(
        new win.MouseEvent('dragleave', {
          bubbles: true,
          cancelable: true,
          relatedTarget: win.document.body,
        }),
      );
      win.document.body.dispatchEvent(
        new win.MouseEvent('dragend', { bubbles: true, cancelable: true }),
      );
    });

    const scrollAfterCancel = await scrollBody.evaluate(
      (raw) => (raw as unknown as DomEl).scrollTop,
    );
    await page.waitForTimeout(200);
    const scrollLater = await scrollBody.evaluate((raw) => (raw as unknown as DomEl).scrollTop);
    expect(Math.abs(scrollLater - scrollAfterCancel)).toBeLessThanOrEqual(2);

    // A2: Fix 3 cleared draggingPageId / draggedPageId, so the pinned card unmounts after cancel
    await expect(gridDialog.locator(`[data-page-id="${page2Id}"]`)).toHaveCount(0);

    // Drop a foreign image payload (types: ['Files']) AND a synthetic drop with no dataTransfer
    // (guards Fix 3 against stale draggedPageId fallback) onto a visible card: both must reorder nothing
    const visibleAfterCancel = await visibleInBody(scrollBody);
    const foreignTargetId = visibleAfterCancel.find((id) => id !== page2Id) ?? '';
    expect(foreignTargetId.length).toBeGreaterThan(0);

    await gridDialog.locator(`[data-page-id="${foreignTargetId}"]`).evaluate((raw) => {
      const card = raw as unknown as DomEl;
      const win = globalThis as unknown as DomWin;
      const foreignOver = new win.Event('dragover', { bubbles: true, cancelable: true });
      Object.defineProperty(foreignOver, 'dataTransfer', {
        value: { types: ['Files'], getData: () => '' },
      });
      card.dispatchEvent(foreignOver);

      const foreignDrop = new win.Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(foreignDrop, 'dataTransfer', {
        value: { types: ['Files'], getData: () => '' },
      });
      card.dispatchEvent(foreignDrop);

      // Synthetic drop with no dataTransfer: would reorder page2Id if draggedPageId stayed stale (m6b3)
      card.dispatchEvent(new win.MouseEvent('drop', { bubbles: true, cancelable: true }));
    });

    // Verify page 2 is still at index 1 in the DOM when scrolled back to top
    await scrollBody.evaluate((raw) => {
      (raw as unknown as DomEl).scrollTop = 0;
    });
    await expect(
      gridDialog.locator(`[data-page-id="${page2Id}"] button[data-page-button-index="1"]`),
    ).toBeVisible();
  });

  test('(c) auto-scroll keeps scrolling with pointer held still without a 150 ms stall stop', async ({
    page,
  }) => {
    const { pageIds } = await openNotebook(page, 60);
    const page2Id = pageIds[1] ?? '';

    await page.getByRole('button', { name: /1 of 60, page navigator/i }).click();
    const drawer = page.getByTestId('page-navigator-drawer');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Expand to grid view' }).click();

    const gridDialog = page.getByRole('dialog', { name: 'Page navigator' });
    await expect(gridDialog.getByRole('button', { name: 'Back to drawer' })).toBeVisible();
    const scrollBody = gridDialog.locator('[role="list"]').locator('..');

    // A1: wait until the grid has laid out enough scrollable height before starting the drag
    await expect
      .poll(() =>
        scrollBody.evaluate((raw) => {
          const el = raw as unknown as DomEl;
          return el.scrollHeight - el.clientHeight;
        }),
      )
      .toBeGreaterThan(1000);

    await gridDialog.locator(`[data-page-id="${page2Id}"]`).evaluate((raw) => {
      const card = raw as unknown as DomEl;
      const win = globalThis as unknown as DomWin;
      card.dispatchEvent(new win.MouseEvent('dragstart', { bubbles: true, cancelable: true }));
    });

    const fireBottomEdgeDragOver = async () => {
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
    };

    // Single bottom-edge dragover: without a 150 ms stall stop (m6c1 / m6c2), scrollTop passes 800 px.
    await fireBottomEdgeDragOver();
    await expect
      .poll(() => scrollBody.evaluate((raw) => (raw as unknown as DomEl).scrollTop))
      .toBeGreaterThan(800);

    // Second dragover continues scrolling further without stalling.
    const afterFirst = await scrollBody.evaluate((raw) => (raw as unknown as DomEl).scrollTop);
    await fireBottomEdgeDragOver();
    await expect
      .poll(() => scrollBody.evaluate((raw) => (raw as unknown as DomEl).scrollTop))
      .toBeGreaterThan(afterFirst + 150);
  });
});
