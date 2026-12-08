import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { expectNoAxeViolations } from './support/axe.ts';
import { waitForAnimations } from './support/settle.ts';
import { setColorScheme } from './support/media.ts';
import { shot } from './support/shot.ts';
import { expect, test, waitForAppReady, type Page } from './support/test.ts';

interface ServicesSnapshotPage {
  readonly pageId: string;
  readonly strokeIds: readonly string[];
}

interface ServicesSnapshotNotebook {
  readonly notebookId: string;
  readonly title: string;
  readonly pages: readonly ServicesSnapshotPage[];
}

interface ServicesSnapshot {
  readonly notebooks: readonly ServicesSnapshotNotebook[];
}

interface SeedNotebookResult {
  readonly notebookId: string;
  readonly pageIds: readonly string[];
  readonly strokeIdsByPage: Readonly<Record<string, readonly string[]>>;
}

interface BrowserServicesHooks {
  readonly services: { dispose(): Promise<void> };
  seedNotebook(input: {
    readonly pages: number;
    readonly strokesPerPage: number;
    readonly title?: string;
    readonly retain?: boolean;
    readonly notebookId?: string;
    readonly pageId?: string;
  }): Promise<SeedNotebookResult>;
  snapshot(): Promise<ServicesSnapshot>;
  failNextTx(name: string, count?: number, options?: { readonly includeReads?: boolean }): void;
  clearFaults(): void;
  persistence(): Promise<{ readonly granted: boolean; readonly at: number } | null>;
  readonly problems: readonly { readonly code: string }[];
}

interface BrowserIdbRequest {
  readonly result: { close(): void };
  readonly error: unknown;
  addEventListener(type: string, cb: () => void): void;
}

interface BrowserIdbFactory {
  open(name: string, version?: number): BrowserIdbRequest;
}

interface BrowserGlobal {
  readonly indexedDB?: BrowserIdbFactory | null;
  readonly BroadcastChannel?: unknown;
  readonly __nen?: {
    readonly services?: BrowserServicesHooks;
  };
}

async function switchColorScheme(page: Page, scheme: 'light' | 'dark'): Promise<void> {
  await setColorScheme(page, scheme);
  await page.evaluate(async () => {
    const g = globalThis as unknown as {
      readonly document?: {
        getAnimations?: () => readonly { readonly finished: Promise<unknown> }[];
      };
      readonly requestAnimationFrame?: (cb: () => void) => void;
    };
    const waitTwoFrames = (): Promise<void> =>
      new Promise<void>((resolve) => {
        if (g.requestAnimationFrame) {
          g.requestAnimationFrame(() => {
            if (g.requestAnimationFrame) {
              g.requestAnimationFrame(() => {
                resolve();
              });
            } else {
              resolve();
            }
          });
        } else {
          resolve();
        }
      });

    // Wait one frame for style recalc to spawn CSSTransitions, then await their completion.
    await waitTwoFrames();
    const anims = g.document?.getAnimations?.() ?? [];
    if (anims.length > 0) {
      await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
      await waitTwoFrames();
    }
  });
}

async function openRealApp(page: Page): Promise<{
  readonly hasIndexedDb: boolean;
  readonly hasBroadcastChannel: boolean;
}> {
  await page.goto('./#/');
  await waitForAppReady(page);
  return page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobal;
    return {
      hasIndexedDb: typeof g.indexedDB !== 'undefined' && g.indexedDB !== null,
      hasBroadcastChannel: typeof g.BroadcastChannel === 'function',
    };
  });
}

test('[SYNC-1] seedNotebook persists across reload with an identical snapshot', async ({
  page,
}, testInfo) => {
  const caps = await openRealApp(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  const before = await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    await hooks.seedNotebook({
      pages: 2,
      strokesPerPage: 3,
      title: 'Reload Durability Check',
    });
    return hooks.snapshot();
  });

  expect(before.notebooks).toHaveLength(1);
  expect(before.notebooks[0]?.pages).toHaveLength(2);
  expect(before.notebooks[0]?.pages[0]?.strokeIds).toHaveLength(3);
  expect(before.notebooks[0]?.pages[1]?.strokeIds).toHaveLength(3);

  await page.reload();
  await waitForAppReady(page);

  const after = await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services after reload');
    return hooks.snapshot();
  });

  expect(after).toEqual(before);
});

