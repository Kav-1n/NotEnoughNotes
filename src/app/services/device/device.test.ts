import { describe, expect, it, vi } from 'vitest';
import { openLocalStore } from '@/storage';
import {
  createFakeClock,
  createFaultyIdb,
  createIsolatedIdb,
  createMemoryBroadcastHub,
} from '@/test/data';
import { getNodeFs, getNodePath, getRepoRoot } from '@/test/nodeFs';
import {
  createDeviceBroadcast,
  DEVICE_KEY_SPECS,
  type DeviceBroadcastMessage,
  type DeviceSettingKey,
  type DeviceSettingsStore,
  type DeviceStorageProblem,
  openDeviceSettings,
  PALM_KEY_RANGES,
} from './index';

const EXPECTED_B2W_KEYS: readonly DeviceSettingKey[] = [
  'oneFingerMode',
  'palm.contactSizePt',
  'palm.penLockoutMs',
  'palm.grazingMs',
  'palm.penArrivalMs',
  'palm.cancelShortMs',
  'palm.cornerPt',
  'palm.edgeGuardPt',
  'palm.handoverMs',
  'hoverPreview',
  'edgeProtection',
  'handedness',
  'penSeen',
];

const FILLED_OWNER_BLOCKS = new Set([
  'B1b',
  'B3',
  'B3s',
  'B4',
  'B8',
  'B9',
  'B10',
  'B12',
  'Q1',
  'B13',
  'B14',
  'B3x',
  'B7',
  // region C4
  'C4',
  // endregion C4
]);

const EXPECTED_OWNER_BLOCKS = [
  { id: 'B1b', mentions: ['editor.lastView'] },
  { id: 'B3', mentions: ['tools.state', 'toolbar.puckCorner'] },
  { id: 'B3s', mentions: ['selection.lassoFilters'] },
  { id: 'B4', mentions: ['pages.navigatorTab', 'pages.customTemplates'] },
  { id: 'B5', mentions: ['none yet'] },
  { id: 'B8', mentions: ['audio.playbackRate'] },
  {
    id: 'B9',
    mentions: [
      'library.view',
      'library.sort',
      'library.sidebarCollapsed',
      'library.recents',
      'library.recoveredDismissed',
    ],
  },
  { id: 'B10', mentions: ['recognition.model'] },
  { id: 'B12', mentions: ['palm.fingerDrawTipShown', 'diagnostics.hud'] },
  { id: 'Q1', mentions: ['diagnostics.prediction'] },
  { id: 'B13', mentions: ['B13'] },
  { id: 'B14', mentions: ['pwa.installDismissed', 'pwa.installRemindAfter'] },
  { id: 'B3x', mentions: ['tape.lassoFilter', 'zoomBox.magnification', 'zoomBox.autoAdvance'] },
  { id: 'B7', mentions: ['pdf.pendingImports'] },
  { id: 'C4', mentions: ['selection.smartGuides'] },
] as const;

