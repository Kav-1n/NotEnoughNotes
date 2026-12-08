import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteFromTrash } from '@/app/library/trash';
import { createAppServices, notifyServicesFirstRender, type AppServices } from '@/app/services';
import { resetStatusStore } from '@/app/status';
import { sha256Hex } from '@/lib/sha256';
import { isTrashed, notebookDocId, notebookOf, pageDocId, pageOf, type DocId } from '@/model';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import { loadDevice, openLocalStore, type DocsMessage, type LocalStore } from '@/storage';
import { BLOB_TOUCHED_GRACE_MS, BLOB_UNREF_RETENTION_MS } from '@/storage/blobGc';
import type * as PurgeModule from '@/storage/purge';
import type { AuthAccount, SyncEngine, SyncHandle } from '@/sync';
import { AUTH_META_KEY, type WebTokenAuth } from '@/sync/auth';
import { IDLE_FOR_MS } from '@/sync/auth/renewal';
import { USERINFO_TIMEOUT_MS } from '@/sync/auth/webTokenAuth';
import {
  createFakeDrive,
  type FakeDrive,
  type FakeFileView,
  type FakeRequestLogEntry,
} from '@/sync/testing/fakeDrive';
import { createFakeLockManager, createStatusChannelHub } from '@/sync/testing/fakes';
import { createSeededIds } from '@/sync/testing/prng';
import { WRITE_ROUTES } from '@/sync/testing/simulator';
import {
  createFakeClock,
  createIsolatedIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
  type FakeClock,
} from '@/test/data';
import { createTestServices } from '@/test/services';
import { strokeBytes, yieldTurn } from '@/test/sync/devices';
import {
  createTestSyncPlatform,
  drainPromise,
  drainUntil,
  seedTestSignIn,
  TEST_SYNC_ORIGIN,
  type DrainOptions,
  type TestSyncPlatform,
} from '@/test/syncHandle';
import { t } from '@/ui/strings';
import { composeSync } from './compose';
import type { SyncComposition } from './lazy';
import { syncText } from './strings';
import { createSyncControls } from './ui/controls';

/**
 * B11w integration tests and invariants (spec "Tests", lines 301-306): real B2w services (`createTestServices`, or
 * `createAppServices` where the real B14 idle gate matters), composed through `composeSync` exactly as compose step 6
 * does, against one FakeDrive and one fake clock shared by every device in a test.
 */

installUnhandledRejectionGuard();

/** Every local purge sweep (`reconcilePurges`) any device runs, and the recovered title its caller passes. */
const sweeps = vi.hoisted(() => ({ stores: [] as unknown[], titles: [] as string[] }));

vi.mock('@/storage/purge', async (importOriginal) => {
  const actual = await importOriginal<typeof PurgeModule>();
  return {
    ...actual,
    reconcilePurges: (...args: Parameters<typeof actual.reconcilePurges>) => {
      sweeps.stores.push(args[0].store);
      sweeps.titles.push(args[1].recoveredTitle('Bio'));
      return actual.reconcilePurges(...args);
    },
  };
});

const CLIENT_ID = 'b11w-integration.apps.googleusercontent.com';
const ACCOUNT: AuthAccount = { sub: 'sub-int', email: 'int@example.com' };
const OTHER: AuthAccount = { sub: 'sub-other', email: 'other@example.com' };
const SECOND = 1_000;
const MINUTE = 60_000;
/** Real-time budget per test: some tests move the fake clock through many minutes of engine work. */
const LONG = 60_000;

interface World {
  readonly clock: FakeClock;
  readonly drive: FakeDrive;
  readonly pumps: (() => void)[];
  readonly pump: () => void;
  readonly drain: DrainOptions;
}

interface Device {
  readonly name: string;
  readonly services: AppServices;
  readonly bridge: FakeBridge;
  readonly platform: TestSyncPlatform;
}

interface Composed {
  readonly composition: SyncComposition;
  readonly auth: WebTokenAuth;
  readonly sync: SyncHandle;
  readonly engine: SyncEngine;
}

interface Notebook {
  readonly notebookId: string;
  readonly pageId: string;
}

type ManagedDoc = Awaited<ReturnType<AppServices['docStore']['open']>>;

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

function required<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`${label} is missing`);
  }
  return value;
}

function createWorld(): World {
  const clock = createFakeClock();
  const drive = createFakeDrive({ clock });
  const pumps: (() => void)[] = [];
  const pump = (): void => {
    for (const step of pumps) {
      step();
    }
  };
  return { clock, drive, pumps, pump, drain: { clock, pump } };
}

/** One device's browser facilities: its own status channel hub and Web Locks (each device leads its own tabs). */
function platformFor(w: World, name: string): TestSyncPlatform {
  return createTestSyncPlatform({
    drive: w.drive,
    clock: w.clock,
    hub: createStatusChannelHub(),
    locks: createFakeLockManager().provider(`tab-${name}`),
  });
}

