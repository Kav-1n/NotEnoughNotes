import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createScheduler } from '@/lib/scheduler';
import {
  createHlc,
  createOriginRegistry,
  type DocId,
  libraryOf,
  type ModelContext,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import { createDocBroadcast, createDocStore, type LocalVersion, openLocalStore } from '@/storage';
import {
  getLocalVersion,
  listLocalVersionKeys,
  listLocalVersions,
  packLocalVersionDocs,
  putLocalVersion,
  readVerifiedLocalVersionDocs,
} from '@/storage/versions';
import {
  createFakeClock,
  createFaultyIdb,
  createManualFrames,
  createMemoryBroadcastHub,
  installUnhandledRejectionGuard,
} from '@/test/data';
import { createTestIdleGate } from '@/test/idle';
import {
  createLocalVersions,
  LOCAL_VERSION_INTERVAL_MS,
  type LocalVersionsDeps,
  type LocalVersionsManager,
} from './localVersions';

/**
 * B11v V4: when local versions are taken (close, a 10-minute idle interval, an explicit request), what they hold, the
 * storage and contact guards, and retention (after each write and once per boot at idle).
 */

installUnhandledRejectionGuard();

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

const AUDIO = 'a'.repeat(64);
const IMAGE = 'b'.repeat(64);
const PHOTO = 'c'.repeat(64);
const PDF = 'd'.repeat(64);
const START = Date.parse('2026-12-08T09:00:00Z');
const DAY = 86_400_000;

interface TestSession {
  readonly currentNotebookId: string | null;
  subscribe(cb: () => void): () => void;
  set(id: string | null): void;
}

function createSession(initial: string | null): TestSession {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get currentNotebookId(): string | null {
      return current;
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    set(id) {
      current = id;
      for (const cb of [...listeners]) {
        cb();
      }
    },
  };
}

async function createRig() {
  const faulty = createFaultyIdb();
  const clock = createFakeClock(START, 0);
  const frames = createManualFrames();
  const hub = createMemoryBroadcastHub();
  const origins = createOriginRegistry();
  const scheduler = createScheduler({ clock, frames });
  const store = await openLocalStore({ indexedDB: faulty.indexedDB, clock, random: () => 0.5 });
  const broadcast = createDocBroadcast('nen-docs', { BroadcastChannel: hub.BroadcastChannel });
  const hlc = createHlc({ clock });
  const docStore = createDocStore({
    store,
    scheduler,
    hlc,
    clock,
    frames,
    broadcast,
    origins,
    random: () => 0.5,
  });
  const model: ModelContext = {
    origins,
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'dev-1',
    isReadOnly: (id) => docStore.isReadOnly(id),
  };
  const libDoc = await docStore.open('lib');
  const library = libraryOf(libDoc, model);
  const managers: LocalVersionsManager[] = [];
  cleanups.push(() => {
    for (const manager of managers) {
      manager.dispose();
    }
    docStore.release('lib');
    docStore.destroy();
    broadcast.close();
    store.close();
    hub.closeAll();
  });

  async function drive<T>(promise: Promise<T>): Promise<T> {
    const state = { settled: false };
    const isSettled = (): boolean => state.settled;
    void promise.then(
      () => {
        state.settled = true;
      },
      () => {
        state.settled = true;
      },
    );
    for (let guard = 0; !isSettled() && guard < 4000; guard++) {
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      if (!isSettled() && clock.pendingTimers() > 0) {
        clock.advance(250);
      }
    }
    return promise;
  }

  /** Runs frames and macrotasks in small clock steps (never near the 10-minute interval), until `done()`. */
  async function spin(done: () => Promise<boolean> | boolean, max = 400): Promise<boolean> {
    for (let i = 0; i < max; i++) {
      if (await done()) {
        return true;
      }
      await tickMacrotask();
      frames.flushAll({
        advanceClock: (ms) => {
          clock.advance(ms);
        },
      });
      clock.advance(20);
    }
    return done();
  }

  async function seedNotebook(id: string, title = 'Physics'): Promise<void> {
    library.notebooks.create({ id, title });
    const nbDoc = await docStore.open(notebookDocId(id));
    const nb = notebookOf(nbDoc, model);
    nb.ensureMeta({ notebookId: id });
    nb.pages.create({ id: `${id}-p1` });
    nb.pages.create({ id: `${id}-p2` });
    nb.pages.trash(`${id}-p2`);
    nb.pages.create({ id: `${id}-p3` });
    nb.pages.trash(`${id}-p3`);
    nb.pages.markPurged(`${id}-p3`);
    nb.registerAsset({ sha256: IMAGE, kind: 'image', mime: 'image/png', bytes: 10 });
    nb.createRecording({ id: `${id}-rec`, title: 'Lecture' });
    nb.appendSegment(`${id}-rec`, {
      blob: AUDIO,
      startMs: 0,
      durationMs: 1_000,
      mime: 'audio/mp4',
    });
    const p1 = await docStore.open(pageDocId(`${id}-p1`));
    const page = pageOf(p1, model);
    page.ensureMeta({ notebookId: id });
    page.setStroke('s-1', new Uint8Array([1, 2, 3]));
    page.createItem({
      id: 'img-1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 10, h: 10, rot: 0 },
      blob: PHOTO,
      px: { w: 10, h: 10 },
      mime: 'image/png',
    });
    const p2 = await docStore.open(pageDocId(`${id}-p2`));
    pageOf(p2, model).ensureMeta({ notebookId: id });
    pageOf(p2, model).setStroke('s-2', new Uint8Array([4]));
    docStore.release(pageDocId(`${id}-p2`));
    docStore.release(pageDocId(`${id}-p1`));
    docStore.release(notebookDocId(id));
    await drive(docStore.flush());
  }

  /** A user edit on the first page, committed. */
  async function edit(id: string, strokeId: string): Promise<void> {
    const doc = await docStore.open(pageDocId(`${id}-p1`));
    pageOf(doc, model).setStroke(strokeId, new Uint8Array([9, 9]));
    docStore.release(pageDocId(`${id}-p1`));
    await drive(docStore.flush());
  }

  function manager(overrides: Partial<LocalVersionsDeps> = {}): {
    readonly versions: LocalVersionsManager;
    readonly diagnostics: string[];
  } {
    const diagnostics: string[] = [];
    const versions = createLocalVersions({
      store,
      docStore,
      model,
      library: () => library,
      scheduler,
      clock,
      deviceId: 'dev-1',
      deviceName: 'iPad Air',
      idle: createTestIdleGate(false),
      session: createSession(null),
      timeZone: 'UTC',
      onDiagnostic: (code) => {
        diagnostics.push(code);
      },
      ...overrides,
    });
    managers.push(versions);
    return { versions, diagnostics };
  }

  return {
    clock,
    scheduler,
    store,
    docStore,
    model,
    library,
    drive,
    spin,
    seedNotebook,
    edit,
    manager,
  };
}

type Rig = Awaited<ReturnType<typeof createRig>>;

/** Writes a stored row directly (retention tests): a tiny `nb:` doc only. */
async function putRow(
  rig: Rig,
  notebookId: string,
  versionId: string,
  createdAt: number,
): Promise<void> {
  const nb = new Y.Doc();
  nb.getMap('meta').set('notebookId', notebookId);
  const states: [DocId, Uint8Array][] = [[notebookDocId(notebookId), Y.encodeStateAsUpdateV2(nb)]];
  const { docs, docIndex } = await packLocalVersionDocs(states);
  const row: LocalVersion = {
    notebookId,
    versionId,
    createdAt,
    deviceId: 'dev-1',
    deviceName: 'iPad',
    title: 'Physics',
    docIndex,
    docs,
    blobs: [],
    editedAt: { ms: createdAt, counter: 0 },
  };
  await putLocalVersion(rig.store, row);
}

async function putRawRow(rig: Rig, key: [string, string], value: unknown): Promise<void> {
  await rig.store.tx(['versions'], 'readwrite', async (tx) => {
    await tx.objectStore('versions').put(value, key);
  });
}

async function count(rig: Rig, notebookId: string): Promise<number> {
  return (await listLocalVersions(rig.store, notebookId)).length;
}

describe('createLocalVersions (B11v V4)', () => {
  it('takes an explicit version of the notebook and its kept pages, with blobs, title, device and marker', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1', 'Organic Chem');
    const { versions, diagnostics } = rig.manager();

    const summary = await rig.drive(versions.create('nb-1', 'explicit'));
    expect(summary).not.toBeNull();
    if (summary === null) {
      return;
    }
    expect(summary.title).toBe('Organic Chem');
    expect(summary.deviceName).toBe('iPad Air');
    expect(summary.deviceId).toBe('dev-1');
    expect(summary.docCount).toBe(3);
    expect(summary.blobs).toEqual([AUDIO, IMAGE, PHOTO]);
    expect(summary.editedAt).not.toBeNull();
    expect(diagnostics).toContain('versions.created.explicit');

    const row = await getLocalVersion(rig.store, 'nb-1', summary.versionId);
    expect(row?.docIndex.map((entry) => entry.docId)).toEqual([
      notebookDocId('nb-1'),
      pageDocId('nb-1-p1'),
      pageDocId('nb-1-p2'),
    ]);
    if (row === null) {
      return;
    }
    const docs = await readVerifiedLocalVersionDocs(row);
    const page = new Y.Doc();
    Y.applyUpdateV2(page, docs.get(pageDocId('nb-1-p1')) ?? new Uint8Array());
    expect(pageOf(page, rig.model).stroke('s-1')).toEqual(new Uint8Array([1, 2, 3]));
    const nb = new Y.Doc();
    Y.applyUpdateV2(nb, docs.get(notebookDocId('nb-1')) ?? new Uint8Array());
    expect(notebookOf(nb, rig.model).meta()?.notebookId).toBe('nb-1');
  });

  it('includes the background blobs of kept pages', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const nbDoc = await rig.docStore.open(notebookDocId('nb-1'));
    notebookOf(nbDoc, rig.model).pages.create({
      id: 'nb-1-pdf',
      pdf: { blob: PDF, pageIndex: 0, rotation: 0 },
    });
    rig.docStore.release(notebookDocId('nb-1'));
    await rig.drive(rig.docStore.flush());
    const { versions } = rig.manager();
    const summary = await rig.drive(versions.create('nb-1'));
    expect(summary?.blobs).toContain(PDF);
  });

  it('takes a version on close only when the notebook has edits newer than its newest version', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const session = createSession('nb-1');
    const { versions } = rig.manager({ session, intervalMs: 1e12 });

    session.set(null);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(1);

    // Reopened and closed again without an edit: nothing new.
    session.set('nb-1');
    session.set(null);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(1);

    // With an edit: a second version.
    session.set('nb-1');
    await rig.edit('nb-1', 's-new');
    session.set('nb-2');
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(2);
  });

  it('takes interval versions at most every 10 minutes, at an idle moment, with new edits, never while hidden', async () => {
    expect(LOCAL_VERSION_INTERVAL_MS).toBe(600_000);
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const session = createSession(null);
    const idle = createTestIdleGate(false);
    let visible = true;
    const { versions } = rig.manager({ session, idle, visible: () => visible });
    session.set('nb-1');

    // 10 minutes pass while the app is busy: nothing until it is idle.
    rig.clock.advance(LOCAL_VERSION_INTERVAL_MS + 1);
    expect(await rig.spin(async () => (await count(rig, 'nb-1')) > 0, 50)).toBe(false);
    idle.setIdle(true);
    expect(await rig.spin(async () => (await count(rig, 'nb-1')) === 1)).toBe(true);

    // The next interval with no new edit: nothing.
    rig.clock.advance(LOCAL_VERSION_INTERVAL_MS + 1);
    await rig.spin(() => false, 60);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(1);

    // An edit while the page is hidden: the interval skips it and re-arms.
    await rig.edit('nb-1', 's-hidden');
    visible = false;
    rig.clock.advance(LOCAL_VERSION_INTERVAL_MS + 1);
    await rig.spin(() => false, 60);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(1);

    // Visible again: the next interval takes it.
    visible = true;
    rig.clock.advance(LOCAL_VERSION_INTERVAL_MS + 1);
    expect(await rig.spin(async () => (await count(rig, 'nb-1')) === 2)).toBe(true);
  });

  it('skips an interval version when the newest version is younger than 10 minutes', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const { versions } = rig.manager();
    await rig.drive(versions.create('nb-1', 'explicit'));
    await rig.edit('nb-1', 's-2');
    expect(await rig.drive(versions.create('nb-1', 'interval'))).toBeNull();
    rig.clock.advance(LOCAL_VERSION_INTERVAL_MS);
    expect(await rig.drive(versions.create('nb-1', 'interval'))).not.toBeNull();
  });

  it('skips silently while storage is above 90 % of the quota', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    let estimate: { usage: number; quota: number } | null | 'throw' = { usage: 905, quota: 1000 };
    const { versions, diagnostics } = rig.manager({
      estimate: () => {
        if (estimate === 'throw') {
          return Promise.reject(new Error('no estimate'));
        }
        return Promise.resolve(estimate);
      },
    });
    expect(await rig.drive(versions.create('nb-1', 'close'))).toBeNull();
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).toBeNull();
    expect(diagnostics.filter((code) => code === 'versions.skippedStorage')).toHaveLength(2);
    expect(await count(rig, 'nb-1')).toBe(0);

    estimate = { usage: 900, quota: 1000 };
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).not.toBeNull();
    estimate = null;
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).not.toBeNull();
    estimate = 'throw';
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).not.toBeNull();
    estimate = { usage: 5, quota: 0 };
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).not.toBeNull();
  });

  it('waits in the compaction lane while the pen is down', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const { versions } = rig.manager();
    const endContact = rig.scheduler.beginContact();
    const pending = versions.create('nb-1', 'explicit');
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    expect(await rig.spin(() => settled, 80)).toBe(false);
    expect(await count(rig, 'nb-1')).toBe(0);
    endContact();
    expect(await rig.drive(pending)).not.toBeNull();
    expect(await count(rig, 'nb-1')).toBe(1);
  });

  it('runs retention after each write: the newest 20 plus the newest per day of the last 7 days', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    for (let i = 0; i < 21; i++) {
      await putRow(rig, 'nb-1', `old${String(i).padStart(2, '0')}`, START - (10 + i) * DAY);
    }
    await putRow(rig, 'nb-1', 'yesterday-am', START - DAY - 3_600_000);
    await putRow(rig, 'nb-1', 'yesterday-pm', START - DAY + 3_600_000);
    const { versions } = rig.manager();
    const summary = await rig.drive(versions.create('nb-1', 'explicit'));
    const left = (await listLocalVersions(rig.store, 'nb-1')).map((row) => row.versionId);
    // 24 rows: the newest 20 are the new one, both of yesterday's and old00..old16; old17..old20 go.
    expect(left).toHaveLength(20);
    expect(left[0]).toBe(summary?.versionId);
    expect(left).toContain('yesterday-am');
    expect(left).not.toContain('old17');
    expect(left).not.toContain('old20');
  });

  it('keeps the rows an open version history pins through retention, until every holder unpins (fix round 1)', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    for (let i = 0; i < 20; i++) {
      await putRow(rig, 'nb-1', `old${String(i).padStart(2, '0')}`, START - (10 + i) * DAY);
    }
    const { versions } = rig.manager();
    // The sheet lists the twenty rows and pins them; another holder pins the oldest one too.
    const listed = (await listLocalVersions(rig.store, 'nb-1')).map((row) => row.versionId);
    expect(listed).toHaveLength(20);
    const unpinSheet = versions.pin('nb-1', listed);
    const unpinOther = versions.pin('nb-1', ['old19']);

    // A 21st version (as the 10-minute interval takes one) would push old19 out of the newest twenty.
    const summary = await rig.drive(versions.create('nb-1', 'explicit'));
    expect(await count(rig, 'nb-1')).toBe(21);
    unpinSheet();
    unpinSheet(); // a second unpin releases nothing more
    await rig.drive(versions.prune('nb-1'));
    expect(await count(rig, 'nb-1')).toBe(21);

    unpinOther();
    await rig.drive(versions.prune('nb-1'));
    const left = (await listLocalVersions(rig.store, 'nb-1')).map((row) => row.versionId);
    expect(left).toHaveLength(20);
    expect(left[0]).toBe(summary?.versionId);
    expect(left).not.toContain('old19');
  });

  it('prunes once per boot at the first idle moment, and never deletes a malformed row', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-live');
    for (let i = 0; i < 25; i++) {
      await putRow(rig, 'nb-live', `r${String(i).padStart(2, '0')}`, START - (10 + i) * DAY);
    }
    await putRawRow(rig, ['nb-live', 'zz-malformed'], { nonsense: true });
    const idle = createTestIdleGate(false);
    const { versions } = rig.manager({ idle });
    await rig.spin(() => false, 20);
    expect(await count(rig, 'nb-live')).toBe(25);

    idle.setIdle(true);
    await rig.spin(() => false, 5);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-live')).toBe(20);
    expect(await listLocalVersionKeys(rig.store, 'nb-live')).toContainEqual([
      'nb-live',
      'zz-malformed',
    ]);

    // Once per boot: new rows are not pruned by the boot pass again.
    for (let i = 0; i < 3; i++) {
      await putRow(rig, 'nb-live', `s${String(i).padStart(2, '0')}`, START - (60 + i) * DAY);
    }
    idle.setIdle(false);
    idle.setIdle(true);
    await rig.spin(() => false, 5);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-live')).toBe(23);
  });

  it('deletes every row of a validly purged notebook and nothing of a notebook missing from the library', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-purged');
    await putRow(rig, 'nb-purged', 'p1', START - DAY);
    await putRawRow(rig, ['nb-purged', 'zz-malformed'], { nonsense: true });
    rig.library.notebooks.trash('nb-purged');
    rig.library.notebooks.markPurged('nb-purged');
    await putRow(rig, 'nb-unknown', 'u1', START - 400 * DAY);
    for (let i = 0; i < 25; i++) {
      await putRow(rig, 'nb-unknown', `u${String(i + 2).padStart(2, '0')}`, START - (40 + i) * DAY);
    }
    const { versions, diagnostics } = rig.manager();

    await rig.drive(versions.prune());
    expect(await listLocalVersionKeys(rig.store, 'nb-purged')).toEqual([]);
    expect(diagnostics).toContain('versions.purgedRows');
    expect(await count(rig, 'nb-unknown')).toBe(26);

    // A trashed (not purged) notebook keeps its rows under the normal rule.
    await rig.seedNotebook('nb-trashed');
    await putRow(rig, 'nb-trashed', 't1', START - 100 * DAY);
    rig.library.notebooks.trash('nb-trashed');
    await rig.drive(versions.prune('nb-trashed'));
    expect(await count(rig, 'nb-trashed')).toBe(1);
  });

  it('skips a notebook missing from the library, purged, or with no stored docs', async () => {
    const rig = await createRig();
    const { versions } = rig.manager();
    expect(await rig.drive(versions.create('nb-missing'))).toBeNull();

    rig.library.notebooks.create({ id: 'nb-empty', title: 'Never opened' });
    expect(await rig.drive(versions.create('nb-empty'))).toBeNull();

    await rig.seedNotebook('nb-gone');
    rig.library.notebooks.trash('nb-gone');
    rig.library.notebooks.markPurged('nb-gone');
    expect(await rig.drive(versions.create('nb-gone'))).toBeNull();
    expect(await listLocalVersionKeys(rig.store)).toEqual([]);
  });

  it('rejects an explicit request that fails and turns a background failure into a diagnostic', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const failing = new Proxy(rig.docStore, {
      get(target, prop, receiver): unknown {
        if (prop === 'exportState') {
          return () => Promise.reject(new Error('injected read failure'));
        }
        const member = Reflect.get(target, prop, receiver) as unknown;
        return typeof member === 'function'
          ? (member as (...args: unknown[]) => unknown).bind(target)
          : member;
      },
    });
    const { versions, diagnostics } = rig.manager({ docStore: failing });
    await expect(rig.drive(versions.create('nb-1', 'explicit'))).rejects.toThrow(
      'injected read failure',
    );
    expect(await rig.drive(versions.create('nb-1', 'close'))).toBeNull();
    expect(diagnostics.filter((code) => code === 'versions.failed')).toHaveLength(2);
    expect(await count(rig, 'nb-1')).toBe(0);
  });

  it('stops its timer and its queued work on dispose', async () => {
    const rig = await createRig();
    await rig.seedNotebook('nb-1');
    const before = rig.clock.pendingTimers();
    const session = createSession('nb-1');
    const { versions } = rig.manager({ session });
    expect(rig.clock.pendingTimers()).toBe(before + 1);
    versions.dispose();
    expect(rig.clock.pendingTimers()).toBe(before);
    expect(await rig.drive(versions.create('nb-1', 'explicit'))).toBeNull();
    session.set(null);
    await rig.drive(versions.settled());
    expect(await count(rig, 'nb-1')).toBe(0);
  });
});