describe('src/app/services/device — keys.ts schema & 13 owner blocks', () => {
  it('declares the exact 13 B2w keys with ADR-0006 §2 / §10 defaults and ranges', () => {
    // Filled owner blocks (B1b, B3, B3s, B4, B9, B10, B12, B13, B14) append their own keys after B2w's thirteen.
    expect(Object.keys(DEVICE_KEY_SPECS)).toEqual([
      ...EXPECTED_B2W_KEYS,
      'editor.lastView',
      'tools.state',
      'toolbar.puckCorner',
      'selection.lassoFilters',
      'pages.navigatorTab',
      'pages.customTemplates',
      'audio.playbackRate',
      'library.view',
      'library.sort',
      'library.sidebarCollapsed',
      'library.recents',
      'library.recoveredDismissed',
      'recognition.model',
      'palm.fingerDrawTipShown',
      'diagnostics.hud',
      'diagnostics.prediction',
      'appearance.theme',
      'appearance.reduceTransparency',
      'tips.enabled',
      'tips.shown',
      'onboarding.progress',
      'onboarding.completed',
      'onboarding.welcomeCopies',
      'pwa.installDismissed',
      'pwa.installRemindAfter',
      'tape.lassoFilter',
      'zoomBox.magnification',
      'zoomBox.autoAdvance',
      'pdf.pendingImports',
      // region C4
      'selection.smartGuides',
      // endregion C4
    ]);

    expect(DEVICE_KEY_SPECS.oneFingerMode.defaultValue).toBe('scroll');
    expect(DEVICE_KEY_SPECS.hoverPreview.defaultValue).toBe(true);
    expect(DEVICE_KEY_SPECS.edgeProtection.defaultValue).toBe('bottom');
    expect(DEVICE_KEY_SPECS.handedness.defaultValue).toBe('right');
    expect(DEVICE_KEY_SPECS.penSeen.defaultValue).toBe(false);

    expect(PALM_KEY_RANGES).toEqual({
      'palm.contactSizePt': { defaultValue: 88, min: 64, max: 112 },
      'palm.penLockoutMs': { defaultValue: 300, min: 100, max: 600 },
      'palm.grazingMs': { defaultValue: 50, min: 0, max: 120 },
      'palm.penArrivalMs': { defaultValue: 750, min: 300, max: 1500 },
      'palm.cancelShortMs': { defaultValue: 80, min: 40, max: 200 },
      'palm.cornerPt': { defaultValue: 48, min: 24, max: 96 },
      'palm.edgeGuardPt': { defaultValue: 24, min: 16, max: 32 },
      'palm.handoverMs': { defaultValue: 250, min: 150, max: 400 },
    });
  });

  it('contains all 13 owner blocks in keys.ts with required key notes', () => {
    const fs = getNodeFs();
    const path = getNodePath();
    const source = fs.readFileSync(
      path.join(getRepoRoot(), 'src', 'app', 'services', 'device', 'keys.ts'),
      'utf8',
    );

    const regionMatches = [...source.matchAll(/\/\/ region (\S+)([\s\S]*?)\/\/ endregion \1/g)];
    expect(regionMatches.map((m) => m[1])).toEqual(EXPECTED_OWNER_BLOCKS.map((b) => b.id));

    for (let i = 0; i < EXPECTED_OWNER_BLOCKS.length; i++) {
      const expected = EXPECTED_OWNER_BLOCKS[i];
      const match = regionMatches[i];
      expect(expected).toBeDefined();
      expect(match).toBeDefined();
      if (!expected || !match) continue;

      const body = match[2] ?? '';
      // Every line inside a not-yet-filled owner block must be blank or a `//` comment.
      for (const line of body.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.length > 0 && !FILLED_OWNER_BLOCKS.has(expected.id)) {
          expect(trimmed.startsWith('//')).toBe(true);
        }
      }
      for (const note of expected.mentions) {
        expect(body).toContain(note);
      }
    }
  });
});