/** A device over B2w's `createTestServices` (its idle gate is the always-idle test fake). */
async function addDevice(w: World, name: string, seed: number): Promise<Device> {
  const bridge = createFakeBridge();
  const idb = createIsolatedIdb(`b11w-int-${name}`);
  const handle = await createTestServices({
    indexedDB: idb.indexedDB,
    dbName: idb.name,
    bridge,
    clock: w.clock,
    ids: createSeededIds(seed),
  });
  cleanups.push(() => handle.dispose());
  w.pumps.push(() => {
    handle.frames.step();
  });
  return { name, services: handle.services, bridge, platform: platformFor(w, name) };
}

/** A device over the app's own `createAppServices`: the real B14 idle gate and the first-render GC (one per test). */
async function addAppDevice(w: World, name: string, seed: number): Promise<Device> {
  resetStatusStore();
  const bridge = createFakeBridge();
  const idb = createIsolatedIdb(`b11w-int-${name}`);
  const frames = createManualFrames();
  const ids = createSeededIds(seed);
  const store = await openLocalStore({ name: idb.name, indexedDB: idb.indexedDB, clock: w.clock });
  const device = await loadDevice(store, { clock: w.clock, ids });
  const services = await createAppServices({
    store,
    device,
    bridge,
    clock: w.clock,
    ids,
    frames,
    broadcast: createMemoryBroadcastHub<DocsMessage>().connect(),
  });
  cleanups.push(async () => {
    await services.dispose();
    resetStatusStore();
  });
  w.pumps.push(() => {
    frames.step();
  });
  return { name, services, bridge, platform: platformFor(w, name) };
}

async function composeDevice(w: World, d: Device): Promise<Composed> {
  const composition = await drainPromise(
    composeSync(d.services, {
      platform: d.platform,
      clientId: CLIENT_ID,
      redirectUri: `${TEST_SYNC_ORIGIN}/`,
      redirectResult: undefined,
      appVersion: '9.9.9',
      installUi: false,
    }),
    w.drain,
  );
  cleanups.push(() => drainPromise(composition.dispose(), w.drain));
  const sync = required(composition.sync, 'sync');
  return { composition, auth: required(composition.auth, 'auth'), sync, engine: sync.engine };
}

/** Stores a redirect's sign-in for `account`, composes the device and waits for its first full cycle. */
async function signedIn(
  w: World,
  d: Device,
  options: { readonly account?: AuthAccount; readonly expiresInMs?: number } = {},
): Promise<Composed> {
  await seedTestSignIn(d.services.store, w.drive, options.account ?? ACCOUNT, {
    now: w.clock.now(),
    ...(options.expiresInMs !== undefined ? { expiresInMs: options.expiresInMs } : {}),
  });
  const composed = await composeDevice(w, d);
  await until(w, () => composed.engine.status().state === 'synced', `${d.name} synced`);
  return composed;
}

function until(
  w: World,
  done: () => boolean,
  label: string,
  extra: Pick<DrainOptions, 'turnsPerRound' | 'stepMs' | 'maxRounds'> = {},
): Promise<void> {
  return drainUntil(done, { ...w.drain, label, ...extra });
}

/** Pumps `turns` turns (frames, due timers, IndexedDB), moving the clock 500 ms after each quiet round. */
async function settle(w: World, turns = 200): Promise<void> {
  let seen = 0;
  await drainUntil(() => (seen += 1) > turns, w.drain);
}

/** Moves the fake clock `ms` forward in `step` slices, letting frames, timers and IndexedDB run after each. */
async function elapse(w: World, ms: number, step = SECOND): Promise<void> {
  let remaining = ms;
  while (remaining > 0) {
    const slice = Math.min(step, remaining);
    w.clock.advance(slice);
    remaining -= slice;
    for (let turn = 0; turn < 40; turn++) {
      w.pump();
      w.clock.advance(0);
      await yieldTurn();
    }
  }
}

async function eventually(w: World, check: () => Promise<boolean>, label: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (await check()) {
      return;
    }
    await elapse(w, SECOND);
  }
  throw new Error(`eventually: ${label} did not hold`);
}

/** The real B14 gate turns idle 150 ms (real time) after the last contact or save. */
async function waitForIdle(w: World, d: Device): Promise<void> {
  await vi.waitFor(
    () => {
      w.pump();
      w.clock.advance(0);
      expect(d.services.idle.isIdle()).toBe(true);
    },
    { timeout: 5_000, interval: 20 },
  );
}

/** Opens `docId`, runs `fn`, then flushes and releases it (as the editor does). */
async function edit<T>(w: World, d: Device, docId: DocId, fn: (doc: ManagedDoc) => T): Promise<T> {
  const { docStore } = d.services;
  const doc = await drainPromise(docStore.open(docId), w.drain);
  try {
    return fn(doc);
  } finally {
    await drainPromise(docStore.flush(), w.drain);
    docStore.release(docId);
  }
}

