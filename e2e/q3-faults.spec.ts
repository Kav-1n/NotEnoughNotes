import { openEditor, strokeCount } from './support/editor.ts';
import { drawPenStroke, type PenStrokePoint } from './support/pen.ts';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from './support/test.ts';
import {
  appOrigin,
  EXPECTED_HTTP_ERRORS,
  EXPECTED_OFFLINE_ERRORS,
  expectSyncState,
  expectTitles,
  newDevice,
  openInEditor,
  openLibrary,
  seedNotebook,
  signIn,
  syncNow,
  syncUntilSynced,
  syncView,
  waitForEditor,
  waitForSyncHook,
  type Device,
} from './sync/app.ts';
import { ACCOUNT_A, createSyncWorld, type FakeDriveRoute, type SyncWorld } from './sync/routes.ts';

/**
 * Q3 browser fault injection (`docs/task-specs/Q3.md` Deliverables and Tests, ruling R3) on `chromium-landscape`,
 * `webkit-landscape` and `webkit-portrait`. Every test asserts the exact state after recovery, and each one fails
 * without the mechanism it names (failure-proof table in `docs/notes/Q3.md`, Fix round 1):
 * - [SYNC-1] a reload and a tab close while IndexedDB refuses every write: the `pagehide` unload stash (D11) carries the
 *   uncommitted strokes, and a pen gesture still in progress ends cleanly as a stroke (E2);
 * - [SYNC-1] B14: a waiting service-worker update is refused while IndexedDB cannot flush, and applies once it can;
 * - [SYNC-2] two iPads through B11's FakeDrive: a pulled stroke waits while a pen contact is held (E4), the leader tab
 *   closing with ink that Drive refused hands its push to the other tab, and ink written offline through IndexedDB
 *   faults reaches Drive once the network is back.
 */

const UNLOAD_STASH_PREFIX = 'nen.unloadStash.v1.';

/** A Drive answer of 503 Service Unavailable, as the browser logs it. */
const DRIVE_503 = /Failed to load resource: the server responded with a status of 503/;

/** Every FakeDrive route that writes file content: refusing them all leaves a push with nowhere to go. */
const DRIVE_WRITE_ROUTES: readonly FakeDriveRoute[] = [
  'createMultipart',
  'createResumable',
  'uploadChunk',
  'create',
  'update',
  'updateMedia',
];

/** The pointer id of a pen contact a test holds down (`drawPenStroke` uses 41). */
const HELD_PEN_ID = 7;

const STROKE_1: readonly PenStrokePoint[] = [
  { x: 140, y: 180, pressure: 0.5 },
  { x: 220, y: 210, pressure: 0.6 },
];
const STROKE_2: readonly PenStrokePoint[] = [
  { x: 150, y: 260, pressure: 0.5 },
  { x: 240, y: 290, pressure: 0.6 },
];
const STROKE_3: readonly PenStrokePoint[] = [
  { x: 160, y: 340, pressure: 0.5 },
  { x: 250, y: 370, pressure: 0.6 },
];

interface BrowserPwaInstrumentation {
  readonly skipWaitingSent: number;
  readonly reloads: number;
}

