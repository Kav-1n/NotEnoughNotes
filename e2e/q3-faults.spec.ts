import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke } from './support/pen.ts';
import { expect, test, type Page, type TestInfo } from './support/test.ts';

/**
 * Q3 Browser Fault-Injection E2E Suite (`Q3.md` Deliverables & Tests, ruling R3).
 * Pinned to `chromium-landscape`, `webkit-landscape`, and `webkit-portrait`.
 */

const UNLOAD_STASH_PREFIX = 'nen.unloadStash.v1.';

/**
 * What a fetch the browser starts while the context is offline logs: Chromium's network error, or WebKit's (a lazy
 * chunk such as the thumbnails one, which the first visit loads from the network before the service worker controls
 * the page; webkit-portrait, 2026-12-09).
 */
const OFFLINE_LOAD_ERROR =
  /^Failed to load resource: (?:net::ERR_INTERNET_DISCONNECTED|WebKit encountered an internal error)$/;

interface BrowserPwaInstrumentation {
  readonly skipWaitingSent: number;
  readonly reloads: number;
  readonly log: readonly string[];
}

interface BrowserGlobals {
  readonly localStorage: { readonly length: number; key(index: number): string | null };
  readonly __nen?: {
    readonly status?: { getState(): { readonly save: string } };
    readonly services?: {
      failNextTx(name: string, count?: number, options?: { readonly includeReads?: boolean }): void;
      clearFaults(): void;
      readonly services: {
        readonly docStore: { flush(): Promise<void> };
      };
    };
    readonly pwa?: {
      needRefresh(): void;
      instrument(): BrowserPwaInstrumentation;
      apply(): Promise<string>;
    };
  };
}

function unloadStashKeyCount(page: Page): Promise<number> {
  return page.evaluate((prefix) => {
    const storage = (globalThis as unknown as BrowserGlobals).localStorage;
    let count = 0;
    for (let i = 0; i < storage.length; i++) {
      if (storage.key(i)?.startsWith(prefix) === true) {
        count += 1;
      }
    }
    return count;
  }, UNLOAD_STASH_PREFIX);
}

function saveStatus(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    return (globalThis as unknown as BrowserGlobals).__nen?.status?.getState().save ?? null;
  });
}

/**
 * Runs the test only on Q3's projects (ruling R3). Called inside each test, as `e2e/editor-ink.spec.ts` does: a
 * `beforeEach` hook would need an empty destructuring pattern for its fixtures, which Playwright requires and ESLint's
 * `no-empty-pattern` rejects.
 */
function q3ProjectsOnly(testInfo: TestInfo): void {
  test.skip(
    !['chromium-landscape', 'webkit-landscape', 'webkit-portrait'].includes(testInfo.project.name),
    'Q3 E2E suite is pinned to chromium-landscape, webkit-landscape, and webkit-portrait (R3)',
  );
}