/** A notebook with one page, as the Library's "New notebook" creates it. */
async function createNotebook(w: World, d: Device, title: string): Promise<Notebook> {
  const { library, docStore, model } = d.services;
  const notebookId = library.accessor.notebooks.create({ title }).id;
  await drainPromise(docStore.flush(), w.drain);
  const pageId = await edit(w, d, notebookDocId(notebookId), (doc) => {
    const notebook = notebookOf(doc, model);
    notebook.ensureMeta({ notebookId });
    return notebook.pages.create().id;
  });
  await edit(w, d, pageDocId(pageId), (doc) => {
    pageOf(doc, model).ensureMeta({ notebookId, pageId });
  });
  return { notebookId, pageId };
}

function addStroke(w: World, d: Device, pageId: string, strokeId: string): Promise<void> {
  return edit(w, d, pageDocId(pageId), (doc) => {
    pageOf(doc, d.services.model).setStroke(strokeId, strokeBytes(strokeId));
  });
}

/** Stroke bytes by id (ids sorted) on a page as `d` sees it. */
function strokeMap(w: World, d: Device, pageId: string): Promise<Record<string, Uint8Array>> {
  return edit(w, d, pageDocId(pageId), (doc) => {
    const page = pageOf(doc, d.services.model);
    const out: Record<string, Uint8Array> = {};
    for (const id of [...page.strokeIds()].sort()) {
      const bytes = page.stroke(id);
      if (bytes !== null) {
        out[id] = bytes;
      }
    }
    return out;
  });
}

async function strokeIds(w: World, d: Device, pageId: string): Promise<string[]> {
  return Object.keys(await strokeMap(w, d, pageId));
}

