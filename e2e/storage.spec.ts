import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface BrowserStorageHooks {
  reset(dbName?: string): Promise<void>;
  open(pageId?: string, options?: { readonly dbName?: string }): Promise<void>;
  addStroke(strokeId: string, bytes?: readonly number[]): Promise<void>;
  strokeIds(): Promise<string[]>;
  flush(): Promise<void>;
  status(): 'saved' | 'saving' | 'error';
  opCount(pageId?: string): Promise<number>;
  putBlob(data: readonly number[], mime?: string): Promise<string>;
  getBlob(sha256: string): Promise<number[] | null>;
  undo(): boolean;
  redo(): boolean;
  failNextTx(errorName: string | null, count?: number): void;
  simulateRemote(strokeId: string, bytes?: readonly number[]): Promise<void>;
}

interface BrowserGlobalWithHooks {
  readonly indexedDB?: unknown;
  readonly BroadcastChannel?: unknown;
  readonly __nen?: {
    readonly storage?: BrowserStorageHooks;
  };
}

async function openHarness(page: Page): Promise<{
  readonly hasIndexedDb: boolean;
  readonly hasBroadcastChannel: boolean;
}> {
  await page.goto('./harness.html');
  await waitForAppReady(page);
  return page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobalWithHooks;
    return {
      hasIndexedDb: typeof g.indexedDB !== 'undefined' && g.indexedDB !== null,
      hasBroadcastChannel: typeof g.BroadcastChannel === 'function',
    };
  });
}

test('[SYNC-1] strokes and a blob survive a reload', async ({ page }, testInfo) => {
  const caps = await openHarness(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  const dbName = `nen-reload-${testInfo.project.name}-${String(Date.now())}`;
  const blobPayload = [137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4];

  const blobHash = await page.evaluate(
    async ({ db, bytes }) => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage hooks');
      await storage.reset(db);
      await storage.open('page-reload', { dbName: db });
      await storage.addStroke('stroke-alpha', [10, 20, 30]);
      await storage.addStroke('stroke-beta', [40, 50, 60]);
      const hash = await storage.putBlob(bytes, 'image/png');
      await storage.flush();
      return hash;
    },
    { db: dbName, bytes: blobPayload },
  );

  expect(blobHash).toMatch(/^[0-9a-f]{64}$/);

  await page.reload();
  await waitForAppReady(page);

  const afterReload = await page.evaluate(
    async ({ db, hash }) => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage hooks');
      await storage.open('page-reload', { dbName: db });
      return {
        strokes: await storage.strokeIds(),
        blobBytes: await storage.getBlob(hash),
        status: storage.status(),
      };
    },
    { db: dbName, hash: blobHash },
  );

  expect(afterReload.status).toBe('saved');
  expect(afterReload.strokes).toEqual(['stroke-alpha', 'stroke-beta']);
  expect(afterReload.blobBytes).toEqual(blobPayload);
});

test('[SYNC-1] two pages of one context converge and store each stroke once', async ({
  context,
}, testInfo) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  try {
    const capsA = await openHarness(pageA);
    await openHarness(pageB);
    test.skip(!capsA.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);
    test.skip(
      !capsA.hasBroadcastChannel,
      `BroadcastChannel is unavailable in ${testInfo.project.name}`,
    );

    const dbName = `nen-converge-${testInfo.project.name}-${String(Date.now())}`;

    await pageA.evaluate(async (db) => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage on pageA');
      await storage.reset(db);
      await storage.open('page-shared', { dbName: db });
    }, dbName);

    await pageB.evaluate(async (db) => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage on pageB');
      await storage.open('page-shared', { dbName: db });
    }, dbName);

    // Page A commits one stroke; Page B commits one stroke
    await pageA.evaluate(async () => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage on pageA');
      await storage.addStroke('stroke-from-tab-a', [11, 12]);
      await storage.flush();
    });

    await pageB.evaluate(async () => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      if (!storage) throw new Error('Missing __nen.storage on pageB');
      await storage.addStroke('stroke-from-tab-b', [21, 22]);
      await storage.flush();
    });

    await expect
      .poll(async () =>
        pageA.evaluate(async () => {
          const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
          return storage ? storage.strokeIds() : [];
        }),
      )
      .toEqual(['stroke-from-tab-a', 'stroke-from-tab-b']);

    await expect
      .poll(async () =>
        pageB.evaluate(async () => {
          const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
          return storage ? storage.strokeIds() : [];
        }),
      )
      .toEqual(['stroke-from-tab-a', 'stroke-from-tab-b']);

    // Each stroke was committed to `ops` ONCE (not re-persisted by the receiving tab!)
    const totalOps = await pageA.evaluate(async () => {
      const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
      return storage ? storage.opCount('page-shared') : -1;
    });
    expect(totalOps).toBe(2);
  } finally {
    await pageA.close();
    await pageB.close();
  }
});