test('[SYNC-1] two tabs of one context converge on strokes written in either tab', async ({
  context,
}, testInfo) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  try {
    const capsA = await openRealApp(pageA);
    await openRealApp(pageB);
    test.skip(!capsA.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);
    test.skip(
      !capsA.hasBroadcastChannel,
      `BroadcastChannel is unavailable in ${testInfo.project.name}`,
    );

    const seededA = await pageA.evaluate(async () => {
      const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
      if (!hooks) throw new Error('Missing window.__nen.services on pageA');
      return hooks.seedNotebook({
        pages: 1,
        strokesPerPage: 1,
        title: 'Shared Lecture',
        retain: true,
      });
    });

    const targetPageId = seededA.pageIds[0] ?? '';
    const strokeA = seededA.strokeIdsByPage[targetPageId]?.[0] ?? '';
    expect(targetPageId.length).toBeGreaterThan(0);
    expect(strokeA.length).toBeGreaterThan(0);

    // Wait for pageB's live `lib` doc to receive the notebook via `nen-docs`
    await expect
      .poll(async () =>
        pageB.evaluate(async () => {
          const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
          const snap = await hooks?.snapshot();
          return snap?.notebooks.length ?? 0;
        }),
      )
      .toBe(1);

    // Write a second stroke onto the same page from pageB
    const seededB = await pageB.evaluate(
      async ({ notebookId, pageId }) => {
        const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
        if (!hooks) throw new Error('Missing window.__nen.services on pageB');
        return hooks.seedNotebook({
          notebookId,
          pageId,
          pages: 0,
          strokesPerPage: 1,
          retain: true,
        });
      },
      { notebookId: seededA.notebookId, pageId: targetPageId },
    );
    const strokeB = seededB.strokeIdsByPage[targetPageId]?.[0] ?? '';
    expect(strokeB.length).toBeGreaterThan(0);

    const expectedStrokes = [strokeA, strokeB].sort();

    await expect
      .poll(async () =>
        pageA.evaluate(async () => {
          const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
          const snap = await hooks?.snapshot();
          return [...(snap?.notebooks[0]?.pages[0]?.strokeIds ?? [])].sort();
        }),
      )
      .toEqual(expectedStrokes);

    await expect
      .poll(async () =>
        pageB.evaluate(async () => {
          const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
          const snap = await hooks?.snapshot();
          return [...(snap?.notebooks[0]?.pages[0]?.strokeIds ?? [])].sort();
        }),
      )
      .toEqual(expectedStrokes);
  } finally {
    await pageA.close();
    await pageB.close();
  }
});

test('[SYNC-1] persistence() record is written after window.__nen.ready', async ({
  page,
}, testInfo) => {
  await page.goto('./#/');
  await waitForAppReady(page);
  const { caps, readyMs } = await page.evaluate(() => {
    const g = globalThis as unknown as BrowserGlobal & {
      readonly performance: { now(): number };
    };
    return {
      caps: {
        hasIndexedDb: typeof g.indexedDB !== 'undefined' && g.indexedDB !== null,
        hasBroadcastChannel: typeof g.BroadcastChannel === 'function',
      },
      readyMs: Math.round(g.performance.now()),
    };
  });
  testInfo.annotations.push({ type: 'readyMs', description: String(readyMs) });
  process.stdout.write(`[B2w-perf] ${testInfo.project.name} readyMs=${String(readyMs)}\n`);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
        return hooks ? await hooks.persistence() : null;
      }),
    )
    .toEqual({
      granted: expect.any(Boolean),
      at: expect.any(Number),
    });
});

test('[APP-1][SYNC-1] another-tab banner with Reload shows when a second page upgrades notenoughnotes without auto-reloading', async ({
  context,
}, testInfo) => {
  const page1 = await context.newPage();
  const page2 = await context.newPage();

  try {
    await setColorScheme(page1, 'light');
    const caps = await openRealApp(page1);
    test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

    let navigationsAfterReady = 0;
    page1.on('framenavigated', (frame) => {
      if (frame === page1.mainFrame()) {
        navigationsAfterReady += 1;
      }
    });

    await openRealApp(page2);
    await page2.evaluate(async () => {
      // Close page2's v1 connection first so its v2 open triggers versionchange cleanly on page1
      const hooks2 = (globalThis as unknown as BrowserGlobal).__nen?.services;
      await hooks2?.services.dispose();

      await new Promise<void>((resolve, reject) => {
        const g = globalThis as unknown as BrowserGlobal;
        if (!g.indexedDB) {
          reject(new Error('Missing indexedDB'));
          return;
        }
        const req = g.indexedDB.open('notenoughnotes', 2);
        req.addEventListener('success', () => {
          req.result.close();
          resolve();
        });
        req.addEventListener('error', () => {
          reject(new Error('v2 open failed'));
        });
      });
    });

    const banner = page1.locator('[data-safety-banner="anotherTab"]');
    await expect(banner).toBeVisible({ timeout: 10_000 });
    await expect(banner).toContainText('NotEnoughNotes was updated in another tab');
    await expect(banner.getByRole('button', { name: 'Reload' })).toBeVisible();
    expect(navigationsAfterReady).toBe(0);

    await waitForAnimations(page1); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page1);
    await shot(page1, testInfo, 'another-tab-light');

    await switchColorScheme(page1, 'dark');
    await waitForAnimations(page1); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(page1);
    await shot(page1, testInfo, 'another-tab-dark');
  } finally {
    await page1.close();
    await page2.close();
  }
});

