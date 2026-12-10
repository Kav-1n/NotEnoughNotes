import { parseLastView, type LastView } from '@/engine/camera/lastView';
import { createEditorRegistries } from '@/engine/registries';
import type { ToolsState } from '@/engine/types';
import { createAudioService, type AudioService } from '@/features/audio'; // B8
import * as Y from 'yjs';
import {
  loadNenWriter,
  type NenBlobInput,
  type NenDocInput,
  type NenOmittedEntry,
} from '@/features/export';
import type { RecognitionClient } from '@/features/recognition'; // B10
import type { SearchClient } from '@/features/search'; // B10
import { type Clock, scheduleClockTimer } from '@/lib/clock';
import { createEmitter, type Emitter, type Unsubscribe } from '@/lib/emitter';
import { createIdFactory, type IdFactory } from '@/lib/ids';
import { createScheduler, type Scheduler } from '@/lib/scheduler';
import {
  compareHlc,
  createOriginRegistry,
  type DocId,
  type Hlc,
  isPurgeValid,
  isTrashed,
  type LibraryAccessor,
  libraryOf,
  LOAD_ORIGIN,
  type ModelContext,
  notebookDocId,
  notebookOf,
  type OriginRegistry,
  pageDocId,
  pageOf,
  type PrefsAccessor,
  prefsOf,
} from '@/model';
import type { PlatformBridge } from '@/platform';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import { createTestIdleGate, type TestIdleGate, type TestIdleGateHandle } from './idle'; // B14
import { createTestKeymap, type TestKeymap } from './keymap'; // B12
import type { SyncHandle } from '@/sync'; // B11w
import type { WebTokenAuth } from '@/sync/auth'; // B11w
import {
  type BlobStore,
  createBlobStore,
  createDocStore,
  type DocBroadcast,
  type DocsMessage,
  type DocStore,
  loadDevice,
  type LocalStore,
  openLocalStore,
  type runBlobGc,
  type StorageProblem,
} from '@/storage';
import {
  type BroadcastPeer,
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  type FakeClock,
  type FaultyIdbController,
  type ManualFrames,
  type MemoryBroadcastHub,
} from './data';

/**
 * Structural mirror of `src/app/services/` for unit tests (`src/test/services.ts`, B2w §7).
 * ESLint forbids `src/test -> src/app`, so an app-side test asserts mutual assignability
 * between `TestServices` and `AppServices`.
 */

export type TestOneFingerMode = 'scroll' | 'draw' | 'nothing';
export type TestEdgeProtectionMode = 'none' | 'bottom' | 'all';
export type TestHandedness = 'left' | 'right';

export interface TestDeviceSettingValueMap {
  readonly oneFingerMode: TestOneFingerMode;
  readonly 'palm.contactSizePt': number;
  readonly 'palm.penLockoutMs': number;
  readonly 'palm.grazingMs': number;
  readonly 'palm.penArrivalMs': number;
  readonly 'palm.cancelShortMs': number;
  readonly 'palm.cornerPt': number;
  readonly 'palm.edgeGuardPt': number;
  readonly 'palm.handoverMs': number;
  readonly hoverPreview: boolean;
  readonly edgeProtection: TestEdgeProtectionMode;
  readonly handedness: TestHandedness;
  readonly penSeen: boolean;