describe('src/app/services/device — DeviceSettingsStore validation, clamping, no default writes & cross-tab sync', () => {
  it('loads, validates, and clamps stored values on read without ever writing defaults to IDB', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });

    try {
      // Seed out-of-range, invalid, and unknown rows directly in IDB `prefs`
      await store.tx(
        ['prefs'],
        'readwrite',
        async (tx) => {
          const prefs = tx.objectStore('prefs');
          await prefs.put(5, 'palm.edgeGuardPt'); // below 16 -> clamps to 16
          await prefs.put(999, 'palm.penLockoutMs'); // above 600 -> clamps to 600
          await prefs.put(Number.NaN, 'palm.grazingMs'); // non-finite -> default 50
          await prefs.put('bogus', 'oneFingerMode'); // invalid enum -> default 'scroll'
          await prefs.put('not-bool', 'hoverPreview'); // invalid boolean -> default true
          await prefs.put('left', 'handedness'); // valid non-default
          await prefs.put({ custom: 1 }, 'future.unknownKey'); // unknown key preserved (D3)
        },
        { durability: 'strict' },
      );

      const opened = await openDeviceSettings({ store });
      expect(opened.device.get('palm.edgeGuardPt')).toBe(16);
      expect(opened.device.get('palm.penLockoutMs')).toBe(600);
      expect(opened.device.get('palm.grazingMs')).toBe(50);
      expect(opened.device.get('oneFingerMode')).toBe('scroll');
      expect(opened.device.get('hoverPreview')).toBe(true);
      expect(opened.device.get('handedness')).toBe('left');
      expect(opened.device.get('edgeProtection')).toBe('bottom');
      expect(opened.device.get('penSeen')).toBe(false);

      // Reading never rewrote IDB or added missing default keys
      const storedKeysAfterLoad = await store.tx(['prefs'], 'readonly', async (tx) =>
        tx.objectStore('prefs').getAllKeys(),
      );
      expect(storedKeysAfterLoad.sort()).toEqual([
        'future.unknownKey',
        'handedness',
        'hoverPreview',
        'oneFingerMode',
        'palm.edgeGuardPt',
        'palm.grazingMs',
        'palm.penLockoutMs',
      ]);
      const preservedUnknown = await store.tx(['prefs'], 'readonly', async (tx) =>
        tx.objectStore('prefs').get('future.unknownKey'),
      );
      expect(preservedUnknown).toEqual({ custom: 1 });

      opened.dispose();
      opened.broadcast.close();
    } finally {
      store.close();
    }
  });

  it('drops legacy pre-HF1 palm.contactSizePt rows (< 64) on load so default 88 applies, while keeping 64..112 (HF4b)', async () => {
    for (const legacy of [32, 40, 56]) {
      const idb = createIsolatedIdb();
      const clock = createFakeClock();
      const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
      try {
        await store.tx(
          ['prefs'],
          'readwrite',
          async (tx) => {
            await tx.objectStore('prefs').put(legacy, 'palm.contactSizePt');
          },
          { durability: 'strict' },
        );
        const opened = await openDeviceSettings({ store });
        expect(opened.device.get('palm.contactSizePt')).toBe(88);
        const stored = await store.tx(['prefs'], 'readonly', async (tx) =>
          tx.objectStore('prefs').get('palm.contactSizePt'),
        );
        expect(stored).toBeUndefined();
        opened.dispose();
        opened.broadcast.close();
      } finally {
        store.close();
      }
    }

    for (const valid of [64, 112]) {
      const idb = createIsolatedIdb();
      const clock = createFakeClock();
      const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
      try {
        await store.tx(
          ['prefs'],
          'readwrite',
          async (tx) => {
            await tx.objectStore('prefs').put(valid, 'palm.contactSizePt');
          },
          { durability: 'strict' },
        );
        const opened = await openDeviceSettings({ store });
        expect(opened.device.get('palm.contactSizePt')).toBe(valid);
        const stored = await store.tx(['prefs'], 'readonly', async (tx) =>
          tx.objectStore('prefs').get('palm.contactSizePt'),
        );
        expect(stored).toBe(valid);
        opened.dispose();
        opened.broadcast.close();
      } finally {
        store.close();
      }
    }
  });

  it('never writes default values on empty boot, set(key, defaultValue), or reset(key)', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });

    try {
      const opened = await openDeviceSettings({ store });
      for (const key of EXPECTED_B2W_KEYS) {
        void opened.device.get(key);
      }

      const emptyKeys = await store.tx(['prefs'], 'readonly', async (tx) =>
        tx.objectStore('prefs').getAllKeys(),
      );
      expect(emptyKeys).toEqual([]);

      // Setting a non-default writes strictly once; setting back to default deletes the row
      await opened.device.set('oneFingerMode', 'draw');
      expect(opened.device.get('oneFingerMode')).toBe('draw');
      expect(
        await store.tx(['prefs'], 'readonly', async (tx) =>
          tx.objectStore('prefs').get('oneFingerMode'),
        ),
      ).toBe('draw');

      await opened.device.set('oneFingerMode', 'scroll');
      expect(opened.device.get('oneFingerMode')).toBe('scroll');
      expect(
        await store.tx(['prefs'], 'readonly', async (tx) => tx.objectStore('prefs').getAllKeys()),
      ).toEqual([]);

      // Clamping on set() and deleting row on reset()
      await opened.device.set('palm.cornerPt', 500);
      expect(opened.device.get('palm.cornerPt')).toBe(96);
      await opened.device.reset('palm.cornerPt');
      expect(opened.device.get('palm.cornerPt')).toBe(48);
      expect(
        await store.tx(['prefs'], 'readonly', async (tx) => tx.objectStore('prefs').getAllKeys()),
      ).toEqual([]);

      opened.dispose();
      opened.broadcast.close();
    } finally {
      store.close();
    }
  });

  it('updates memory & subscribers synchronously before IDB and keeps value in memory if IDB fails', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const problems: DeviceStorageProblem[] = [];

    const opened = await openDeviceSettings({
      store,
      onProblem: (p) => problems.push(p),
    });

    const seenInSubscriber: boolean[] = [];
    const unsub = opened.device.subscribe('penSeen', () => {
      seenInSubscriber.push(opened.device.get('penSeen'));
    });

    // Close store so the subsequent strict `prefs` transaction rejects with StoreClosedError
    store.close();

    const setPromise = opened.device.set('penSeen', true);
    // Memory and subscriber updated synchronously BEFORE awaiting setPromise
    expect(opened.device.get('penSeen')).toBe(true);
    expect(seenInSubscriber).toEqual([true]);

    await setPromise;
    expect(opened.device.get('penSeen')).toBe(true);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.code).toBe('device.writeFailed');

    // A strict caller is told, so it can undo what it added.
    await expect(opened.device.set('penSeen', false, { strict: true })).rejects.toThrow();
    expect(opened.device.get('penSeen')).toBe(false);
    expect(problems).toHaveLength(2);

    unsub();
    opened.dispose();
    opened.broadcast.close();
  });

  it('re-reads changed and reset keys across tabs over memoryBroadcast and validates nen-device payloads', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const hub = createMemoryBroadcastHub<DeviceBroadcastMessage>();
    const storeA = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const storeB = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    const problemsB: DeviceStorageProblem[] = [];

    try {
      const tabA = await openDeviceSettings({
        store: storeA,
        broadcast: createDeviceBroadcast('nen-device', { BroadcastChannel: hub.BroadcastChannel }),
      });
      const tabB = await openDeviceSettings({
        store: storeB,
        broadcast: createDeviceBroadcast('nen-device', {
          BroadcastChannel: hub.BroadcastChannel,
          onInvalidMessage(reason) {
            problemsB.push({ code: 'device.broadcastInvalid', reason });
          },
        }),
        onProblem: (p) => problemsB.push(p),
      });

      const tabBEvents: string[] = [];
      tabB.device.subscribe('oneFingerMode', () => {
        tabBEvents.push(tabB.device.get('oneFingerMode'));
      });

      await tabA.device.set('oneFingerMode', 'draw');
      await vi.waitFor(() => {
        expect(tabB.device.get('oneFingerMode')).toBe('draw');
      });
      expect(tabBEvents).toEqual(['draw']);

      await tabA.device.reset('oneFingerMode');
      await vi.waitFor(() => {
        expect(tabB.device.get('oneFingerMode')).toBe('scroll');
      });
      expect(tabBEvents).toEqual(['draw', 'scroll']);

      // Malformed message on raw `nen-device` channel is ignored and reported cleanly
      const rawSender = new hub.BroadcastChannel('nen-device');
      rawSender.postMessage({ malformed: 123 });
      rawSender.close();
      expect(problemsB.some((p) => p.code === 'device.broadcastInvalid')).toBe(true);

      tabA.dispose();
      tabA.broadcast.close();
      tabB.dispose();
      tabB.broadcast.close();
    } finally {
      hub.closeAll();
      storeA.close();
      storeB.close();
    }
  });
});