test('[SYNC-1] failNextTx escalates to Can’t save after 2 s, Export downloads a .nen from memory, and clearFaults recovers across reload', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  const caps = await openRealApp(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  const seeded = await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    hooks.failNextTx('UnknownError', 10_000);
    return hooks.seedNotebook({
      pages: 1,
      strokesPerPage: 3,
      title: 'Memory Export Rescue',
      retain: true,
    });
  });

  const alertBanner = page.getByRole('alert');
  await expect(alertBanner).toBeVisible({ timeout: 10_000 });
  await expect(alertBanner).toContainText("Changes aren't saving to this iPad");
  await expect(alertBanner.getByRole('button', { name: 'Export notebook' })).toBeVisible();
  await expect(alertBanner.getByRole('button', { name: 'Retry' })).toBeVisible();

  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'cant-save-light');

  await switchColorScheme(page, 'dark');
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'cant-save-dark');
  await switchColorScheme(page, 'light');

  // Click Export notebook and verify the downloaded `.nen` ZIP contains the unsaved strokes
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    alertBanner.getByRole('button', { name: 'Export notebook' }).click(),
  ]);
  // Linux WebKit replaces spaces in the browser-provided download filename with underscores.
  const filename = download.suggestedFilename();
  const expectedFilename = 'Memory Export Rescue.nen';
  if (testInfo.project.use.browserName === 'webkit') {
    expect([expectedFilename, 'Memory_Export_Rescue.nen']).toContain(filename);
  } else {
    expect(filename).toBe(expectedFilename);
  }
  const downloadPath = await download.path();
  expect(downloadPath).toBeTruthy();
  if (downloadPath) {
    const zipBytes = new Uint8Array(fs.readFileSync(downloadPath));
    const unzipped = unzipSync(zipBytes);
    expect(unzipped['manifest.json']).toBeDefined();
    const manifest = JSON.parse(new TextDecoder().decode(unzipped['manifest.json'])) as {
      readonly format: string;
      readonly version: number;
      readonly docs: readonly { readonly docId: string }[];
    };
    expect(manifest.format).toBe('nen');
    expect(manifest.version).toBe(1);
    const targetPageId = seeded.pageIds[0] ?? '';
    expect(manifest.docs.some((d) => d.docId === `pg:${targetPageId}`)).toBe(true);
  }

  // Clear faults and click Retry -> banner clears -> reload preserves every stroke
  await page.evaluate(() => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    hooks?.clearFaults();
  });
  // The banner re-renders while the cleared fault is retried, so a click can land on a Retry button that is
  // being replaced (WebKit under load). Repeat click + effect until the banner is gone.
  await expect(async () => {
    // Once Retry has landed the banner is removed (maybe slowly): do not click again, just assert the effect.
    if ((await alertBanner.count()) > 0) {
      await alertBanner.getByRole('button', { name: 'Retry' }).click({ timeout: 3_000 });
    }
    await expect(alertBanner).toHaveCount(0, { timeout: 10_000 }); // slow clear under load
  }).toPass({ timeout: 15_000 });

  await page.reload();
  await waitForAppReady(page);

  const afterReload = await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    return hooks.snapshot();
  });

  const targetPageId = seeded.pageIds[0] ?? '';
  const expectedStrokeIds = [...(seeded.strokeIdsByPage[targetPageId] ?? [])].sort();
  expect(afterReload.notebooks).toHaveLength(1);
  expect([...(afterReload.notebooks[0]?.pages[0]?.strokeIds ?? [])].sort()).toEqual(
    expectedStrokeIds,
  );
});

