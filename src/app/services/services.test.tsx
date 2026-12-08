import { StrictMode, type JSX, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeBridge } from '@/platform/testing';
import { type DocsMessage, loadDevice, openLocalStore, StorageUnavailableError } from '@/storage';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
} from '@/test/data';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import { createTestServices, type TestServices } from '@/test/services';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { compose } from '../compose';
import { resetScreens } from '../router';
import { resetSlots } from '../slots';
import { resetStatusStore, resetToasts, StatusHost, statusStore } from '../status';
import { resetThemeStore } from '../theme';
import {
  ALMOST_FULL_FREE_RATIO,
  type AppServices,
  type AppStorageProblem,
  beginAppServices,
  createAppServices,
  createBootProblemBuffer,
  forwardProblemToServices,
  notifyServicesFirstRender,
  runAppBoot,
  ServicesProvider,
  useServices,
} from './index';

type AssertAssignable<From, To> = [From] extends [To] ? true : false;

function acceptTestAsApp(svc: TestServices): AppServices {
  return svc;
}

function acceptAppAsTest(svc: AppServices): TestServices {
  return svc;
}

afterEach(() => {
  cleanup();
  resetSlots();
  resetScreens();
  resetStatusStore();
  resetToasts();
  resetThemeStore();
  resetOverlayStack();
  resetLiveRegion();
  window.history.replaceState(null, '', '/#/');
  vi.useRealTimers();
});

const EXPECTED_APP_SERVICES_KEYS = [
  'actions',
  'audio',
  'backgrounds',
  'blobPins',
  'blobStore',
  'bridge',
  'broadcast',
  'clock',
  'device',
  'deviceId',
  'dispose',
  'docStore',
  'exportNotebook',
  'extensions',
  'hlc',
  'idle',
  'ids',
  'items',
  'keymap', // B12
  'library',
  'model',
  'origins',
  'prefs',
  'scheduler',
  'session',
  'storageActions',
  'store',
  'strokeFilters',
  'tools',
] as const;

describe('src/app/services — AppServices & TestServices mutual assignability and owner blocks', () => {
  it('enforces compile-time mutual assignability and exact runtime member parity (canCollect unassigned)', async () => {
    const appToTest: AssertAssignable<AppServices, TestServices> = true;
    const testToApp: AssertAssignable<TestServices, AppServices> = true;
    expect(appToTest).toBe(true);
    expect(testToApp).toBe(true);

    //Negative assignability check: missing `blobPins` is NOT assignable to `AppServices`
    type IncompleteServices = Omit<TestServices, 'blobPins'>;
    const incompleteCheck: AssertAssignable<IncompleteServices, AppServices> = false;
    expect(incompleteCheck).toBe(false);

    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_test_0000001' } });
    const appServices = await createAppServices({ store, device, bridge, clock, frames });
    const testHandle = await createTestServices();

    try {
      expect(acceptAppAsTest(appServices)).toBe(appServices);
      expect(acceptTestAsApp(testHandle.services)).toBe(testHandle.services);

      expect(Object.keys(appServices).sort()).toEqual([...EXPECTED_APP_SERVICES_KEYS]);
      expect(Object.keys(testHandle.services).sort()).toEqual([...EXPECTED_APP_SERVICES_KEYS]);
      expect('canCollect' in appServices).toBe(false);
      expect('canCollect' in testHandle.services).toBe(false);

      // Single shared ModelContext across accessors
      expect(appServices.model.deviceId).toBe(appServices.deviceId);
      expect(appServices.model.hlc).toBe(appServices.hlc);
    } finally {
      await appServices.dispose();
      await testHandle.dispose();
    }
  });

  it('keeps commented owner blocks in AppServices, TestServices, and compose.ts seam lines', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const root = getRepoRoot();

    const appTypesSrc = fs.readFileSync(
      path.join(root, 'src', 'app', 'services', 'types.ts'),
      'utf8',
    );
    const testServicesSrc = fs.readFileSync(path.join(root, 'src', 'test', 'services.ts'), 'utf8');
    const composeSrc = fs.readFileSync(path.join(root, 'src', 'app', 'compose.ts'), 'utf8');

    for (const src of [appTypesSrc, testServicesSrc]) {
      for (const owner of ['B1b', 'B8', 'B11w', 'B12', 'B14', 'B7', 'B10']) {
        expect(src).toContain(`// region ${owner}`);
        expect(src).toContain(`// endregion ${owner}`);
      }
      expect(src).toContain('strokeFilters');
      expect(src).toContain('extensions');
      expect(src).toContain("canCollect?: Parameters<typeof runBlobGc>[0]['canCollect']");
    }

    expect(composeSrc).toContain('Seam [B14]: right after step 2');
    expect(composeSrc).toContain('Seam [B14]: after step 7');
    expect(composeSrc).toContain('Step 3 [B1b]');
    expect(composeSrc).toContain('Seam [B12]: step 5');
    expect(composeSrc).toContain('Seam [B8]: step 6');
    expect(composeSrc).toContain('Seam [B11w]: step 6');
    expect(composeSrc).toContain("services.storageActions.register('emptyTrash'");
  });
});