interface BrowserGlobals {
  readonly localStorage: { readonly length: number; key(index: number): string | null };
  __q3Pwa?: BrowserPwaInstrumentation;
  readonly __nen?: {
    readonly status?: { getState(): { readonly save: string } };
    readonly editor?: { strokeIds(): string[]; contactCount(): number };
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

/** Live pointer contacts in the editor's router (`-1` before the editor hook exists). */
function contactCount(page: Page): Promise<number> {
  return page.evaluate(
    () => (globalThis as unknown as BrowserGlobals).__nen?.editor?.contactCount() ?? -1,
  );
}

/** The open page's stroke ids, sorted (for comparing two devices). */
function sortedStrokeIds(page: Page): Promise<readonly string[]> {
  return page.evaluate(() =>
    [...((globalThis as unknown as BrowserGlobals).__nen?.editor?.strokeIds() ?? [])].sort(),
  );
}

/** True in the tab that holds the sync engine's Web Lock (`nen-sync`), from the engine status of the sync hook. */
async function isSyncLeader(page: Page): Promise<boolean> {
  await waitForSyncHook(page);
  return page.evaluate(
    () =>
      (
        globalThis as unknown as {
          __nen?: { sync?: { status(): { readonly leader: boolean } } };
        }
      ).__nen?.sync?.status().leader === true,
  );
}

/**
 * Starts `page` the way the fixture starts its own page: no Welcome seed and no Welcome auto-open (B13), so a fresh
 * iPad opens on an empty Library. `newDevice` and `context.newPage()` do not get the fixture's init script.
 */
async function skipFirstRun(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (globalThis as unknown as { __nenSkipFirstRun?: boolean }).__nenSkipFirstRun = true;
  });
}

/**
 * Ends `page` as closing the tab ends it for the app: the document gets `pagehide` (which writes the D11 unload stash)
 * and `unload`, then the page is gone and so is its `nen-sync` Web Lock. It navigates away first and only then closes,
 * because Playwright's WebKit does not close a page closed with `runBeforeUnload: true`: `close()` returns at once but
 * the page lives on until its context closes at teardown (measured on webkit-landscape, Q3 fix round 1). Navigating
 * first runs `pagehide` in every browser, whatever each browser's `page.close()` does with unload handlers.
 */
async function closeTab(page: Page): Promise<void> {
  const closed = page.waitForEvent('close');
  await page.goto('about:blank');
  await page.close();
  await closed;
}

/** Makes the next `count` IndexedDB write transactions throw `name` (the E2E fault hook; reads still work). */
async function failWrites(page: Page, name: string, count: number): Promise<void> {
  await page.evaluate(
    ({ errorName, times }) => {
      const hooks = (globalThis as unknown as BrowserGlobals).__nen?.services;
      if (hooks === undefined) {
        throw new Error('Missing __nen.services');
      }
      hooks.failNextTx(errorName, times);
    },
    { errorName: name, times: count },
  );
}

/** Clears the IndexedDB faults and waits for `docStore.flush()`. */
async function clearFaultsAndFlush(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobals).__nen?.services;
    if (hooks === undefined) {
      throw new Error('Missing __nen.services');
    }
    hooks.clearFaults();
    await hooks.services.docStore.flush();
  });
}

/**
 * Dispatches one synthetic Apple Pencil event on `target` (coordinates relative to its top-left), as the synthetic mode
 * of `drawPenStroke` does, so that a test can keep a contact down across other actions.
 */
async function penEvent(
  target: Locator,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  x: number,
  y: number,
): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error('The canvas is not visible.');
  }
  await target.evaluate(
    (el, input) => {
      const PointerEventCtor = (
        globalThis as unknown as {
          PointerEvent: new (type: string, init: Record<string, unknown>) => unknown;
        }
      ).PointerEvent;
      const pressed = input.type !== 'pointerup';
      (el as unknown as { dispatchEvent: (event: unknown) => boolean }).dispatchEvent(
        new PointerEventCtor(input.type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: input.pointerId,
          pointerType: 'pen',
          isPrimary: true,
          clientX: input.x,
          clientY: input.y,
          pressure: pressed ? 0.5 : 0,
          width: 0.5,
          height: 0.5,
          button: input.type === 'pointermove' ? -1 : 0,
          buttons: pressed ? 1 : 0,
        }),
      );
    },
    { type, x: box.x + x, y: box.y + y, pointerId: HELD_PEN_ID },
  );
}

/** Puts the pen down at (`x`, `y`) and moves it a little; the contact stays down until `liftPen`. */
async function holdPen(target: Locator, x: number, y: number): Promise<void> {
  await penEvent(target, 'pointerdown', x, y);
  for (let step = 1; step <= 4; step++) {
    await penEvent(target, 'pointermove', x + step * 12, y + step * 6);
  }
}