test('[SYNC-1] injected UnknownError escalates status to error after 2 s and recovers with nothing lost', async ({
  page,
  errorGuard,
}, testInfo) => {
  const caps = await openHarness(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  errorGuard.allowConsoleError(/UnknownError/i);

  const dbName = `nen-fault-${testInfo.project.name}-${String(Date.now())}`;

  await page.evaluate(async (db) => {
    const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
    if (!storage) throw new Error('Missing __nen.storage');
    await storage.reset(db);
    await storage.open('page-fault', { dbName: db });
    // Arm enough transient readwrite failures to span > 2s, then clear after observing 'error'
    storage.failNextTx('UnknownError', 50);
    await storage.addStroke('stroke-resilient-1', [7, 8, 9]);
  }, dbName);

  // Status starts as 'saving', then escalates to 'error' after 2,000 ms
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
          return storage?.status() ?? 'saved';
        }),
      { timeout: 8_000 },
    )
    .toBe('error');

  // Clear fault injection and await recovery via flush()
  const recovered = await page.evaluate(async () => {
    const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
    if (!storage) throw new Error('Missing __nen.storage');
    storage.failNextTx(null, 0);
    await storage.flush();
    return {
      status: storage.status(),
      strokes: await storage.strokeIds(),
    };
  });

  expect(recovered.status).toBe('saved');
  expect(recovered.strokes).toEqual(['stroke-resilient-1']);

  // Reload to prove the recovered stroke is durable on disk
  await page.reload();
  await waitForAppReady(page);
  const postReloadStrokes = await page.evaluate(async (db) => {
    const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
    if (!storage) throw new Error('Missing __nen.storage');
    await storage.open('page-fault', { dbName: db });
    return storage.strokeIds();
  }, dbName);
  expect(postReloadStrokes).toEqual(['stroke-resilient-1']);
});

test('[HIST-1] undo and redo revert local strokes without reverting a simulated remote stroke', async ({
  page,
}, testInfo) => {
  const caps = await openHarness(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  const dbName = `nen-hist-${testInfo.project.name}-${String(Date.now())}`;

  const result = await page.evaluate(async (db) => {
    const storage = (globalThis as unknown as BrowserGlobalWithHooks).__nen?.storage;
    if (!storage) throw new Error('Missing __nen.storage');
    await storage.reset(db);
    await storage.open('page-hist', { dbName: db });

    await storage.addStroke('local-1', [1]);
    await storage.simulateRemote('remote-keep', [99]);
    await storage.addStroke('local-2', [2]);
    await storage.flush();

    const initial = await storage.strokeIds();

    const undid2 = storage.undo();
    const afterUndo2 = await storage.strokeIds();

    const undid1 = storage.undo();
    const afterUndo1 = await storage.strokeIds();

    const undidExtra = storage.undo();

    const redid1 = storage.redo();
    const afterRedo1 = await storage.strokeIds();

    const redid2 = storage.redo();
    const afterRedo2 = await storage.strokeIds();
    await storage.flush();

    return {
      initial,
      undid2,
      afterUndo2,
      undid1,
      afterUndo1,
      undidExtra,
      redid1,
      afterRedo1,
      redid2,
      afterRedo2,
    };
  }, dbName);

  expect(result.initial).toEqual(['local-1', 'local-2', 'remote-keep']);
  expect(result.undid2).toBe(true);
  expect(result.afterUndo2).toEqual(['local-1', 'remote-keep']);
  expect(result.undid1).toBe(true);
  expect(result.afterUndo1).toEqual(['remote-keep']);
  expect(result.undidExtra).toBe(false);
  expect(result.redid1).toBe(true);
  expect(result.afterRedo1).toEqual(['local-1', 'remote-keep']);
  expect(result.redid2).toBe(true);
  expect(result.afterRedo2).toEqual(['local-1', 'local-2', 'remote-keep']);
});