  // --- Per-task owner blocks matching `src/app/services/device/keys.ts` ---
  // region B1b
  readonly 'editor.lastView': LastView;
  // endregion B1b
  // region B3
  readonly 'tools.state': ToolsState | undefined;
  readonly 'toolbar.puckCorner': 'auto' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
  // endregion B3
  // region B3s
  readonly 'selection.lassoFilters': { handwriting: boolean; typedText: boolean; images: boolean };
  // endregion B3s
  // region B4
  readonly 'pages.navigatorTab': 'pages' | 'outlines' | 'bookmarks';
  readonly 'pages.customTemplates': readonly {
    readonly id: string;
    readonly name: string;
    readonly blob: string;
    readonly mime: string;
    readonly bytes: number;
    readonly sourceKind: 'image' | 'pdf';
    readonly naturalSize: { readonly w: number; readonly h: number };
    readonly createdAt: number;
  }[];
  // endregion B4
  // region B5
  // B5: none yet
  // endregion B5
  // region B8
  readonly 'audio.playbackRate': 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2;
  // endregion B8
  // region B9
  readonly 'library.view': 'grid' | 'list';
  readonly 'library.sort': {
    readonly by: 'edited' | 'created' | 'title';
    readonly dir: 'asc' | 'desc';
  };
  readonly 'library.sidebarCollapsed': boolean;
  readonly 'library.recents': readonly { notebookId: string; openedAt: number }[];
  readonly 'library.recoveredDismissed': readonly string[];
  // endregion B9
  // region B10
  // B10: the installed handwriting model (`null` until a verified download finishes)
  readonly 'recognition.model': {
    readonly id: string;
    readonly revision: string;
    readonly bytes: number;
    readonly installedAt: number;
  } | null;
  // endregion B10
  // region B12
  // B12: palm.fingerDrawTipShown (false), diagnostics.hud (false)
  readonly 'palm.fingerDrawTipShown': boolean;
  readonly 'diagnostics.hud': boolean;
  // endregion B12
  // region Q1
  // Q1: diagnostics.prediction (true)
  readonly 'diagnostics.prediction': boolean;
  // endregion Q1
  // region B13
  // B13: settings / onboarding device-only state
  readonly 'appearance.theme': 'system' | 'light' | 'dark';
  readonly 'appearance.reduceTransparency': boolean;
  readonly 'tips.enabled': boolean;
  readonly 'tips.shown': readonly string[];
  readonly 'onboarding.progress': readonly string[];
  readonly 'onboarding.completed': boolean;
  readonly 'onboarding.welcomeCopies': readonly string[];
  // endregion B13
  // region B14
  readonly 'pwa.installDismissed': boolean;
  readonly 'pwa.installRemindAfter': number | null;
  // endregion B14
  // region B3x
  // B3x: tape.lassoFilter, zoomBox.magnification, zoomBox.autoAdvance
  readonly 'tape.lassoFilter': boolean;
  readonly 'zoomBox.magnification': number;
  readonly 'zoomBox.autoAdvance': boolean;
  // endregion B3x
  // region B7
  // B7: PDF / export device-only state
  readonly 'pdf.pendingImports': readonly unknown[];
  // endregion B7
  // region C4
  readonly 'selection.smartGuides': boolean;
  // endregion C4
}

export type TestDeviceSettingKey = keyof TestDeviceSettingValueMap;

export interface TestDeviceSettingsStore {
  get<K extends TestDeviceSettingKey>(key: K): TestDeviceSettingValueMap[K];
  set<K extends TestDeviceSettingKey>(key: K, value: TestDeviceSettingValueMap[K]): Promise<void>;
  reset(key: TestDeviceSettingKey): Promise<void>;
  subscribe(key: TestDeviceSettingKey, cb: () => void): Unsubscribe;
}

export interface TestAppSession {
  readonly currentNotebookId: string | null;
  readonly lastNotebookId: string | null;
  subscribe(cb: () => void): Unsubscribe;
}

export type TestStorageActionKind = 'emptyTrash' | 'removeModel';

export interface TestStorageActions {
  register(kind: TestStorageActionKind, run: () => Promise<void>): Unsubscribe;
}

export type TestBlobPinProvider = () => Iterable<string> | Promise<Iterable<string>>;

export interface TestBlobPins {
  register(provider: TestBlobPinProvider): Unsubscribe;
  collect(): Promise<Set<string>>;
}

export type TestManagedDoc = Awaited<ReturnType<DocStore['open']>>;

export interface TestServices {
  readonly store: LocalStore;
  readonly deviceId: string;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly hlc: Hlc;
  readonly scheduler: Scheduler;
  readonly origins: OriginRegistry;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly broadcast: DocBroadcast;
  readonly model: ModelContext;
  readonly library: {
    readonly doc: TestManagedDoc;
    readonly accessor: LibraryAccessor;
  };
  readonly prefs: {
    readonly doc: TestManagedDoc;
    readonly accessor: PrefsAccessor;
  };
  readonly device: TestDeviceSettingsStore;
  readonly session: TestAppSession;
  readonly storageActions: TestStorageActions;
  readonly blobPins: TestBlobPins;
  exportNotebook(id?: string): Promise<void>;
  dispose(): Promise<void>;

  // --- Per-task owner blocks (fill both AppServices and TestServices; _build-common.md) ---
  // region B1b
  readonly bridge: PlatformBridge;
  readonly actions: ReturnType<typeof createEditorRegistries>['actions'];
  readonly tools: ReturnType<typeof createEditorRegistries>['tools'];
  readonly backgrounds: ReturnType<typeof createEditorRegistries>['backgrounds'];
  readonly items: ReturnType<typeof createEditorRegistries>['items'];
  readonly strokeFilters: ReturnType<typeof createEditorRegistries>['strokeFilters'];
  readonly extensions: ReturnType<typeof createEditorRegistries>['extensions'];
  // endregion B1b
  // region B8
  readonly audio: AudioService;
  // endregion B8
  // region B11w
  // auth, sync
  canCollect?: Parameters<typeof runBlobGc>[0]['canCollect'];
  auth?: WebTokenAuth; // step 6, when a Google client id exists
  sync?: SyncHandle; // step 6, when a Google client id exists
  // endregion B11w
  // region B12
  readonly keymap: TestKeymap;
  // endregion B12
  // region B14
  idle: TestIdleGate;
  // endregion B14
  // region B7
  // endregion B7
  // region B10
  search?: SearchClient;
  recognition?: RecognitionClient;
  // endregion B10
}