function notebooksOf(d: Device): { id: string; title: string; trashed: boolean }[] {
  return d.services.library.accessor.notebooks
    .list({ includeTrashed: true })
    .map((entry) => ({ id: entry.id, title: entry.title, trashed: isTrashed(entry) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Every notebook entry (trashed or not) and the stroke ids of `pageIds`. */
async function snapshot(
  w: World,
  d: Device,
  pageIds: readonly string[],
): Promise<{ notebooks: ReturnType<typeof notebooksOf>; pages: Record<string, string[]> }> {
  const pages: Record<string, string[]> = {};
  for (const pageId of pageIds) {
    pages[pageId] = await strokeIds(w, d, pageId);
  }
  return { notebooks: notebooksOf(d), pages };
}

/** A synced notebook "Kept" with stroke `kept-1`, every change on Drive. */
async function keptNotebook(w: World, d: Device, c: Composed): Promise<Notebook> {
  const kept = await createNotebook(w, d, 'Kept');
  await addStroke(w, d, kept.pageId, 'kept-1');
  await syncNow(w, c.engine);
  await until(w, () => pending(c.engine) === 0, 'kept pushed');
  return kept;
}

function pending(engine: SyncEngine): number {
  const status = engine.status();
  return status.pendingChanges + status.pendingFiles;
}

function syncNow(w: World, engine: SyncEngine): Promise<void> {
  return drainPromise(engine.syncNow(), w.drain);
}

function codes(composition: SyncComposition): string[] {
  return composition.diagnostics.entries().map((entry) => entry.code);
}

function isNotebookFile(file: FakeFileView, notebookId: string): boolean {
  const props = file.appProperties;
  const ofNotebook = props.nb === notebookId || props.doc === notebookDocId(notebookId);
  return ofNotebook && (props.k === 'log' || props.k === 'snap');
}

/** The notebook's log and snapshot files on Drive, trashed ones included (hard-deleted ones are gone). */
function syncFiles(w: World, notebookId: string, sub = ACCOUNT.sub): FakeFileView[] {
  return w.drive.files(sub).filter((file) => isNotebookFile(file, notebookId));
}

function writes(w: World): FakeRequestLogEntry[] {
  return w.drive.requests.filter((entry) => WRITE_ROUTES.has(entry.route));
}

function deletes(w: World): FakeRequestLogEntry[] {
  return w.drive.requests.filter((entry) => entry.route === 'delete');
}

/** S7: the notebook's Drive files are all still there: none trashed, none hard-deleted. */
function expectDriveUntouched(w: World, notebookId: string): void {
  const live = syncFiles(w, notebookId);
  const everWritten = w.drive
    .files(ACCOUNT.sub, { includeDeleted: true })
    .filter((file) => isNotebookFile(file, notebookId));
  expect(live.length).toBeGreaterThan(0);
  expect(live.map((file) => file.id).sort()).toEqual(everWritten.map((file) => file.id).sort());
  expect(live.filter((file) => file.trashed || file.effectiveTrashed)).toEqual([]);
}

function readBinding(store: LocalStore): Promise<unknown> {
  return store.tx(['meta'], 'readonly', (tx) => tx.objectStore('meta').get('sync.binding'));
}

function readAuthMeta(store: LocalStore): Promise<unknown> {
  return store.tx(['meta'], 'readonly', (tx) => tx.objectStore('meta').get(AUTH_META_KEY));
}

async function putBlobSync(store: LocalStore, sha: string): Promise<void> {
  await store.tx(['blobSync'], 'readwrite', async (tx) => {
    await tx
      .objectStore('blobSync')
      .put({ state: 'local', owners: [], lazy: false, attempts: 0 }, sha);
  });
}

/** An unreferenced blob created now (age it by moving the clock past retention and grace). */
async function agedBlob(w: World, d: Device, byte: number): Promise<string> {
  const bytes = new Uint8Array([byte, byte + 1, byte + 2]);
  const sha = await sha256Hex(bytes);
  await d.services.store.tx(
    ['blobs'],
    'readwrite',
    async (tx) => {
      await tx.objectStore('blobs').put({
        hash: sha,
        data: new Blob([bytes], { type: 'image/png' }),
        mime: 'image/png',
        bytes: bytes.byteLength,
        createdAt: w.clock.now(),
        touchedAt: w.clock.now(),
      });
    },
    { durability: 'strict' },
  );
  return sha;
}

describe('B11w integration through composeSync', () => {
  it(
    'two signed-in devices converge',
    async () => {
      const w = createWorld();
      const a = await addDevice(w, 'a', 11);
      const b = await addDevice(w, 'b', 12);
      const ca = await signedIn(w, a);
      const cb = await signedIn(w, b);

      const shared = await createNotebook(w, a, 'Shared');
      await addStroke(w, a, shared.pageId, 'a-1');
      await syncNow(w, ca.engine);
      await until(w, () => pending(ca.engine) === 0, 'A pushed');

      await syncNow(w, cb.engine);
      await eventually(
        w,
        async () => (await strokeIds(w, b, shared.pageId)).join() === 'a-1',
        'B has a-1',
      );
      await addStroke(w, b, shared.pageId, 'b-1');
      await syncNow(w, cb.engine);
      await until(w, () => pending(cb.engine) === 0, 'B pushed');
      await syncNow(w, ca.engine);
      await eventually(
        w,
        async () => (await strokeIds(w, a, shared.pageId)).join() === 'a-1,b-1',
        'A has b-1',
      );

      const onA = await strokeMap(w, a, shared.pageId);
      const onB = await strokeMap(w, b, shared.pageId);
      expect(Object.keys(onA)).toEqual(['a-1', 'b-1']);
      expect(onA['a-1']).toEqual(strokeBytes('a-1'));
      expect(onA['b-1']).toEqual(strokeBytes('b-1'));
      expect(onB).toEqual(onA);
      expect(notebooksOf(b)).toEqual(notebooksOf(a));
    },
    LONG,
  );

  it(
    "runs B2's purge sweep exactly once for a pull that applied changes, with B11w's recovered title",
    async () => {
      const w = createWorld();
      const a = await addDevice(w, 'a', 21);
      const b = await addDevice(w, 'b', 22);
      const ca = await signedIn(w, a);
      const cb = await signedIn(w, b);
      const nb = await createNotebook(w, a, 'Purge');
      await addStroke(w, a, nb.pageId, 'a-1');
      await syncNow(w, ca.engine);
      await syncNow(w, cb.engine);
      await eventually(
        w,
        async () => (await strokeIds(w, b, nb.pageId)).join() === 'a-1',
        'B has a-1',
      );
      await settle(w);

      a.bridge.emitOnline(false);
      await until(w, () => ca.engine.status().state === 'offline', 'A offline');
      await addStroke(w, b, nb.pageId, 'b-1');
      await syncNow(w, cb.engine);
      await until(w, () => pending(cb.engine) === 0, 'B pushed');

      sweeps.stores.length = 0;
      sweeps.titles.length = 0;
      const since = w.clock.now();
      a.bridge.emitOnline(true);
      await until(
        w,
        () => {
          const status = ca.engine.status();
          return (
            sweeps.stores.includes(a.services.store) &&
            status.state === 'synced' &&
            (status.lastSyncAt ?? 0) >= since
          );
        },
        'A pulled',
      );
      await settle(w);

      expect(sweeps.stores.filter((store) => store === a.services.store)).toHaveLength(1);
      expect(await strokeIds(w, a, nb.pageId)).toEqual(['a-1', 'b-1']);
      expect(sweeps.titles).toContain(t('library.recoveredNotebookTitle', { title: 'Bio' }));
    },
    LONG,
  );

  it(
    'pushes on hide only after docStore.flush() has committed the open edit',
    async () => {
      const w = createWorld();
      const a = await addDevice(w, 'a', 31);
      const b = await addDevice(w, 'b', 32);
      const ca = await signedIn(w, a);
      const cb = await signedIn(w, b);
      const nb = await createNotebook(w, a, 'Hidden');
      await syncNow(w, ca.engine);
      await until(w, () => pending(ca.engine) === 0, 'A pushed');
      await settle(w);
      b.bridge.emitOnline(false);
      await until(w, () => cb.engine.status().state === 'offline', 'B offline');

      const log: string[] = [];
      const { docStore } = a.services;
      const flush = docStore.flush.bind(docStore);
      vi.spyOn(docStore, 'flush').mockImplementation(async () => {
        log.push('flush');
        await flush();
        log.push(`flushed:${docStore.status()}`);
      });
      const driveFetch = w.drive.fetch;
      vi.spyOn(w.drive, 'fetch').mockImplementation((request) => {
        if (request.method !== 'GET') {
          log.push(`write:${docStore.status()}`);
        }
        return driveFetch(request);
      });

      const unbind = ca.composition.bindPushOnHide();
      const pageId = pageDocId(nb.pageId);
      const doc = await drainPromise(docStore.open(pageId), w.drain);
      try {
        // An edit still in memory (not flushed) when the app is hidden.
        pageOf(doc, a.services.model).setStroke('hidden-1', strokeBytes('hidden-1'));
        log.length = 0;
        a.bridge.emitVisibility('hidden');
        await until(
          w,
          () => codes(ca.composition).some((code) => code.startsWith('app.pushOnHide.')),
          'push on hide',
          { turnsPerRound: 200, stepMs: 10 },
        );
      } finally {
        docStore.release(pageId);
        unbind();
      }

      expect(codes(ca.composition)).toContain('app.pushOnHide.pushed');
      const flushed = log.indexOf('flushed:saved');
      const writeEntries = log.filter((entry) => entry.startsWith('write:'));
      expect(flushed).toBeGreaterThanOrEqual(0);
      expect(writeEntries.length).toBeGreaterThan(0);
      expect(log.findIndex((entry) => entry.startsWith('write:'))).toBeGreaterThan(flushed);
      expect(new Set(writeEntries)).toEqual(new Set(['write:saved']));

      b.bridge.emitOnline(true);
      await syncNow(w, cb.engine);
      await eventually(
        w,
        async () => (await strokeIds(w, b, nb.pageId)).includes('hidden-1'),
        'B has hidden-1',
      );
    },
    LONG,
  );

  it(
    "lets B2w's blob GC ask B11w's canCollect (a blob not yet on Drive survives)",
    async () => {
      const w = createWorld();
      const d = await addAppDevice(w, 'gc', 41);
      await composeDevice(w, d);
      const canCollect = required(d.services.canCollect, 'canCollect');

      const held = await agedBlob(w, d, 1);
      const free = await agedBlob(w, d, 7);
      await putBlobSync(d.services.store, held);
      expect(await canCollect(held)).toBe(false);
      expect(await canCollect(free)).toBe(true);

      w.clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 10_000);
      notifyServicesFirstRender(d.services);
      await vi.waitFor(
        async () => {
          w.pump();
          w.clock.advance(200);
          expect(await d.services.blobStore.has(free)).toBe(false);
        },
        { timeout: 10_000, interval: 20 },
      );

      expect(await d.services.blobStore.has(held)).toBe(true);
      // Signed out: the GC and the purge pass made no request.
      expect(d.platform.requested).toEqual([]);
    },
    LONG,
  );
});

describe('S1: saving never waits for sign-in, verify, renewal or Drive', () => {
  it(
    'saves while verify hangs and after an interactive sign-in has started',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 51);
      await seedTestSignIn(d.services.store, w.drive, ACCOUNT, { now: w.clock.now() });
      w.drive.injectFault({ route: 'userinfo', fault: 'timeoutBefore', times: Infinity });
      const c = await composeDevice(w, d);
      await until(
        w,
        () => d.platform.requested.some((url) => url.endsWith('/userinfo')),
        'verify started',
      );
      expect(c.auth.state().status).toBe('unverified');

      const started = w.clock.now();
      const nb = await createNotebook(w, d, 'Verify hangs');
      await addStroke(w, d, nb.pageId, 's1-1');
      expect(d.services.docStore.status()).toBe('saved');
      expect(w.clock.now() - started).toBeLessThan(USERINFO_TIMEOUT_MS);
      expect(c.auth.state().status).toBe('unverified');

      await drainPromise(c.auth.signIn(), w.drain);
      expect(d.platform.assigned).toHaveLength(1);
      await addStroke(w, d, nb.pageId, 's1-2');
      expect(d.services.docStore.status()).toBe('saved');
      expect(await strokeIds(w, d, nb.pageId)).toEqual(['s1-1', 's1-2']);
    },
    LONG,
  );

  it(
    'saves at once while every Drive call fails',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 52);
      const c = await signedIn(w, d);
      const nb = await createNotebook(w, d, 'Failing Drive');
      await syncNow(w, c.engine);
      w.drive.injectFault({ fault: 'error500', times: Infinity });

      let started = w.clock.now();
      await addStroke(w, d, nb.pageId, 's1-1');
      expect(w.clock.now() - started).toBeLessThan(5 * SECOND);
      expect(d.services.docStore.status()).toBe('saved');

      await elapse(w, MINUTE);
      started = w.clock.now();
      await addStroke(w, d, nb.pageId, 's1-2');
      expect(w.clock.now() - started).toBeLessThan(5 * SECOND);
      expect(d.services.docStore.status()).toBe('saved');

      await until(w, () => pending(c.engine) > 0, 'pending counted');
      expect(await strokeIds(w, d, nb.pageId)).toEqual(['s1-1', 's1-2']);
    },
    LONG,
  );
});