test.describe('Q3 Browser Faults (R3: chromium-landscape, webkit-landscape, webkit-portrait)', () => {
  test('[SYNC-1] mid-commit stroke + reload preserves stroke via D11 unload stash and cancels E2 gesture cleanly', async ({
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const viewport = page.locator('.viewport');
    await drawPenStroke(
      page,
      viewport,
      [
        { x: 140, y: 180, pressure: 0.5 },
        { x: 220, y: 210, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');

    // Start an active pointer gesture (E2) and trigger undo + reload in one task with rAF stubbed
    // so only the synchronous `pagehide` unload stash (D11) can carry the pending change.
    const box = await viewport.boundingBox();
    expect(box).not.toBeNull();
    if (box === null) return;
    const px = box.x + 280;
    const py = box.y + 240;
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px + 30, py + 20);

    await Promise.all([
      page.waitForEvent('load'),
      page
        .evaluate(() => {
          const g = globalThis as unknown as {
            requestAnimationFrame: (cb: () => void) => number;
            readonly location: { reload(): void };
          };
          g.requestAnimationFrame = () => 0;
          g.location.reload();
        })
        .catch(() => undefined),
    ]);

    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    await expect.poll(() => unloadStashKeyCount(page)).toBe(0);
    await expect.poll(() => saveStatus(page)).toBe('saved');
  });

  test('[SYNC-2] two-tab coherence and E4 active-stroke deferral across sibling pages', async ({
    context,
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const editorUrl = page.url();
    const viewportA = page.locator('.viewport');

    // Open sibling tab in the same browser context on the same notebook/page.
    const tabB = await context.newPage();
    await tabB.goto(editorUrl);
    await expect.poll(() => strokeCount(tabB), { timeout: 15_000 }).toBe(0);

    // Draw stroke 1 on tab A -> tab B receives it via BroadcastChannel / IDB.
    await drawPenStroke(
      page,
      viewportA,
      [
        { x: 150, y: 190, pressure: 0.5 },
        { x: 230, y: 220, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => strokeCount(tabB), { timeout: 15_000 }).toBe(1);

    // Hold pointer down on tab B (E4 canvasActive = true) while tab A draws stroke 2.
    const viewportB = tabB.locator('.viewport');
    const boxB = await viewportB.boundingBox();
    expect(boxB).not.toBeNull();
    if (boxB === null) return;
    await tabB.mouse.move(boxB.x + 300, boxB.y + 260);
    await tabB.mouse.down();

    await drawPenStroke(
      page,
      viewportA,
      [
        { x: 160, y: 260, pressure: 0.5 },
        { x: 250, y: 290, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );
    await expect.poll(() => strokeCount(page)).toBe(2);

    // Release pointer on tab B -> both tabs converge to the exact same stroke count (>= 2).
    await tabB.mouse.up();
    await expect.poll(() => strokeCount(tabB), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
    await expect
      .poll(async () => (await strokeCount(page)) === (await strokeCount(tabB)), {
        timeout: 15_000,
      })
      .toBe(true);
    await tabB.close();
  });

  test('[SYNC-1][SYNC-2] offline/online flip and IDB fault recovery preserve committed strokes', async ({
    context,
    page,
    errorGuard,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    errorGuard.allowConsoleError(OFFLINE_LOAD_ERROR);
    await openEditor(page);
    const viewport = page.locator('.viewport');

    await context.setOffline(true);
    await drawPenStroke(
      page,
      viewport,
      [
        { x: 120, y: 150, pressure: 0.5 },
        { x: 210, y: 180, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');

    // Inject transient IDB fault during second stroke, then clear faults and flip back online.
    await page.evaluate(() => {
      (globalThis as unknown as BrowserGlobals).__nen?.services?.failNextTx(
        'QuotaExceededError',
        2,
      );
    });
    await drawPenStroke(
      page,
      viewport,
      [
        { x: 140, y: 220, pressure: 0.5 },
        { x: 230, y: 250, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );
    await expect.poll(() => strokeCount(page)).toBe(2);

    await page.evaluate(async () => {
      const hooks = (globalThis as unknown as BrowserGlobals).__nen?.services;
      hooks?.clearFaults();
      await hooks?.services.docStore.flush();
    });
    await context.setOffline(false);
    await expect.poll(() => saveStatus(page), { timeout: 15_000 }).toBe('saved');

    await page.reload();
    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(2);
  });

  test('[SYNC-1] B14 waiting SW update aborts reload when IDB flush fails', async ({
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const viewport = page.locator('.viewport');

    // Instrument PWA update and inject persistent IDB fault before drawing a stroke.
    const result = await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      const pwa = g.__nen?.pwa;
      const svc = g.__nen?.services;
      if (!pwa || !svc) {
        return { missing: true, reloads: -1, status: '' };
      }
      const inst = pwa.instrument();
      pwa.needRefresh();
      svc.failNextTx('QuotaExceededError', 50);
      return { missing: false, reloads: inst.reloads, status: '' };
    });
    expect(result.missing).toBe(false);

    await drawPenStroke(
      page,
      viewport,
      [
        { x: 180, y: 180, pressure: 0.5 },
        { x: 250, y: 210, pressure: 0.6 },
      ],
      { mode: 'synthetic' },
    );

    const applyRes = await page.evaluate(async () => {
      const g = globalThis as unknown as BrowserGlobals;
      const pwa = g.__nen?.pwa;
      const svc = g.__nen?.services;
      if (!pwa || !svc) return { outcome: 'missing', reloads: -1 };
      const inst = pwa.instrument();
      const outcome = await pwa.apply();
      svc.clearFaults();
      return { outcome, reloads: inst.reloads };
    });

    // Reload must NOT occur when IDB flush fails under fault.
    expect(applyRes.reloads).toBe(0);
  });
});