export interface TestDeviceBroadcastMessage {
  readonly key: string;
}

interface KeyRule<T> {
  readonly defaultValue: T;
  parse(raw: unknown): T;
}

function isTestOneOf<const T extends readonly [string, ...string[]]>(
  allowed: T,
  raw: unknown,
): raw is T[number] {
  if (typeof raw !== 'string') {
    return false;
  }
  for (const item of allowed) {
    if (item === raw) {
      return true;
    }
  }
  return false;
}

function testEnumRule<const T extends readonly [string, ...string[]]>(
  allowed: T,
  defaultValue: T[number],
): KeyRule<T[number]> {
  return {
    defaultValue,
    parse(raw: unknown): T[number] {
      return isTestOneOf(allowed, raw) ? raw : defaultValue;
    },
  };
}

function testBoolRule(defaultValue: boolean): KeyRule<boolean> {
  return {
    defaultValue,
    parse(raw: unknown): boolean {
      return typeof raw === 'boolean' ? raw : defaultValue;
    },
  };
}

function testClampedRule(defaultValue: number, min: number, max: number): KeyRule<number> {
  return {
    defaultValue,
    parse(raw: unknown): number {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return defaultValue;
      }
      return Math.min(max, Math.max(min, raw));
    },
  };
}

const TEST_DEVICE_RULES: {
  readonly [K in TestDeviceSettingKey]: KeyRule<TestDeviceSettingValueMap[K]>;
} = {
  oneFingerMode: testEnumRule(['scroll', 'draw', 'nothing'] as const, 'scroll'),
  'palm.contactSizePt': testClampedRule(88, 64, 112),
  'palm.penLockoutMs': testClampedRule(300, 100, 600),
  'palm.grazingMs': testClampedRule(50, 0, 120),
  'palm.penArrivalMs': testClampedRule(750, 300, 1500),
  'palm.cancelShortMs': testClampedRule(80, 40, 200),
  'palm.cornerPt': testClampedRule(48, 24, 96),
  'palm.edgeGuardPt': testClampedRule(24, 16, 32),
  'palm.handoverMs': testClampedRule(250, 150, 400),
  hoverPreview: testBoolRule(true),
  edgeProtection: testEnumRule(['none', 'bottom', 'all'] as const, 'bottom'),
  handedness: testEnumRule(['left', 'right'] as const, 'right'),
  penSeen: testBoolRule(false),
  'editor.lastView': { defaultValue: {}, parse: parseLastView },
  // region B3
  'tools.state': {
    defaultValue: undefined as ToolsState | undefined,
    parse(raw: unknown): ToolsState | undefined {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
      const r = raw as Record<string, unknown>;
      if (
        typeof r.activeId !== 'string' ||
        typeof r.penType !== 'string' ||
        typeof r.styles !== 'object' ||
        r.styles === null
      ) {
        return undefined;
      }
      return raw as ToolsState;
    },
  },
  'toolbar.puckCorner': testEnumRule(
    ['auto', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const,
    'auto',
  ),
  // endregion B3
  // region B3s
  'selection.lassoFilters': {
    defaultValue: { handwriting: true, typedText: true, images: true },
    parse(raw: unknown): { handwriting: boolean; typedText: boolean; images: boolean } {
      const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const flag = (v: unknown): boolean => (typeof v === 'boolean' ? v : true);
      return {
        handwriting: flag(o.handwriting),
        typedText: flag(o.typedText),
        images: flag(o.images),
      };
    },
  },
  // endregion B3s
  // region B4
  'pages.navigatorTab': testEnumRule(['pages', 'outlines', 'bookmarks'] as const, 'pages'),
  'pages.customTemplates': {
    defaultValue: [],
    parse(raw: unknown) {
      if (!Array.isArray(raw)) return [];
      const out: {
        readonly id: string;
        readonly name: string;
        readonly blob: string;
        readonly mime: string;
        readonly bytes: number;
        readonly sourceKind: 'image' | 'pdf';
        readonly naturalSize: { readonly w: number; readonly h: number };
        readonly createdAt: number;
      }[] = [];
      const seen = new Set<string>();
      for (const entry of raw as unknown[]) {
        if (typeof entry !== 'object' || entry === null) continue;
        const r = entry as Record<string, unknown>;
        const ns = r.naturalSize as Record<string, unknown> | null | undefined;
        if (
          typeof r.id !== 'string' ||
          r.id.length === 0 ||
          seen.has(r.id) ||
          typeof r.name !== 'string' ||
          typeof r.blob !== 'string' ||
          !/^[0-9a-f]{64}$/i.test(r.blob) ||
          typeof r.mime !== 'string' ||
          typeof r.bytes !== 'number' ||
          !Number.isFinite(r.bytes) ||
          r.bytes < 0 ||
          (r.sourceKind !== 'image' && r.sourceKind !== 'pdf') ||
          typeof r.createdAt !== 'number' ||
          !Number.isFinite(r.createdAt) ||
          typeof ns !== 'object' ||
          ns === null ||
          typeof ns.w !== 'number' ||
          !Number.isFinite(ns.w) ||
          ns.w <= 0 ||
          typeof ns.h !== 'number' ||
          !Number.isFinite(ns.h) ||
          ns.h <= 0
        ) {
          continue;
        }
        seen.add(r.id);
        out.push({
          id: r.id,
          name: r.name,
          blob: r.blob,
          mime: r.mime,
          bytes: r.bytes,
          sourceKind: r.sourceKind,
          naturalSize: { w: ns.w, h: ns.h },
          createdAt: r.createdAt,
        });
      }
      return out;
    },
  },
  // endregion B4
  // B9
  'library.view': testEnumRule(['grid', 'list'] as const, 'grid'),
  'library.sort': {
    defaultValue: { by: 'edited', dir: 'desc' },
    parse(raw: unknown) {
      const by = typeof raw === 'object' && raw !== null && 'by' in raw ? raw.by : undefined;
      const dir = typeof raw === 'object' && raw !== null && 'dir' in raw ? raw.dir : undefined;
      if (
        (by === 'edited' || by === 'created' || by === 'title') &&
        (dir === 'asc' || dir === 'desc')
      ) {
        return { by, dir };
      }
      return { by: 'edited', dir: 'desc' };
    },
  },
  'library.sidebarCollapsed': testBoolRule(false),
  'library.recents': {
    defaultValue: [],
    parse(raw: unknown) {
      if (!Array.isArray(raw)) return [];
      const recents = new Map<string, number>();
      for (const entry of raw as unknown[]) {
        if (
          typeof entry !== 'object' ||
          entry === null ||
          !('notebookId' in entry) ||
          typeof entry.notebookId !== 'string' ||
          !('openedAt' in entry) ||
          typeof entry.openedAt !== 'number' ||
          !Number.isFinite(entry.openedAt)
        )
          continue;
        recents.set(entry.notebookId, Math.max(recents.get(entry.notebookId) ?? 0, entry.openedAt));
      }
      return [...recents]
        .map(([notebookId, openedAt]) => ({ notebookId, openedAt }))
        .sort((a, b) => b.openedAt - a.openedAt)
        .slice(0, 50);
    },
  },
  'library.recoveredDismissed': {
    defaultValue: [],
    parse(raw: unknown) {
      return Array.isArray(raw)
        ? [...new Set((raw as unknown[]).filter((id): id is string => typeof id === 'string'))]
        : [];
    },
  },
  // region B12
  'palm.fingerDrawTipShown': testBoolRule(false),
  'diagnostics.hud': testBoolRule(false),
  // endregion B12
  // region Q1
  // Q1: diagnostics.prediction (true)
  'diagnostics.prediction': testBoolRule(true),
  // endregion Q1
  // region B14
  'pwa.installDismissed': testBoolRule(false),
  'pwa.installRemindAfter': {
    defaultValue: null,
    parse: (raw: unknown): number | null =>
      typeof raw === 'number' && Number.isFinite(raw) ? raw : null,
  },
  // endregion B14
  // region B3x
  'tape.lassoFilter': testBoolRule(true),
  'zoomBox.magnification': {
    defaultValue: 2.5,
    parse: (raw: unknown): number =>
      typeof raw === 'number' && Number.isFinite(raw) ? Math.min(4, Math.max(1.5, raw)) : 2.5,
  },
  'zoomBox.autoAdvance': testBoolRule(true),
  // endregion B3x
  // region B7
  'pdf.pendingImports': {
    defaultValue: [],
    parse: (raw: unknown): readonly unknown[] =>
      Array.isArray(raw) && raw.length > 0 ? (raw as readonly unknown[]) : [],
  },
  // endregion B7
  // region B8
  'audio.playbackRate': {
    defaultValue: 1,
    parse(raw: unknown): 0.5 | 0.75 | 1 | 1.25 | 1.5 | 2 {
      return raw === 0.5 || raw === 0.75 || raw === 1 || raw === 1.25 || raw === 1.5 || raw === 2
        ? raw
        : 1;
    },
  },
  // endregion B8
  // region B10
  'recognition.model': {
    defaultValue: null,
    parse(raw: unknown) {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
      const r = raw as Record<string, unknown>;
      return typeof r.id === 'string' &&
        r.id.length > 0 &&
        typeof r.revision === 'string' &&
        r.revision.length > 0 &&
        typeof r.bytes === 'number' &&
        Number.isFinite(r.bytes) &&
        r.bytes >= 0 &&
        typeof r.installedAt === 'number' &&
        Number.isFinite(r.installedAt)
        ? { id: r.id, revision: r.revision, bytes: r.bytes, installedAt: r.installedAt }
        : null;
    },
  },
  // endregion B10
  // region B13
  'appearance.theme': testEnumRule(['system', 'light', 'dark'] as const, 'system'),
  'appearance.reduceTransparency': testBoolRule(false),
  'tips.enabled': testBoolRule(true),
  'tips.shown': {
    defaultValue: [],
    parse(raw: unknown): readonly string[] {
      return Array.isArray(raw)
        ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        : [];
    },
  },
  'onboarding.progress': {
    defaultValue: [],
    parse(raw: unknown): readonly string[] {
      return Array.isArray(raw)
        ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        : [];
    },
  },
  'onboarding.completed': testBoolRule(false),
  'onboarding.welcomeCopies': {
    defaultValue: [],
    parse(raw: unknown): readonly string[] {
      return Array.isArray(raw)
        ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0))]
        : [];
    },
  },
  // endregion B13
  // region C4
  'selection.smartGuides': testBoolRule(true),
  // endregion C4
};