async function liftPen(target: Locator, x: number, y: number): Promise<void> {
  await penEvent(target, 'pointerup', x + 60, y + 30);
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
  test('[SYNC-1] a reload while IndexedDB refuses every write keeps exactly the strokes on screen: the D11 unload stash carries the uncommitted stroke and the E2 gesture still in progress', async ({
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const viewport = page.locator('.viewport');
    await drawPenStroke(page, viewport, STROKE_1);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');

    // From here IndexedDB refuses every write, so stroke 2's ops stay in memory: only the unload stash can keep them.
    await failWrites(page, 'UnknownError', 1_000);
    await drawPenStroke(page, viewport, STROKE_2);
    await expect.poll(() => strokeCount(page)).toBe(2);
    expect(await saveStatus(page)).not.toBe('saved');

    // E2: a third stroke is still being written (the pen down for longer than cancelShortMs, 80 ms) at the reload.
    await holdPen(viewport, 300, 260);
    await expect.poll(() => contactCount(page)).toBe(1);
    expect(await strokeCount(page)).toBe(2);

    await page.reload();
    await waitForEditor(page);
    // `pagehide` ends the gesture as a stroke, and the stash carries it with stroke 2: exactly 3, nothing doubled.
    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(3);
    await expect.poll(() => unloadStashKeyCount(page)).toBe(0);
    await expect.poll(() => saveStatus(page)).toBe('saved');
    expect(await contactCount(page)).toBe(0);

    // The recovered ops are in IndexedDB now, not only in the memory of the page that recovered them.
    await page.reload();
    await waitForEditor(page);
    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(3);
    expect(await unloadStashKeyCount(page)).toBe(0);
  });

  test('[SYNC-1] closing the tab while IndexedDB refuses every write keeps the uncommitted stroke: the next tab recovers it from the D11 unload stash', async ({
    context,
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const editorUrl = page.url();
    const viewport = page.locator('.viewport');
    await drawPenStroke(page, viewport, STROKE_1);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');

    await failWrites(page, 'UnknownError', 1_000);
    await drawPenStroke(page, viewport, STROKE_2);
    await expect.poll(() => strokeCount(page)).toBe(2);
    expect(await saveStatus(page)).not.toBe('saved');

    // As a user closing the tab: `pagehide` and `unload` run (the app registers no `beforeunload`), then it is gone.
    await closeTab(page);
    const next = await context.newPage();
    await next.goto(editorUrl);
    await waitForEditor(next);
    await expect.poll(() => strokeCount(next), { timeout: 15_000 }).toBe(2);
    await expect.poll(() => unloadStashKeyCount(next)).toBe(0);
    await expect.poll(() => saveStatus(next)).toBe('saved');

    await next.reload();
    await waitForEditor(next);
    await expect.poll(() => strokeCount(next), { timeout: 15_000 }).toBe(2);
    await next.close();
  });

  test('[SYNC-1] B14: a waiting service-worker update is refused while IndexedDB cannot flush, then applies and reloads once it can, and the stroke survives the reload', async ({
    page,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    await openEditor(page);
    const viewport = page.locator('.viewport');
    await page.evaluate(() => {
      const g = globalThis as unknown as BrowserGlobals;
      const pwa = g.__nen?.pwa;
      if (pwa === undefined) {
        throw new Error('Missing __nen.pwa');
      }
      // Counts the SKIP_WAITING message and the reload instead of sending or doing them.
      g.__q3Pwa = pwa.instrument();
      pwa.needRefresh();
    });
    const pwaCounts = (): Promise<{ skipWaitingSent: number; reloads: number }> =>
      page.evaluate(() => {
        const inst = (globalThis as unknown as BrowserGlobals).__q3Pwa;
        return { skipWaitingSent: inst?.skipWaitingSent ?? -1, reloads: inst?.reloads ?? -1 };
      });
    const applyUpdate = (): Promise<string> =>
      page.evaluate(async () => {
        const pwa = (globalThis as unknown as BrowserGlobals).__nen?.pwa;
        return pwa === undefined ? 'missing' : pwa.apply();
      });

    await failWrites(page, 'QuotaExceededError', 50);
    await drawPenStroke(page, viewport, STROKE_1);
    await expect.poll(() => strokeCount(page)).toBe(1);

    expect(await applyUpdate()).toBe('aborted');
    expect(await pwaCounts()).toEqual({ skipWaitingSent: 0, reloads: 0 });
    // No fallback reload was armed either: still nothing after its 2 s.
    await page.waitForTimeout(2_500);
    expect(await pwaCounts()).toEqual({ skipWaitingSent: 0, reloads: 0 });

    // Control: once the stroke is in IndexedDB, the same update applies and the 2 s fallback reloads the page.
    await clearFaultsAndFlush(page);
    await expect.poll(() => saveStatus(page)).toBe('saved');
    expect(await applyUpdate()).toBe('applied');
    expect((await pwaCounts()).skipWaitingSent).toBe(1);
    await expect.poll(async () => (await pwaCounts()).reloads, { timeout: 10_000 }).toBe(1);

    await page.reload();
    await waitForEditor(page);
    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(1);
  });
});

test.describe('Q3 Browser Faults, two iPads through FakeDrive (R3)', () => {
  // `context.route` does not see a service worker's fetches (as in the B11w specs).
  test.use({ serviceWorkers: 'block' });

  let other: Device | null = null;
  test.afterEach(async () => {
    await other?.context.close();
    other = null;
  });

  /** A fresh FakeDrive world, the Library open and ACCOUNT_A signed in with nothing waiting. */
  async function signedInWorld(
    page: Page,
    context: BrowserContext,
    baseURL: string | undefined,
  ): Promise<SyncWorld> {
    const world = await createSyncWorld({ origin: appOrigin(baseURL) });
    await world.connect(context);
    await openLibrary(page);
    await signIn(page);
    await expectSyncState(page, 'synced');
    return world;
  }

  /**
   * Has `page` sync until Drive holds a log of `docId` that is not in `before`, then until it shows `synced`, and returns
   * the new log ids. `syncUntilSynced` alone can return before a stroke drawn a moment ago counts as pending: until its
   * IndexedDB commit lands, the chips read `synced` with nothing pending (seen once on webkit-portrait).
   */
  async function syncUntilNewLogs(
    page: Page,
    world: SyncWorld,
    docId: string,
    before: ReadonlySet<string>,
  ): Promise<ReadonlySet<string>> {
    const fresh = (): string[] =>
      world
        .docFiles(ACCOUNT_A, docId)
        .map((file) => file.id)
        .filter((id) => !before.has(id));
    await expect
      .poll(
        async () => {
          await syncNow(page);
          return fresh().length;
        },
        { timeout: 30_000, intervals: [500, 1_000, 2_000], message: `a new ${docId} log on Drive` },
      )
      .toBeGreaterThan(0);
    await syncUntilSynced(page);
    return new Set(fresh());
  }

  /** The ids of the logs of `docId` on Drive now. */
  function logIds(world: SyncWorld, docId: string): ReadonlySet<string> {
    return new Set(world.docFiles(ACCOUNT_A, docId).map((file) => file.id));
  }

  /** A second iPad signed in to the same account, its Library holding exactly `title`. */
  async function secondIpad(
    browser: Parameters<typeof newDevice>[0],
    world: SyncWorld,
    title: string,
    allow?: readonly RegExp[],
  ): Promise<Device> {
    const device = await newDevice(browser, world, allow);
    other = device;
    await skipFirstRun(device.page);
    await openLibrary(device.page);
    await signIn(device.page);
    await expectTitles(device.page, [title]);
    return device;
  }

  test("[SYNC-2] E4: while a pen contact is held this iPad starts no Drive request and applies nothing; after the lift it downloads the other iPad's stroke and both iPads end with the same strokes", async ({
    browser,
    context,
    page,
    baseURL,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    const world = await signedInWorld(page, context, baseURL);
    const seeded = await seedNotebook(page, 'Deferred ink');
    const pageDoc = `pg:${seeded.pageIds[0] ?? ''}`;
    await syncUntilSynced(page);
    // The other iPad goes offline below, so that every FakeDrive request after that comes from this one.
    const device = await secondIpad(browser, world, 'Deferred ink', [
      EXPECTED_HTTP_ERRORS,
      EXPECTED_OFFLINE_ERRORS,
    ]);
    await openInEditor(page, seeded.notebookId);
    await openInEditor(device.page, seeded.notebookId);
    expect(await strokeCount(device.page)).toBe(0);

    const viewport = page.locator('.viewport');
    await holdPen(viewport, 300, 260);
    await expect.poll(() => contactCount(page)).toBe(1);

    // The other iPad writes a stroke and pushes it, then goes offline.
    const before = logIds(world, pageDoc);
    await drawPenStroke(device.page, device.page.locator('.viewport'), STROKE_2);
    await expect.poll(() => strokeCount(device.page)).toBe(1);
    await expect.poll(() => saveStatus(device.page)).toBe('saved');
    const pushed = await syncUntilNewLogs(device.page, world, pageDoc, before);
    await device.context.setOffline(true);
    await page.waitForTimeout(500);

    // B11-fix ruling 17 (E4): no Drive request starts during the contact, also when asked to sync.
    const mark = world.drive.requests.length;
    await syncNow(page);
    await page.waitForTimeout(3_000);
    expect(world.drive.requests.slice(mark).map((request) => request.route)).toEqual([]);
    expect(await strokeCount(page)).toBe(0);
    expect(await contactCount(page)).toBe(1);

    // The lift commits this iPad's own stroke; then the pull downloads the other iPad's log and applies it.
    await liftPen(viewport, 300, 260);
    await expect.poll(() => contactCount(page)).toBe(0);
    await expect
      .poll(
        async () => {
          await syncNow(page);
          return strokeCount(page);
        },
        { timeout: 30_000, intervals: [500, 1_000, 2_000], message: 'both strokes on this iPad' },
      )
      .toBe(2);
    expect(
      world.drive.requests
        .slice(mark)
        .some(
          (request) =>
            request.route === 'getMedia' && request.fileId !== null && pushed.has(request.fileId),
        ),
    ).toBe(true);

    await device.context.setOffline(false);
    await syncUntilSynced(page);
    await expect
      .poll(
        async () => {
          await syncNow(device.page);
          return strokeCount(device.page);
        },
        {
          timeout: 30_000,
          intervals: [500, 1_000, 2_000],
          message: 'both strokes on the other iPad',
        },
      )
      .toBe(2);
    expect(await sortedStrokeIds(device.page)).toEqual(await sortedStrokeIds(page));
    expect(device.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });

  test('[SYNC-2] the leader tab closes with a stroke Drive refused; the other tab takes the lead and pushes it, and the second iPad pulls it', async ({
    browser,
    context,
    page,
    baseURL,
    errorGuard,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    errorGuard.allowConsoleError(DRIVE_503);
    const world = await signedInWorld(page, context, baseURL);
    const seeded = await seedNotebook(page, 'Handed over');
    const pageDoc = `pg:${seeded.pageIds[0] ?? ''}`;
    await syncUntilSynced(page);
    await openInEditor(page, seeded.notebookId);
    expect(await isSyncLeader(page)).toBe(true);

    const follower = await context.newPage();
    await skipFirstRun(follower);
    await openLibrary(follower);
    expect(await isSyncLeader(follower)).toBe(false);

    const before = logIds(world, pageDoc);
    const mark = world.drive.requests.length;
    world.drive.injectFault({ route: DRIVE_WRITE_ROUTES, fault: 'error503', times: Infinity });
    await drawPenStroke(page, page.locator('.viewport'), STROKE_1);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');
    await syncNow(page);
    await expect
      .poll(
        () => world.drive.requests.slice(mark).some((request) => request.fault === 'error503'),
        { message: 'the leader tried to push and Drive refused' },
      )
      .toBe(true);
    expect(logIds(world, pageDoc)).toEqual(before);

    // The leader goes away with the stroke unpushed; its Web Lock (`nen-sync`) passes to the other tab.
    await closeTab(page);
    world.drive.clearFaults();
    await expect.poll(() => isSyncLeader(follower), { timeout: 15_000 }).toBe(true);
    await syncUntilNewLogs(follower, world, pageDoc, before);

    const device = await secondIpad(browser, world, 'Handed over');
    await openInEditor(device.page, seeded.notebookId);
    await expect
      .poll(
        async () => {
          await syncNow(device.page);
          return strokeCount(device.page);
        },
        {
          timeout: 30_000,
          intervals: [500, 1_000, 2_000],
          message: 'the stroke on the other iPad',
        },
      )
      .toBe(1);
    expect(device.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
    await follower.close();
  });

  test('[SYNC-2] offline and back through IndexedDB and Drive faults: ink written offline stays on this iPad, reaches Drive once online, and the other iPad gets exactly those strokes', async ({
    browser,
    context,
    page,
    baseURL,
    errorGuard,
  }, testInfo) => {
    q3ProjectsOnly(testInfo);
    // A request in flight when the network drops fails in the console, and so does each refused upload.
    errorGuard.allowConsoleError(EXPECTED_OFFLINE_ERRORS);
    errorGuard.allowConsoleError(DRIVE_503);
    const world = await signedInWorld(page, context, baseURL);
    const seeded = await seedNotebook(page, 'Written offline');
    const pageDoc = `pg:${seeded.pageIds[0] ?? ''}`;
    await syncUntilSynced(page);
    await openInEditor(page, seeded.notebookId);
    const before = world.docFiles(ACCOUNT_A, pageDoc).length;

    await context.setOffline(true);
    await expectSyncState(page, 'offline');
    const viewport = page.locator('.viewport');
    await drawPenStroke(page, viewport, STROKE_1);
    await expect.poll(() => strokeCount(page)).toBe(1);
    await expect.poll(() => saveStatus(page)).toBe('saved');
    // Quota twice: the first clears the disposable stores, the second retries with backoff (storage.full).
    await failWrites(page, 'QuotaExceededError', 2);
    await drawPenStroke(page, viewport, STROKE_3);
    await expect.poll(() => strokeCount(page)).toBe(2);
    await expect.poll(() => saveStatus(page), { timeout: 15_000 }).toBe('saved');
    expect((await syncView(page)).status.pendingChanges).toBeGreaterThan(0);
    expect(world.docFiles(ACCOUNT_A, pageDoc)).toHaveLength(before);

    // Back online, Drive refuses the first two uploads; the engine retries until both strokes are on Drive.
    world.drive.injectFault({ route: DRIVE_WRITE_ROUTES, fault: 'error503', times: 2 });
    await context.setOffline(false);
    await syncUntilSynced(page, 60_000);
    expect(world.docFiles(ACCOUNT_A, pageDoc).length).toBeGreaterThan(before);

    await page.reload();
    await waitForEditor(page);
    await expect.poll(() => strokeCount(page), { timeout: 15_000 }).toBe(2);

    const device = await secondIpad(browser, world, 'Written offline');
    await openInEditor(device.page, seeded.notebookId);
    await expect
      .poll(
        async () => {
          await syncNow(device.page);
          return strokeCount(device.page);
        },
        {
          timeout: 30_000,
          intervals: [500, 1_000, 2_000],
          message: 'both strokes on the other iPad',
        },
      )
      .toBe(2);
    expect(await sortedStrokeIds(device.page)).toEqual(await sortedStrokeIds(page));
    expect(device.errors()).toEqual([]);
    expect(world.escaped).toEqual([]);
  });
});