// region C4
describe('src/app/services/device — C4 selection.smartGuides', () => {
  it('defaults to true, persists false, rejects non-booleans, and resets to true', async () => {
    const idb = createIsolatedIdb();
    const clock = createFakeClock();
    const store = await openLocalStore({ indexedDB: idb.indexedDB, clock });
    try {
      expect(DEVICE_KEY_SPECS['selection.smartGuides'].defaultValue).toBe(true);
      expect(DEVICE_KEY_SPECS['selection.smartGuides'].parse('nope')).toBe(true);
      expect(DEVICE_KEY_SPECS['selection.smartGuides'].parse(false)).toBe(false);
      const opened = await openDeviceSettings({ store });
      expect(opened.device.get('selection.smartGuides')).toBe(true);
      await opened.device.set('selection.smartGuides', false);
      expect(opened.device.get('selection.smartGuides')).toBe(false);
      await opened.device.reset('selection.smartGuides');
      expect(opened.device.get('selection.smartGuides')).toBe(true);
      opened.dispose();
      opened.broadcast.close();
    } finally {
      store.close();
    }
  });
});
// endregion C4

describe('src/app/services/device — a late retry never replaces a newer value', () => {
  const tickMacrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  async function setup() {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(0, 0);
    const problems: string[] = [];
    const posted: string[] = [];
    const store = await openLocalStore({
      indexedDB: faulty.indexedDB,
      clock,
      random: () => 0.5,
      onProblem: (p) => problems.push(p.code),
    });
    const broadcast = createDeviceBroadcast('nen-device', { BroadcastChannel: undefined });
    const opened = await openDeviceSettings({
      store,
      broadcast: { ...broadcast, post: (message) => posted.push(message.key) },
      onProblem: (p) => problems.push(p.code),
    });

    return {
      faulty,
      store,
      device: opened.device,
      problems,
      posted,
      /** Every write to `prefs` is refused until `freeSpace()`. */
      fillDisk(): void {
        faulty.failNextTxOn(['prefs'], 'readwrite', 'QuotaExceededError', 1_000);
      },
      freeSpace(): void {
        faulty.clearFaults();
      },
      /** Waits for the first refused write to be sleeping before its retry. */
      async untilRefused(): Promise<void> {
        for (let i = 0; i < 200 && clock.pendingTimers() === 0; i += 1) await tickMacrotask();
        expect(problems).toContain('storage.full');
        expect(clock.pendingTimers()).toBe(1);
      },
      async runRetries(...writes: readonly Promise<void>[]): Promise<void> {
        const state = { settled: false };
        const isSettled = (): boolean => state.settled;
        const all = Promise.all(writes).finally(() => {
          state.settled = true;
        });
        for (let i = 0; i < 200 && !isSettled(); i += 1) {
          await tickMacrotask();
          if (clock.pendingTimers() > 0) clock.advance(10_000);
        }
        await all;
      },
      async reopen(): Promise<DeviceSettingsStore> {
        opened.dispose();
        store.close();
        const freshStore = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
        const fresh = await openDeviceSettings({ store: freshStore, broadcast });
        fresh.dispose();
        freshStore.close();
        return fresh.device;
      },
    };
  }

  it('keeps a value set after space was freed, while an older write waits to retry', async () => {
    const t = await setup();
    t.fillDisk();
    const a = t.device.set('palm.cornerPt', 60);
    await t.untilRefused();
    t.freeSpace();
    const b = t.device.set('palm.cornerPt', 72);
    expect(t.device.get('palm.cornerPt')).toBe(72);
    // Nothing has reached disk yet, so other tabs have heard nothing.
    expect(t.posted).toEqual([]);
    await t.runRetries(a, b);
    expect(t.posted.length).toBeGreaterThan(0);
    expect((await t.reopen()).get('palm.cornerPt')).toBe(72);
  });

  it('keeps a reset made while a refused set() waits to retry', async () => {
    const t = await setup();
    t.fillDisk();
    const a = t.device.set('palm.cornerPt', 60);
    await t.untilRefused();
    t.freeSpace();
    const b = t.device.reset('palm.cornerPt');
    await t.runRetries(a, b);
    expect((await t.reopen()).get('palm.cornerPt')).toBe(48);
  });

  it('issues a second write at once, on disk before the first one retries', async () => {
    const t = await setup();
    t.fillDisk();
    const a = t.device.set('palm.cornerPt', 60);
    await t.untilRefused();
    t.freeSpace();
    const b = t.device.set('palm.cornerPt', 72);
    // The clock is not advanced, so the first write's retry has not run.
    for (let i = 0; i < 20; i += 1) await tickMacrotask();
    const stored = await t.store.tx(['prefs'], 'readonly', async (tx) =>
      tx.objectStore('prefs').get('palm.cornerPt'),
    );
    expect(stored).toBe(72);
    expect(t.posted).toEqual(['palm.cornerPt']);
    await t.runRetries(a, b);
    expect((await t.reopen()).get('palm.cornerPt')).toBe(72);
  });

  it('does not hold back another key while one key waits to retry', async () => {
    const t = await setup();
    t.fillDisk();
    const a = t.device.set('palm.cornerPt', 60);
    await t.untilRefused();
    t.freeSpace();
    await t.device.set('handedness', 'left');
    expect(t.posted).toEqual(['handedness']);
    await t.runRetries(a);
  });

  it('rejects and reports only the write that failed, and posts only the one written', async () => {
    const t = await setup();
    t.faulty.failNextTxOn(['prefs'], 'readwrite', 'ConstraintError');
    const a = t.device.set('palm.cornerPt', 60, { strict: true });
    const b = t.device.set('palm.cornerPt', 72, { strict: true });
    await expect(a).rejects.toThrow();
    await expect(b).resolves.toBeUndefined();
    expect(t.problems).toEqual(['device.writeFailed']);
    expect(t.posted).toEqual(['palm.cornerPt']);
    expect((await t.reopen()).get('palm.cornerPt')).toBe(72);
  });

  it('reads another tab’s value once its own waiting write is refused', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(0, 0);
    const hub = createMemoryBroadcastHub<DeviceBroadcastMessage>();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
    const opened = await openDeviceSettings({
      store,
      broadcast: createDeviceBroadcast('nen-device', { BroadcastChannel: hub.BroadcastChannel }),
    });
    try {
      faulty.failNextTxOn(['prefs'], 'readwrite', 'QuotaExceededError', 1_000);
      const write = opened.device.set('palm.cornerPt', 60, { strict: true });
      const refused = expect(write).rejects.toThrow();
      for (let i = 0; i < 200 && clock.pendingTimers() === 0; i += 1) await tickMacrotask();
      faulty.clearFaults();
      // The other tab's write lands and is announced while ours waits to retry.
      await store.tx(['prefs'], 'readwrite', async (tx) => {
        await tx.objectStore('prefs').put(72, 'palm.cornerPt');
      });
      new hub.BroadcastChannel('nen-device').postMessage({ key: 'palm.cornerPt' });
      for (let i = 0; i < 20; i += 1) await tickMacrotask();
      faulty.failNextTxOn(['prefs'], 'readwrite', 'ConstraintError');
      clock.advance(10_000);
      await refused;
      await vi.waitFor(() => {
        expect(opened.device.get('palm.cornerPt')).toBe(72);
      });
    } finally {
      opened.dispose();
      opened.broadcast.close();
      hub.closeAll();
      store.close();
    }
  });

  it('keeps the value waiting to be written when another tab announces the same key', async () => {
    const faulty = createFaultyIdb();
    const clock = createFakeClock(0, 0);
    const hub = createMemoryBroadcastHub<DeviceBroadcastMessage>();
    const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock });
    const opened = await openDeviceSettings({
      store,
      broadcast: createDeviceBroadcast('nen-device', { BroadcastChannel: hub.BroadcastChannel }),
    });
    try {
      faulty.failNextTxOn(['prefs'], 'readwrite', 'QuotaExceededError', 1_000);
      const write = opened.device.set('palm.cornerPt', 60);
      for (let i = 0; i < 200 && clock.pendingTimers() === 0; i += 1) await tickMacrotask();
      faulty.clearFaults();
      new hub.BroadcastChannel('nen-device').postMessage({ key: 'palm.cornerPt' });
      for (let i = 0; i < 20; i += 1) await tickMacrotask();
      expect(opened.device.get('palm.cornerPt')).toBe(60);
      clock.advance(10_000);
      await write;
    } finally {
      opened.dispose();
      opened.broadcast.close();
      hub.closeAll();
      store.close();
    }
  });
});