function isTestDeviceKey(key: string): key is TestDeviceSettingKey {
  return Object.prototype.hasOwnProperty.call(TEST_DEVICE_RULES, key);
}

function createInMemoryDeviceSettings(
  peer: BroadcastPeer<TestDeviceBroadcastMessage>,
  sharedStore: Map<TestDeviceSettingKey, unknown>,
): { readonly device: TestDeviceSettingsStore; dispose(): void } {
  const localValues = new Map<TestDeviceSettingKey, unknown>();
  for (const [k, v] of sharedStore.entries()) {
    if (isTestDeviceKey(k)) {
      localValues.set(k, TEST_DEVICE_RULES[k].parse(v));
    }
  }

  const emitters = new Map<TestDeviceSettingKey, Emitter>();
  let disposed = false;

  const notify = (key: TestDeviceSettingKey): void => {
    if (!disposed) {
      emitters.get(key)?.emit();
    }
  };

  const unsub = peer.subscribe((msg) => {
    if (disposed || !isTestDeviceKey(msg.key)) return;
    const key = msg.key;
    const rule = TEST_DEVICE_RULES[key];
    const prev = localValues.has(key)
      ? (localValues.get(key) as TestDeviceSettingValueMap[typeof key])
      : rule.defaultValue;
    const raw = sharedStore.get(key);
    let next: TestDeviceSettingValueMap[typeof key];
    if (raw === undefined) {
      localValues.delete(key);
      next = rule.defaultValue;
    } else {
      next = rule.parse(raw);
      localValues.set(key, next);
    }
    if (!Object.is(prev, next)) {
      notify(key);
    }
  });

  const device: TestDeviceSettingsStore = {
    get<K extends TestDeviceSettingKey>(key: K): TestDeviceSettingValueMap[K] {
      if (localValues.has(key)) {
        return localValues.get(key) as TestDeviceSettingValueMap[K];
      }
      return TEST_DEVICE_RULES[key].defaultValue;
    },

    set<K extends TestDeviceSettingKey>(
      key: K,
      value: TestDeviceSettingValueMap[K],
    ): Promise<void> {
      const rule = TEST_DEVICE_RULES[key];
      const parsed = rule.parse(value);
      const prev = localValues.has(key)
        ? (localValues.get(key) as TestDeviceSettingValueMap[K])
        : rule.defaultValue;

      if (Object.is(parsed, rule.defaultValue)) {
        localValues.delete(key);
        sharedStore.delete(key);
      } else {
        localValues.set(key, parsed);
        sharedStore.set(key, parsed);
      }
      if (!Object.is(prev, parsed)) {
        notify(key);
      }
      peer.post({ key });
      return Promise.resolve();
    },

    reset(key: TestDeviceSettingKey): Promise<void> {
      const rule = TEST_DEVICE_RULES[key];
      const prev = localValues.has(key)
        ? (localValues.get(key) as TestDeviceSettingValueMap[typeof key])
        : rule.defaultValue;
      localValues.delete(key);
      sharedStore.delete(key);
      if (!Object.is(prev, rule.defaultValue)) {
        notify(key);
      }
      peer.post({ key });
      return Promise.resolve();
    },

    subscribe(key: TestDeviceSettingKey, cb: () => void): Unsubscribe {
      let em = emitters.get(key);
      if (!em) {
        em = createEmitter();
        emitters.set(key, em);
      }
      return em.subscribe(cb);
    },
  };

  return {
    device,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsub();
      for (const em of emitters.values()) {
        em.clear();
      }
      emitters.clear();
    },
  };
}