describe('S7: sign-out, Cancel, revoked tokens and Drive full never remove or hide anything', () => {
  it(
    'signs out without touching a notebook here or on Drive',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 61);
      const c = await signedIn(w, d);
      const kept = await keptNotebook(w, d, c);
      const before = await snapshot(w, d, [kept.pageId]);

      await drainPromise(c.engine.signOut(), w.drain);
      await until(w, () => c.engine.status().state === 'off', 'off');

      expect(await snapshot(w, d, [kept.pageId])).toEqual(before);
      expect(d.platform.revokes()).toBe(1);
      expect(c.auth.state().status).toBe('signedOut');
      expectDriveUntouched(w, kept.notebookId);
    },
    LONG,
  );

  it(
    'keeps everything when a different account is cancelled at the merge prompt',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 62);
      const first = await signedIn(w, d);
      const kept = await keptNotebook(w, d, first);
      await drainPromise(first.engine.signOut(), w.drain);
      await until(w, () => first.engine.status().state === 'off', 'off');
      await drainPromise(first.composition.dispose(), w.drain);
      const before = await snapshot(w, d, [kept.pageId]);

      await seedTestSignIn(d.services.store, w.drive, OTHER, { now: w.clock.now() });
      const second = await composeDevice(w, d);
      await until(w, () => second.auth.problem() === 'mismatch', 'mismatch');

      const announced: string[] = [];
      const recorded: string[] = [];
      const controls = createSyncControls({
        auth: second.auth,
        sync: second.sync,
        hand: () => 'right',
        notebookTitle: () => '',
        now: () => w.clock.now(),
        record: (code) => recorded.push(code),
        announce: (message) => announced.push(message),
        online: () => true,
      });
      await drainPromise(controls.cancelMerge(), w.drain);
      await until(w, () => second.auth.state().status === 'signedOut', 'signed out');

      expect(await readBinding(d.services.store)).toMatchObject({ sub: ACCOUNT.sub });
      expect(await snapshot(w, d, [kept.pageId])).toEqual(before);
      expect(w.drive.files(OTHER.sub)).toEqual([]);
      expect(announced).toEqual([syncText('sync.announceMergeCancelled')]);
      expect(recorded).toEqual([]);
      expectDriveUntouched(w, kept.notebookId);
    },
    LONG,
  );

  it(
    'keeps a merged account verified through an offline reload, and asks again after a crash before the rebind',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 65);
      const first = await signedIn(w, d);
      await drainPromise(first.engine.signOut(), w.drain);
      await until(w, () => first.engine.status().state === 'off', 'off');
      await drainPromise(first.composition.dispose(), w.drain);

      // B11w-fix ruling 3. Merge is tapped, then the app dies before `adoptAccount` rebinds the install: the
      // confirmation lived in memory only, so the next start shows S7 again.
      await seedTestSignIn(d.services.store, w.drive, OTHER, { now: w.clock.now() });
      const crashed = await composeDevice(w, d);
      await until(w, () => crashed.auth.problem() === 'mismatch', 'mismatch');
      await expect(drainPromise(crashed.auth.confirmAccount(), w.drain)).resolves.toBe(true);
      await drainPromise(crashed.composition.dispose(), w.drain);
      expect(await readAuthMeta(d.services.store)).toMatchObject({ verified: false });

      const second = await composeDevice(w, d);
      await until(w, () => second.auth.problem() === 'mismatch', 'S7 again');
      expect(await readBinding(d.services.store)).toMatchObject({ sub: ACCOUNT.sub });

      const recorded: string[] = [];
      const controls = createSyncControls({
        auth: second.auth,
        sync: second.sync,
        hand: () => 'right',
        notebookTitle: () => '',
        now: () => w.clock.now(),
        record: (code) => recorded.push(code),
        announce: () => undefined,
        online: () => true,
      });
      await drainPromise(controls.confirmMerge(), w.drain);
      await until(w, () => second.engine.status().state === 'synced', 'merged');
      expect(recorded).toEqual([]);
      expect(await readBinding(d.services.store)).toMatchObject({ sub: OTHER.sub });
      expect(await readAuthMeta(d.services.store)).toMatchObject({ verified: true });
      await drainPromise(second.composition.dispose(), w.drain);

      // Offline, then reloaded: the merged account is still this install's verified account (no S7, not unverified).
      const offline = createTestSyncPlatform({
        drive: w.drive,
        clock: w.clock,
        hub: createStatusChannelHub(),
        locks: createFakeLockManager().provider('tab-a-reloaded'),
        online: false,
      });
      const reloaded = await composeDevice(w, { ...d, platform: offline });
      await drainPromise(reloaded.auth.whenReady(), w.drain);
      await settle(w);
      expect(reloaded.auth.state()).toEqual({ status: 'verified', account: OTHER });
      expect(reloaded.auth.problem()).toBeNull();
      await expect(drainPromise(reloaded.auth.verify(), w.drain)).resolves.toBe('offline');
    },
    LONG,
  );

  it(
    'keeps everything when the token is revoked, and asks to reconnect without navigating',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 63);
      const c = await signedIn(w, d);
      const kept = await keptNotebook(w, d, c);
      const notebooks = notebooksOf(d);

      w.drive.expireTokens();
      await addStroke(w, d, kept.pageId, 'kept-2');
      await syncNow(w, c.engine).catch(() => undefined);
      await until(w, () => c.engine.status().state === 'reconnect', 'reconnect');

      expect(d.platform.assigned).toEqual([]);
      expect(c.auth.state().status).toBe('reconnect');
      expect(await strokeIds(w, d, kept.pageId)).toEqual(['kept-1', 'kept-2']);
      expect(notebooksOf(d)).toEqual(notebooks);
      expectDriveUntouched(w, kept.notebookId);
    },
    LONG,
  );

  it(
    'keeps everything when Drive is full',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 64);
      const c = await signedIn(w, d);
      const kept = await keptNotebook(w, d, c);
      const notebooks = notebooksOf(d);

      w.drive.setQuota(ACCOUNT.sub, 0);
      await addStroke(w, d, kept.pageId, 'kept-2');
      await syncNow(w, c.engine).catch(() => undefined);
      await until(w, () => c.engine.status().problem?.code === 'sync.driveFull', 'drive full');

      expect(d.services.docStore.status()).toBe('saved');
      expect(pending(c.engine)).toBeGreaterThan(0);
      expect(await strokeIds(w, d, kept.pageId)).toEqual(['kept-1', 'kept-2']);
      expect(notebooksOf(d)).toEqual(notebooks);
      expectDriveUntouched(w, kept.notebookId);
    },
    LONG,
  );
});