test('[SYNC-1][APP-1] Storage full sheet opens from real QuotaExceededError and passes axe in light and dark', async ({
  page,
}, testInfo) => {
  await setColorScheme(page, 'light');
  const caps = await openRealApp(page);
  test.skip(!caps.hasIndexedDb, `IndexedDB is unavailable in ${testInfo.project.name}`);

  await page.evaluate(async () => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    if (!hooks) throw new Error('Missing window.__nen.services');
    // Seed one notebook first so Export notebook is available on StorageFullSheet
    await hooks.seedNotebook({ pages: 1, strokesPerPage: 1, title: 'Quota Sheet Note' });
    hooks.failNextTx('QuotaExceededError', 100);
    await hooks.seedNotebook({ pages: 1, strokesPerPage: 1, title: 'Over Quota', retain: true });
  });

  const sheet = page.getByRole('dialog', { name: 'iPad storage is full' });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(sheet.getByRole('button', { name: 'Export notebook' })).toBeVisible();

  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'storage-full-light');

  await switchColorScheme(page, 'dark');
  await waitForAnimations(page); // axe samples steady-state colours, not mid-transition
  await expectNoAxeViolations(page);
  await shot(page, testInfo, 'storage-full-dark');

  // Clear faults before teardown so background retry settles cleanly
  await page.evaluate(() => {
    const hooks = (globalThis as unknown as BrowserGlobal).__nen?.services;
    hooks?.clearFaults();
  });
});

test('[APP-1][SYNC-1] boot failure screens (missing IndexedDB and VersionError) render Reload and pass axe in light and dark', async ({
  context,
}, testInfo) => {
  // 1. Missing IndexedDB -> storageUnavailable screen in light and dark
  const pageNoIdb = await context.newPage();
  try {
    await pageNoIdb.addInitScript(() => {
      Object.defineProperty(globalThis, 'indexedDB', {
        configurable: true,
        get: () => undefined,
      });
    });

    await setColorScheme(pageNoIdb, 'light');
    await pageNoIdb.goto('./#/');
    await waitForAppReady(pageNoIdb);

    await expect(
      pageNoIdb.getByRole('heading', {
        level: 1,
        name: "NotEnoughNotes can't open local storage",
      }),
    ).toBeVisible();
    await expect(pageNoIdb.getByRole('button', { name: 'Reload' })).toBeVisible();
    await waitForAnimations(pageNoIdb); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(pageNoIdb);
    await shot(pageNoIdb, testInfo, 'boot-failure-light');

    await switchColorScheme(pageNoIdb, 'dark');
    await waitForAnimations(pageNoIdb); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(pageNoIdb);
    await shot(pageNoIdb, testInfo, 'boot-failure-dark');
  } finally {
    await pageNoIdb.close();
  }

  // 2. VersionError at boot -> anotherTab screen in light and dark
  const pageVer = await context.newPage();
  try {
    await pageVer.addInitScript(() => {
      const g = globalThis as unknown as {
        indexedDB: BrowserIdbFactory;
        __nenVersionErrorInstalled?: boolean;
      };
      g.__nenVersionErrorInstalled = true;
      const origOpen = g.indexedDB.open.bind(g.indexedDB);
      g.indexedDB.open = (name: string, version?: number): BrowserIdbRequest => {
        if (name === 'notenoughnotes') {
          const err = new Error('Simulated newer DB version');
          err.name = 'VersionError';
          throw err;
        }
        return version !== undefined ? origOpen(name, version) : origOpen(name);
      };
    });

    await setColorScheme(pageVer, 'light');
    // WebKit sometimes loads the first navigation of a fresh page without running the init script (the failure
    // snapshot showed the normal Library). Navigate again until the override is confirmed installed; once it is,
    // the VersionError screen below must appear, so a real app failure still fails the test.
    await expect
      .poll(
        async () => {
          await pageVer.goto('./#/');
          return pageVer.evaluate(() =>
            Boolean(
              (globalThis as unknown as { __nenVersionErrorInstalled?: boolean })
                .__nenVersionErrorInstalled,
            ),
          );
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    await waitForAppReady(pageVer);

    await expect(
      pageVer.getByRole('heading', {
        level: 1,
        name: 'NotEnoughNotes was updated in another tab',
      }),
    ).toBeVisible();
    await expect(pageVer.getByRole('button', { name: 'Reload' })).toBeVisible();
    await waitForAnimations(pageVer); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(pageVer);

    await switchColorScheme(pageVer, 'dark');
    await waitForAnimations(pageVer); // axe samples steady-state colours, not mid-transition
    await expectNoAxeViolations(pageVer);
  } finally {
    await pageVer.close();
  }
});