export interface CreateTestServicesOptions {
  readonly dbName?: string;
  readonly indexedDB?: IDBFactory;
  readonly clock?: FakeClock;
  readonly frames?: ManualFrames;
  readonly ids?: IdFactory;
  readonly bridge?: PlatformBridge;
  readonly docBroadcastHub?: MemoryBroadcastHub<DocsMessage>;
  readonly deviceBroadcastHub?: MemoryBroadcastHub<TestDeviceBroadcastMessage>;
  readonly sharedDeviceStore?: Map<TestDeviceSettingKey, unknown>;
  readonly onBlocked?: () => void;
  readonly onProblem?: (problem: StorageProblem) => void;
  readonly appVersion?: string;
}

export interface TestServicesHandle {
  readonly services: TestServices;
  readonly dispose: () => Promise<void>;
  readonly clock: FakeClock;
  readonly frames: ManualFrames;
  readonly bridge: FakeBridge | PlatformBridge;
  readonly faultyIdb: FaultyIdbController;
  readonly idle: TestIdleGateHandle; // B14
  readonly docBroadcastHub: MemoryBroadcastHub<DocsMessage>;
  readonly deviceBroadcastHub: MemoryBroadcastHub<TestDeviceBroadcastMessage>;
  setCurrentNotebookId(notebookId: string | null): void;
}