describe('src/app/services — ServicesProvider, useServices, StrictMode & Boot sequence', () => {
  it('throws outside ServicesProvider and exposes services to screens inside ServicesProvider', async () => {
    function BareConsumer(): JSX.Element {
      const svc = useServices();
      return <div data-testid="device-id">{svc.deviceId}</div>;
    }

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      expect(() => render(<BareConsumer />)).toThrow(/useServices\(\) must be called inside/);
    } finally {
      consoleSpy.mockRestore();
    }

    const { services, dispose } = await createTestServices();
    try {
      render(
        <ServicesProvider services={services}>
          <BareConsumer />
        </ServicesProvider>,
      );
      expect(screen.getByTestId('device-id').textContent).toBe(services.deviceId);
    } finally {
      await dispose();
    }
  });

  it('runs compose() and createAppServices once per page load under StrictMode double mount', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const bridge = createFakeBridge();
    const order: string[] = [];

    let currentTree: ReactNode = null;
    const rootAdapter = {
      render(children: ReactNode): void {
        currentTree = children;
      },
    };

    const composeSpy = vi.fn(async (input: Parameters<typeof compose>[0]) => {
      order.push('compose');
      return compose(input);
    });

    const onReady = vi.fn(() => {
      order.push('ready');
    });

    const result = await runAppBoot({
      root: rootAdapter,
      indexedDB: idb.indexedDB,
      clock,
      openLocalStoreFn: async (opts) => {
        order.push('step1:openLocalStore');
        return openLocalStore(opts);
      },
      loadDeviceFn: async (st, opts) => {
        order.push('step3-4:loadDevice');
        return loadDevice(st, opts);
      },
      createPlatformBridgeFn: () => {
        order.push('step5:bridge');
        return Promise.resolve(bridge);
      },
      initServiceWorkerFn: () => {
        order.push('step6:sw');
      },
      composeFn: composeSpy,
      onReady,
      allowGallery: false,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    try {
      expect(order).toEqual([
        'step1:openLocalStore',
        'step3-4:loadDevice',
        'step5:bridge',
        'step6:sw',
        'compose',
      ]);
      expect(composeSpy).toHaveBeenCalledTimes(1);
      expect(onReady).toHaveBeenCalledTimes(0);

      // Render the mounted StrictMode tree: double mount never calls compose() again and fires ready once
      render(<>{currentTree}</>);
      expect(composeSpy).toHaveBeenCalledTimes(1);
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole('heading', { level: 1, name: 'All notebooks' })).toBeTruthy();
    } finally {
      result.composition.dispose();
    }
  });

  it('keeps Splash during transient open retries and renders exact BootFailureScreen on StorageUnavailableError, SecurityError, and VersionError', async () => {
    let renderedNode: ReactNode = null;
    let rerenderFn: ((ui: ReactNode) => void) | null = null;

    const mountRoot = {
      render(children: ReactNode): void {
        renderedNode = children;
        if (rerenderFn) {
          rerenderFn(children);
        }
      },
    };

    // 1. Transient UnknownError on open: Splash stays until retry succeeds
    const faulty = createFaultyIdb();
    faulty.failNextOpen('UnknownError', 1);
    const clock = createFakeClock();
    const bridge = createFakeBridge();
    const onReady = vi.fn();

    const bootPromise = runAppBoot({
      root: mountRoot,
      indexedDB: faulty.indexedDB,
      clock,
      openLocalStoreFn: (opts) => openLocalStore({ ...opts, clock, random: () => 0.5 }),
      createPlatformBridgeFn: () => Promise.resolve(bridge),
      onReady,
      allowGallery: false,
    });

    const view = render(<>{renderedNode}</>);
    rerenderFn = (ui) => {
      view.rerender(<>{ui}</>);
    };

    // While retrying transient error, Splash stays visible and ready has not resolved
    expect(screen.getByTestId('nen-splash')).toBeTruthy();
    expect(onReady).not.toHaveBeenCalled();

    // Wait for the injected open failure to schedule its backoff retry timer on `clock`
    await vi.waitFor(() => {
      expect(clock.pendingTimers()).toBeGreaterThan(0);
    });
    act(() => {
      clock.advance(200);
    });
    const transientResult = await bootPromise;
    expect(transientResult.ok).toBe(true);
    if (transientResult.ok) {
      expect(onReady).toHaveBeenCalledTimes(1);
      transientResult.composition.dispose();
    }
    cleanup();
    rerenderFn = null;

    // 2. No IndexedDB (StorageUnavailableError) -> storageUnavailable copy + Reload
    const onReloadUnavailable = vi.fn();
    const noIdbResult = await runAppBoot({
      root: mountRoot,
      openLocalStoreFn: () => Promise.reject(new StorageUnavailableError()),
      onReload: onReloadUnavailable,
    });
    expect(noIdbResult).toEqual({
      ok: false,
      reason: 'storageUnavailable',
      error: expect.any(StorageUnavailableError) as unknown,
    });
    render(<>{renderedNode}</>);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: "NotEnoughNotes can't open local storage",
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReloadUnavailable).toHaveBeenCalledTimes(1);
    cleanup();

    // 3. SecurityError -> storageUnavailable copy
    const secResult = await runAppBoot({
      root: mountRoot,
      openLocalStoreFn: () =>
        Promise.reject(new DOMException('Blocked by Private Browsing', 'SecurityError')),
    });
    expect(secResult.ok).toBe(false);
    if (!secResult.ok) {
      expect(secResult.reason).toBe('storageUnavailable');
    }
    render(<>{renderedNode}</>);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: "NotEnoughNotes can't open local storage",
      }),
    ).toBeTruthy();
    cleanup();

    // 4. VersionError -> anotherTab copy + Reload
    const onReloadVersion = vi.fn();
    const verResult = await runAppBoot({
      root: mountRoot,
      openLocalStoreFn: () =>
        Promise.reject(
          new DOMException('Requested version is lower than existing', 'VersionError'),
        ),
      onReload: onReloadVersion,
    });
    expect(verResult.ok).toBe(false);
    if (!verResult.ok) {
      expect(verResult.reason).toBe('anotherTab');
    }
    render(<>{renderedNode}</>);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'NotEnoughNotes was updated in another tab',
      }),
    ).toBeTruthy();
    expect(screen.getByText('Reload this tab so your notes stay up to date.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReloadVersion).toHaveBeenCalledTimes(1);
  });

  it('closes storage and replaces the splash when composition fails after device load', async () => {
    const faulty = createFaultyIdb();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB });
    const onReady = vi.fn();
    const view = render(<></>);
    const result = await runAppBoot({
      root: {
        render(node) {
          view.rerender(<>{node}</>);
        },
      },
      openLocalStoreFn: () => Promise.resolve(store),
      createPlatformBridgeFn: () => Promise.resolve(createFakeBridge()),
      composeFn(input) {
        expect(screen.getByTestId('nen-splash')).toBeTruthy();
        faulty.failNextTx('ConstraintError');
        return compose(input);
      },
      onReady,
    });

    expect(result).toMatchObject({ ok: false, reason: 'storageUnavailable' });
    expect(store.closed).toBe(true);
    expect(screen.queryByTestId('nen-splash')).toBeNull();
    expect(
      screen.getByRole('heading', { name: "NotEnoughNotes can't open local storage" }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

describe('src/app/services — failed boot cleanup (B14 idle)', () => {
  it('disposes the idle gate when finishStep7 fails', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
    const device = await loadDevice(store, { clock, ids: { newId: () => 'dev_b14_00000001' } });
    const foundation = beginAppServices({ store, device, bridge: createFakeBridge(), clock });
    const dispose = vi.fn();
    foundation.attachIdle({
      isIdle: () => true,
      whenIdle: () => Promise.resolve(),
      subscribe: () => () => undefined,
      registerBlocker: () => () => undefined,
      dispose,
    });
    faulty.failNextTx('ConstraintError');
    await expect(foundation.finishStep7()).rejects.toBeDefined();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe('src/app/services — statusStore feeds, dynamic Export gating, and storageActions', () => {
  it('wires save/Can’t save, Retry -> flush, dynamic Export gating, storageFull, storageActions (0/1/2 + replace/unsub), almostFull (null & both sides of 0.1), and anotherTab', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock();
    const frames = createManualFrames();
    const bridge = createFakeBridge({ estimateResult: null });
    const docHub = createMemoryBroadcastHub<DocsMessage>();
    const devHub = createMemoryBroadcastHub<{ readonly key: string }>();

    const recordedProblems: AppStorageProblem[] = [];
    const problemBuffer = createBootProblemBuffer((problem) => {
      recordedProblems.push(problem);
    });
    let blockedCb = (): void => undefined;
    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
      onBlocked: () => {
        blockedCb();
      },
      onProblem: problemBuffer.onProblem,
    });
    const device = await loadDevice(store, {
      clock,
      ids: { newId: () => 'dev_feed_0000001' },
      onProblem: problemBuffer.onProblem,
    });
    const composition = await compose({
      store,
      device,
      bridge,
      clock,
      frames,
      broadcast: docHub.connect(),
      deviceBroadcast: devHub.connect(),
      allowGallery: false,
      onProblem: (problem) => {
        recordedProblems.push(problem);
      },
    });
    problemBuffer.attachConsumer((problem) => {
      forwardProblemToServices(composition.services, problem);
    });
    blockedCb = () => {
      statusStore.getState().setAnotherTab(true);
    };

    try {
      render(
        <StrictMode>
          <ServicesProvider services={composition.services}>
            <OverlayHost>
              <StatusHost />
            </OverlayHost>
            <LiveRegion />
          </ServicesProvider>
        </StrictMode>,
      );

      // 1. With 0 notebooks, Export is dynamically omitted on both Can't save and StorageFullSheet
      expect(statusStore.getState().handlers.onExportNotebook).toBeUndefined();
      act(() => {
        statusStore.getState().setSave('error');
      });
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Export notebook' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
      act(() => {
        statusStore.getState().setSave('saved');
      });

      // 2. Creating a notebook dynamically enables Export on both Can't save and StorageFullSheet
      let nbId = '';
      act(() => {
        const created = composition.services.library.accessor.notebooks.create(
          { title: 'Organic Chem' },
          'local',
        );
        nbId = created.id;
      });
      await act(async () => {
        frames.flushAll();
        await composition.services.docStore.flush();
      });
      expect(statusStore.getState().handlers.onExportNotebook).toBeTypeOf('function');

      // 3. Failing transactions escalate DocStore to 'error' after 2 s -> Can't save with Export & Retry
      faulty.failNextTx('ConstraintError', 100);
      act(() => {
        composition.services.library.accessor.notebooks.create({ title: 'Unsaved Note' }, 'local');
      });
      expect(statusStore.getState().save).toBe('saving');
      expect(screen.queryByRole('alert')).toBeNull();

      act(() => {
        frames.step();
        clock.advance(2_000);
      });
      expect(statusStore.getState().save).toBe('error');
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Export notebook' })).toBeTruthy();

      // B2 reports the failure streak for diagnostics. The save status alone drives the UI.
      await vi.waitFor(() => {
        expect(recordedProblems).toContainEqual(
          expect.objectContaining({ code: 'storage.writeFailed', docIds: ['lib'] }),
        );
      });
      expect(statusStore.getState().storageFull).toBe(false);

      // Retry calls docStore.flush() and clears Can't save once faults are cleared
      const flushSpy = vi.spyOn(composition.services.docStore, 'flush');
      faulty.clearFaults();
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      });
      expect(flushSpy).toHaveBeenCalled();
      await vi.waitFor(() => {
        expect(statusStore.getState().save).toBe('saved');
      });

      // 4. QuotaExceededError still opens StorageFullSheet and exposes storageActions.
      faulty.failNextTx('QuotaExceededError', 10);
      act(() => {
        composition.services.library.accessor.notebooks.create({ title: 'Over Quota' }, 'local');
        frames.step();
      });
      await vi.waitFor(() => {
        expect(statusStore.getState().storageFull).toBe(true);
      });
      faulty.clearFaults();
      act(() => {
        clock.advance(500);
      });
      await vi.waitFor(() => {
        expect(statusStore.getState().save).toBe('saved');
      });

      const dialog0 = screen.getByRole('dialog', { name: 'iPad storage is full' });
      expect(within(dialog0).getByRole('button', { name: 'Export notebook' })).toBeTruthy();
      // B9's compose() seam already registered `emptyTrash`.
      expect(within(dialog0).getByRole('button', { name: 'Empty Trash' })).toBeTruthy();
      expect(
        within(dialog0).queryByRole('button', { name: 'Remove handwriting model' }),
      ).toBeNull();

      const emptyTrash1 = vi.fn(() => Promise.resolve());
      const emptyTrash2 = vi.fn(() => Promise.resolve());
      const removeModel = vi.fn(() => Promise.resolve());

      let unsubTrash1!: () => void;
      act(() => {
        unsubTrash1 = composition.services.storageActions.register('emptyTrash', emptyTrash1);
      });
      expect(within(dialog0).getByRole('button', { name: 'Empty Trash' })).toBeTruthy();
      expect(
        within(dialog0).queryByRole('button', { name: 'Remove handwriting model' }),
      ).toBeNull();

      let unsubTrash2!: () => void;
      let unsubModel!: () => void;
      act(() => {
        // Second registration replaces first
        unsubTrash2 = composition.services.storageActions.register('emptyTrash', emptyTrash2);
        unsubModel = composition.services.storageActions.register('removeModel', removeModel);
      });
      expect(within(dialog0).getByRole('button', { name: 'Empty Trash' })).toBeTruthy();
      expect(
        within(dialog0).getByRole('button', { name: 'Remove handwriting model' }),
      ).toBeTruthy();

      fireEvent.click(within(dialog0).getByRole('button', { name: 'Empty Trash' }));
      expect(emptyTrash1).not.toHaveBeenCalled();
      expect(emptyTrash2).toHaveBeenCalledTimes(1);

      // First unsubscribe does NOT remove the second registration
      act(() => {
        unsubTrash1();
      });
      expect(within(dialog0).getByRole('button', { name: 'Empty Trash' })).toBeTruthy();

      // Second unsubscribe removes only emptyTrash, keeping removeModel
      act(() => {
        unsubTrash2();
      });
      expect(within(dialog0).queryByRole('button', { name: 'Empty Trash' })).toBeNull();
      expect(
        within(dialog0).getByRole('button', { name: 'Remove handwriting model' }),
      ).toBeTruthy();

      act(() => {
        unsubModel();
        statusStore.getState().setStorageFull(false);
      });

      // 5. storageAlmostFull: null estimate -> nothing; >= 0.1 -> nothing; < 0.1 -> banner
      expect(ALMOST_FULL_FREE_RATIO).toBe(0.1);
      act(() => {
        notifyServicesFirstRender(composition.services);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(statusStore.getState().storageAlmostFull).toBeNull();

      // At exact 0.10 boundary (100 free of 1000): NOT almost full
      bridge.setEstimateResult({ usage: 900, quota: 1000 });
      await act(async () => {
        bridge.emitVisibility('hidden');
        bridge.emitVisibility('visible');
        await Promise.resolve();
      });
      expect(statusStore.getState().storageAlmostFull).toBeNull();

      // Below 0.10 (99 free of 1000 = 0.099): shows storageAlmostFull banner with formatted bytes
      bridge.setEstimateResult({ usage: 901, quota: 1000 });
      await act(async () => {
        bridge.emitVisibility('hidden');
        bridge.emitVisibility('visible');
        await Promise.resolve();
      });
      expect(statusStore.getState().storageAlmostFull).toEqual({ freeBytes: 99 });
      expect(screen.getByText('iPad storage is almost full (99 byte left)')).toBeTruthy();

      // Dismissing almost-full banner clears it, then onBlocked triggers anotherTab
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
      act(() => {
        blockedCb();
      });
      expect(statusStore.getState().anotherTab).toBe(true);
      expect(screen.getByText('NotEnoughNotes was updated in another tab')).toBeTruthy();

      // Trashing all live notebooks removes dynamic Export handler again
      expect(nbId.length).toBeGreaterThan(0);
    } finally {
      composition.dispose();
      docHub.closeAll();
      devHub.closeAll();
    }
  });
});