describe('D8: Delete now', () => {
  it(
    "soft-trashes the notebook's Drive files and never hard-deletes them",
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 71);
      const c = await signedIn(w, d);
      const kept = await keptNotebook(w, d, c);
      expect(syncFiles(w, kept.notebookId).length).toBeGreaterThan(0);
      w.drive.clearRequests();

      const { accessor } = d.services.library;
      accessor.notebooks.trash(kept.notebookId);
      await drainPromise(d.services.docStore.flush(), w.drain);
      const item = required(
        accessor.listTrash().find((entry) => entry.id === kept.notebookId),
        'trash item',
      );
      await drainPromise(deleteFromTrash(d.services, item), w.drain);

      const allTrashed = (): boolean => {
        const files = syncFiles(w, kept.notebookId);
        return files.length > 0 && files.every((file) => file.trashed || file.effectiveTrashed);
      };
      for (let cycle = 0; cycle < 4 && !allTrashed(); cycle++) {
        await syncNow(w, c.engine);
      }

      expect(allTrashed()).toBe(true);
      expect(deletes(w)).toEqual([]);
      expect(codes(c.composition)).toContain('sync.purgeTrashed');
    },
    LONG,
  );
});

describe('E4: nothing from sync runs during a Pencil contact', () => {
  it(
    'silent renewal never navigates during contact and waits for 60 s of idle after it',
    async () => {
      const w = createWorld();
      const d = await addAppDevice(w, 'e4', 81);
      const startedAt = w.clock.now();
      // The renewal window opens 5 min before expiry, i.e. 1 min after sign-in.
      const c = await signedIn(w, d, { expiresInMs: 6 * MINUTE });
      expect(w.clock.now() - startedAt).toBeLessThan(MINUTE);
      const { idle, scheduler } = d.services;
      await waitForIdle(w, d);

      const flips: { idle: boolean; at: number }[] = [];
      let last = idle.isIdle();
      const off = idle.subscribe(() => {
        const next = idle.isIdle();
        if (next !== last) {
          last = next;
          flips.push({ idle: next, at: w.clock.now() });
        }
      });
      try {
        const requestsAtContact = d.platform.requested.length;
        const release = scheduler.beginContact();
        try {
          // A long contact: the token expires, the last pull goes stale, and new ink waits to be pushed.
          await elapse(w, 16 * MINUTE, 5 * SECOND);
          const nb = await createNotebook(w, d, 'Contact');
          await addStroke(w, d, nb.pageId, 'contact-1');
          expect(d.services.docStore.status()).toBe('saved');
          await elapse(w, MINUTE);

          // No navigation, and no request at all (B11-fix ruling 17): nothing during the contact
          // needs the expired token, so nothing notices it yet. The new ink still counts as waiting.
          expect(d.platform.assigned).toEqual([]);
          expect(d.platform.requested.slice(requestsAtContact)).toEqual([]);
          expect(pending(c.engine)).toBeGreaterThan(0);
        } finally {
          release();
        }

        await waitForIdle(w, d);
        const assignTimes: number[] = [];
        const reconnectTimes: number[] = [];
        let minPending = Number.POSITIVE_INFINITY;
        await until(
          w,
          () => {
            minPending = Math.min(minPending, pending(c.engine));
            if (reconnectTimes.length === 0 && c.engine.status().state === 'reconnect') {
              reconnectTimes.push(w.clock.now());
            }
            if (assignTimes.length === 0 && d.platform.assigned.length > 0) {
              assignTimes.push(w.clock.now());
            }
            return assignTimes.length > 0;
          },
          'silent renewal',
        );

        const assignAt = required(assignTimes[0], 'renewal time');
        // The first cycle after the contact needs the token and finds it expired. It is not a safe
        // moment yet (ADR-0004 §13.1), so the status shows Reconnect without navigating; the ink
        // stays counted as waiting until the renewal.
        expect(required(reconnectTimes[0], 'reconnect time')).toBeLessThan(assignAt);
        expect(minPending).toBeGreaterThan(0);
        const idleStart = required(
          flips.filter((flip) => flip.idle && flip.at <= assignAt).pop(),
          'idle flip',
        ).at;
        const waited = assignAt - idleStart;
        expect(waited).toBeGreaterThanOrEqual(IDLE_FOR_MS);
        expect(waited).toBeLessThan(IDLE_FOR_MS + 5 * SECOND);
        const url = new URL(required(d.platform.assigned[0], 'authorize URL'));
        expect(url.searchParams.get('prompt')).toBe('none');
        expect(url.searchParams.get('login_hint')).toBe(ACCOUNT.email);

        // At most one silent attempt per 30 minutes.
        await elapse(w, 2 * MINUTE);
        expect(d.platform.assigned).toHaveLength(1);
      } finally {
        off();
      }
    },
    LONG,
  );

  // E4, B11-fix ruling 17 (integration 184e705): no cycle, push, poll, device-file write, purge sweep or remote blob
  // GC may start while `scheduler.inContact`; work that comes during a contact waits for `scheduler.quiet()`.
  it(
    'starts no Drive write while a contact is held',
    async () => {
      const w = createWorld();
      const d = await addDevice(w, 'a', 82);
      const c = await signedIn(w, d);
      const nb = await createNotebook(w, d, 'Contact');
      await syncNow(w, c.engine);
      await until(w, () => pending(c.engine) === 0, 'pushed');
      await settle(w);
      w.drive.clearRequests();

      const release = d.services.scheduler.beginContact();
      try {
        await addStroke(w, d, nb.pageId, 'contact-1');
        await elapse(w, 2 * MINUTE);
        expect(writes(w)).toEqual([]);
      } finally {
        release();
      }
    },
    LONG,
  );

  it(
    'pushes the ink written during a contact once the contact ends',
    async () => {
      const w = createWorld();
      const a = await addDevice(w, 'a', 83);
      const b = await addDevice(w, 'b', 84);
      const ca = await signedIn(w, a);
      const cb = await signedIn(w, b);
      const nb = await createNotebook(w, a, 'Contact');
      await syncNow(w, ca.engine);
      await until(w, () => pending(ca.engine) === 0, 'A pushed');
      const pageLogs = (): number =>
        syncFiles(w, nb.notebookId).filter(
          (file) =>
            file.appProperties.k === 'log' && file.appProperties.doc === pageDocId(nb.pageId),
        ).length;
      const logsBefore = pageLogs();

      const release = a.services.scheduler.beginContact();
      try {
        await addStroke(w, a, nb.pageId, 'contact-1');
        expect(a.services.docStore.status()).toBe('saved');
        // The stroke counts as waiting at once and for the whole contact, never as synced.
        expect(pending(ca.engine)).toBeGreaterThan(0);
        await elapse(w, 2 * MINUTE);
        expect(pending(ca.engine)).toBeGreaterThan(0);
        expect(ca.engine.status().state).not.toBe('synced');
        expect(pageLogs()).toBe(logsBefore);
      } finally {
        release();
      }

      // No Sync now on A: the push the contact held runs after it, and pending reads 0 only once
      // the stroke is on Drive.
      await until(w, () => pending(ca.engine) === 0, 'A pushed after the contact');
      expect(pageLogs()).toBeGreaterThan(logsBefore);
      await syncNow(w, cb.engine);
      await eventually(
        w,
        async () => (await strokeIds(w, b, nb.pageId)).includes('contact-1'),
        'B has contact-1',
      );
    },
    LONG,
  );
});