/**
 * Creates a deterministic in-memory `TestServices` bundle over `fake-indexeddb`, `fakeClock`,
 * `manualFrames`, `memoryBroadcast`, and in-memory `DeviceSettings` (`src/test/services.ts`, B2w §7).
 */
export async function createTestServices(
  options: CreateTestServicesOptions = {},
): Promise<TestServicesHandle> {
  const clock = options.clock ?? createFakeClock();
  const frames = options.frames ?? createManualFrames();
  const ids = options.ids ?? createIdFactory();
  const bridge = options.bridge ?? createFakeBridge();
  const faultyIdb = createFaultyIdb(options.indexedDB);
  const docBroadcastHub = options.docBroadcastHub ?? createMemoryBroadcastHub<DocsMessage>();
  const deviceBroadcastHub =
    options.deviceBroadcastHub ?? createMemoryBroadcastHub<TestDeviceBroadcastMessage>();
  const sharedDeviceStore = options.sharedDeviceStore ?? new Map<TestDeviceSettingKey, unknown>();

  const store = await openLocalStore({
    ...(options.dbName !== undefined ? { name: options.dbName } : {}),
    indexedDB: faultyIdb.indexedDB,
    clock,
    ...(options.onBlocked !== undefined ? { onBlocked: options.onBlocked } : {}),
    ...(options.onProblem !== undefined ? { onProblem: options.onProblem } : {}),
  });

  const deviceInfo = await loadDevice(store, {
    clock,
    ids,
    ...(options.onProblem !== undefined ? { onProblem: options.onProblem } : {}),
  });

  const scheduler = createScheduler({ clock, frames });
  const origins = createOriginRegistry();
  const broadcast = docBroadcastHub.connect();
  const devicePeer = deviceBroadcastHub.connect();
  const docStore = createDocStore({
    store,
    scheduler,
    hlc: deviceInfo.hlc,
    clock,
    broadcast,
    origins,
    frames,
    ...(options.onProblem !== undefined ? { onProblem: options.onProblem } : {}),
  });
  const blobStore = createBlobStore({ store, clock });

  const model: ModelContext = {
    origins,
    hlc: deviceInfo.hlc,
    clock,
    ids,
    deviceId: deviceInfo.deviceId,
    isReadOnly: (id) => docStore.isReadOnly(id),
  };

  const [libDoc, prefsDoc] = await Promise.all([docStore.open('lib'), docStore.open('prefs')]);
  const libraryAccessor = libraryOf(libDoc, model);
  const prefsAccessor = prefsOf(prefsDoc, model);
  const deviceHandle = createInMemoryDeviceSettings(devicePeer, sharedDeviceStore);

  let currentNotebookId: string | null = null;
  let lastNotebookId: string | null = null;
  const sessionEmitter = createEmitter();

  const session: TestAppSession = {
    get currentNotebookId(): string | null {
      return currentNotebookId;
    },
    get lastNotebookId(): string | null {
      return lastNotebookId;
    },
    subscribe(cb: () => void): Unsubscribe {
      return sessionEmitter.subscribe(cb);
    },
  };

  const actionMap = new Map<TestStorageActionKind, { token: symbol; run: () => Promise<void> }>();
  const storageActions: TestStorageActions = {
    register(kind, run): Unsubscribe {
      const token = Symbol(kind);
      actionMap.set(kind, { token, run });
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (actionMap.get(kind)?.token === token) {
          actionMap.delete(kind);
        }
      };
    },
  };

  const pinEntries = new Set<{ provider: TestBlobPinProvider }>();
  const blobPins: TestBlobPins = {
    register(provider): Unsubscribe {
      const entry = { provider };
      pinEntries.add(entry);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        pinEntries.delete(entry);
      };
    },
    async collect(): Promise<Set<string>> {
      const lists = await Promise.all([...pinEntries].map(async (e) => e.provider()));
      const out = new Set<string>();
      for (const l of lists) {
        for (const h of l) {
          out.add(h);
        }
      }
      return out;
    },
  };

  const exportNotebook = async (explicitId?: string): Promise<void> => {
    let target = explicitId !== undefined ? libraryAccessor.notebooks.get(explicitId) : null;
    if (explicitId === undefined) {
      if (currentNotebookId !== null) {
        const cur = libraryAccessor.notebooks.get(currentNotebookId);
        if (cur && !isPurgeValid(cur)) {
          target = cur;
        }
      }
      if (!target && lastNotebookId !== null) {
        const last = libraryAccessor.notebooks.get(lastNotebookId);
        if (last && !isPurgeValid(last) && !isTrashed(last)) {
          target = last;
        }
      }
      if (!target) {
        const live = libraryAccessor.notebooks.list();
        const sorted = [...live].sort((a, b) => {
          const modA = a.lastModifiedMs ?? a.createdAt.ms;
          const modB = b.lastModifiedMs ?? b.createdAt.ms;
          if (modB !== modA) return modB - modA;
          const hlcCmp = compareHlc(b.createdAt, a.createdAt);
          if (hlcCmp !== 0) return hlcCmp;
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
        target = sorted[0] ?? null;
      }
    }
    if (!target || isPurgeValid(target)) {
      return;
    }

    const raceTimeout = async <T>(
      work: Promise<T>,
    ): Promise<{ ok: true; value: T } | { ok: false; reason: 'timeout' | 'error' }> => {
      const holder: { cancel: (() => void) | null } = { cancel: null };
      const tProm = new Promise<{ ok: false; reason: 'timeout' }>((res) => {
        holder.cancel = scheduleClockTimer(clock, 2_000, () => {
          res({ ok: false, reason: 'timeout' });
        });
      });
      const vProm = work.then(
        (value) => ({ ok: true as const, value }),
        () => ({ ok: false as const, reason: 'error' as const }),
      );
      try {
        return await Promise.race([vProm, tProm]);
      } finally {
        holder.cancel?.();
      }
    };

    const docs: NenDocInput[] = [];
    const blobs: NenBlobInput[] = [];
    const omitted: NenOmittedEntry[] = [];
    const nbId = notebookDocId(target.id);
    let timedOut = false;
    const rawOpen = docStore.open(nbId);
    rawOpen.then(
      () => {
        if (timedOut) docStore.release(nbId);
      },
      () => undefined,
    );
    const nbRes = await raceTimeout(rawOpen);
    let pageIds: string[] = [];
    let assets: { sha256: string; mime: string }[] = [];

    if (!nbRes.ok) {
      timedOut = true;
      omitted.push({ kind: 'doc', docId: nbId, reason: nbRes.reason });
    } else {
      try {
        const nbAcc = notebookOf(nbRes.value, model);
        pageIds = nbAcc.pages.list({ includeTrashed: true }).map((p) => p.id);
        assets = nbAcc.assets().map((a) => ({ sha256: a.sha256, mime: a.mime }));
        docs.push({ docId: nbId, state: await docStore.exportState(nbId) });
      } finally {
        docStore.release(nbId);
      }
    }

    for (const pid of pageIds) {
      const pgId = pageDocId(pid);
      const pgRes = await raceTimeout(docStore.exportState(pgId));
      if (pgRes.ok) {
        docs.push({ docId: pgId, state: pgRes.value });
      } else {
        omitted.push({ kind: 'doc', docId: pgId, reason: pgRes.reason });
      }
    }

    for (const asset of assets) {
      const bRes = await raceTimeout(blobStore.get(asset.sha256));
      if (!bRes.ok) {
        omitted.push({ kind: 'blob', sha256: asset.sha256, reason: bRes.reason });
        continue;
      }
      if (bRes.value === null) {
        omitted.push({ kind: 'blob', sha256: asset.sha256, reason: 'missing' });
        continue;
      }
      const abRes = await raceTimeout(bRes.value.arrayBuffer());
      if (!abRes.ok) {
        omitted.push({ kind: 'blob', sha256: asset.sha256, reason: abRes.reason });
        continue;
      }
      blobs.push({
        sha256: asset.sha256,
        mime: asset.mime || bRes.value.type || 'application/octet-stream',
        data: new Uint8Array(abRes.value),
      });
    }

    const exportedAt = clock.now();
    const writeNen = await loadNenWriter();
    const outBlob = await writeNen({
      entry: target,
      docs,
      blobs,
      appVersion: options.appVersion ?? '0.1.0',
      exportedAt,
      omitted,
    });
    const cleanTitle = target.title.replace(/[/\\:*?"<>|]+/g, ' ').trim();
    const fileName =
      cleanTitle.length > 0
        ? `${cleanTitle}.nen`
        : `NotEnoughNotes-${new Date(exportedAt).toISOString().slice(0, 10)}.nen`;
    await bridge.saveFile(outBlob, fileName);
  };

  const idle = createTestIdleGate(); // B14
  const audio = createAudioService({
    store,
    docStore,
    blobStore,
    library: libraryAccessor,
    model,
    scheduler,
    bridge,
    idle,
    clock,
    ids,
    device: deviceHandle.device,
    autoRecover: false,
  }); // B8

  let disposePromise: Promise<void> | null = null;
  const dispose = (): Promise<void> => {
    if (disposePromise !== null) {
      return disposePromise;
    }
    disposePromise = (async () => {
      await audio.dispose(); // B8
      sessionEmitter.clear();
      actionMap.clear();
      pinEntries.clear();
      deviceHandle.dispose();
      try {
        if (!store.closed) {
          await docStore.flush();
        }
      } catch {
        // Ignore closed store errors during test teardown.
      }
      docStore.release('lib');
      docStore.release('prefs');
      docStore.destroy();
      broadcast.close();
      devicePeer.close();
      store.close();
    })();
    return disposePromise;
  };

  const services: TestServices = {
    ...createEditorRegistries(),
    audio, // B8
    bridge,
    store,
    deviceId: deviceInfo.deviceId,
    clock,
    ids,
    hlc: deviceInfo.hlc,
    scheduler,
    origins,
    docStore,
    blobStore,
    broadcast,
    model,
    library: {
      doc: libDoc,
      accessor: libraryAccessor,
    },
    prefs: {
      doc: prefsDoc,
      accessor: prefsAccessor,
    },
    device: deviceHandle.device,
    session,
    storageActions,
    blobPins,
    exportNotebook,
    idle, // B14
    keymap: createTestKeymap(), // B12
    dispose,
  };

  return {
    services,
    dispose,
    clock,
    frames,
    bridge,
    faultyIdb,
    idle, // B14
    docBroadcastHub,
    deviceBroadcastHub,
    setCurrentNotebookId(notebookId: string | null): void {
      const nextLast = notebookId ?? lastNotebookId;
      if (notebookId !== currentNotebookId || nextLast !== lastNotebookId) {
        currentNotebookId = notebookId;
        lastNotebookId = nextLast;
        sessionEmitter.emit();
      }
    },
  };
}

/**
 * Decodes a `.ybin` update V2 payload into a scratch `Y.Doc` using `Y.applyUpdateV2` and returns
 * the page stroke IDs and notebook page IDs (`src/test` is permitted to import `yjs` directly).
 */
export function inspectDecodedNenDoc(
  docId: DocId,
  stateV2: Uint8Array,
  model: ModelContext,
): {
  readonly strokeIds?: readonly string[];
  readonly pageIds?: readonly string[];
} {
  const scratch = new Y.Doc({ guid: docId, gc: true });
  try {
    Y.applyUpdateV2(scratch, stateV2, LOAD_ORIGIN);
    if (docId.startsWith('pg:')) {
      return { strokeIds: pageOf(scratch, model).strokeIds() };
    }
    if (docId.startsWith('nb:')) {
      return {
        pageIds: notebookOf(scratch, model)
          .pages.list({ includeTrashed: true })
          .map((p) => p.id),
      };
    }
    return {};
  } finally {
    scratch.destroy();
  }
}

/**
 * Unpacks a `.nen` ZIP `Blob` in tests using standard `DataView` + `DecompressionStream`
 * (`deflate-raw`) so callers in `src/app/` never import `fflate` directly.
 */
export async function unzipNenForTest(blob: Blob): Promise<Record<string, Uint8Array>> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();

  let eocdOffset = -1;
  const minEocd = Math.max(0, bytes.byteLength - 65_558);
  for (let i = bytes.byteLength - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('unzipNenForTest: missing ZIP end-of-central-directory record');
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdPos = view.getUint32(eocdOffset + 16, true);
  const out: Record<string, Uint8Array> = {};

  for (let idx = 0; idx < entryCount; idx++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) {
      throw new Error(`unzipNenForTest: invalid central directory header at ${String(cdPos)}`);
    }
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOffset = view.getUint32(cdPos + 42, true);
    const name = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));

    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compSlice = bytes.slice(dataStart, dataStart + compSize);

    if (method === 0) {
      out[name] = compSlice;
    } else if (method === 8) {
      const stream = new Blob([compSlice])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      const inflated = await new Response(stream).arrayBuffer();
      out[name] = new Uint8Array(inflated);
    } else {
      throw new Error(`unzipNenForTest: unsupported ZIP compression method ${String(method)}`);
    }

    cdPos += 46 + nameLen + extraLen + commentLen;
  }

  return out;
}
