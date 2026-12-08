import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notebookDocId, type DocId, pageDocId } from '@/model';
import type { LocalStore, LocalVersion } from '@/storage';
import { BLOB_TOUCHED_GRACE_MS, BLOB_UNREF_RETENTION_MS, runBlobGc } from '@/storage/blobGc';
import { reconcilePurges } from '@/storage/purge';
import {
  listKeptPageIds,
  listLocalVersionKeys,
  packLocalVersionDocs,
  putLocalVersion,
} from '@/storage/versions';
import { restoreLocalVersion, VersionRestoreError } from '@/sync/versions/restore';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { createNotebook } from '../../library/operations';
import { purgeDeps } from '../../library/deps';
import { emptyTrash } from '../../library/trash';

/**
 * B11v fix round 1, item 2 (review probe P2): a purged notebook keeps no local versions. The purge deletes its rows,
 * blob GC ignores rows a purge left behind (it runs at boot before the versions prune), and a restore of the purged
 * notebook is `notFound` with zero writes.
 */

const handles: TestServicesHandle[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (handles.length > 0) {
    await handles.pop()?.dispose();
  }
});

function tickMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

async function setup() {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const services = handle.services;
  const entry = await createNotebook(
    services,
    {
      title: 'Lab book',
      folder: null,
      cover: { kind: 'page1' },
      defaults: { size: { w: 595, h: 842 }, template: { kind: 'lined' }, paper: 'white' },
    },
    (write) => services.library.doc.transact(write, 'local'),
  );
  const notebookId = entry.id;
  // Bytes no doc references: only the version row below keeps them.
  const photo = await services.blobStore.put(
    new Blob([new TextEncoder().encode('photo only a version holds')], { type: 'image/png' }),
    'image/png',
  );
  await services.docStore.flush();

  /** A `versions` row of the notebook as it is now, referencing `photo`. */
  const takeVersion = async (versionId: string): Promise<LocalVersion> => {
    const nbId = notebookDocId(notebookId);
    const doc = await services.docStore.open(nbId);
    const kept = listKeptPageIds(doc, services.model);
    services.docStore.release(nbId);
    const states: [DocId, Uint8Array][] = [[nbId, await services.docStore.exportState(nbId)]];
    for (const pageId of kept) {
      states.push([pageDocId(pageId), await services.docStore.exportState(pageDocId(pageId))]);
    }
    const packed = await packLocalVersionDocs(states);
    const row: LocalVersion = {
      notebookId,
      versionId,
      createdAt: handle.clock.now(),
      deviceId: services.deviceId,
      deviceName: 'iPad Air',
      title: 'Lab book',
      docIndex: packed.docIndex,
      docs: packed.docs,
      blobs: [photo],
      editedAt: null,
    };
    await putLocalVersion(services.store, row);
    return row;
  };

  /** Runs blob GC the way the boot pass does, past the unref retention and the touched grace. */
  const gc = async () => {
    handle.clock.advance(BLOB_UNREF_RETENTION_MS + BLOB_TOUCHED_GRACE_MS + 60_000);
    const run = runBlobGc({
      store: services.store,
      docs: services.docStore,
      scheduler: services.scheduler,
      clock: handle.clock,
    });
    const state = { settled: false };
    const isSettled = (): boolean => state.settled;
    void run.then(
      () => {
        state.settled = true;
      },
      () => {
        state.settled = true;
      },
    );
    for (let guard = 0; !isSettled() && guard < 4000; guard++) {
      await tickMacrotask();
      handle.frames.flushAll({
        advanceClock: (ms) => {
          handle.clock.advance(ms);
        },
      });
      if (!isSettled() && handle.clock.pendingTimers() > 0) {
        handle.clock.advance(250);
      }
    }
    return run;
  };

  const restoreDeps = () => ({
    store: services.store,
    docStore: services.docStore,
    blobStore: services.blobStore,
    model: services.model,
    restoredTitle: (title: string) => `${title} (restored)`,
  });

  const writesSince = (mark: number): string[] =>
    handle.faultyIdb.transactions
      .slice(mark)
      .filter((tx) => tx.mode === 'readwrite')
      .map((tx) => tx.storeNames.join('+'));

  return { handle, services, notebookId, photo, takeVersion, gc, restoreDeps, writesSince };
}

async function putRawVersion(store: LocalStore, key: [string, string], value: unknown) {
  await store.tx(['versions'], 'readwrite', async (tx) => {
    await tx.objectStore('versions').put(value, key);
  });
}

describe('purged notebooks keep no local versions (B11v fix round 1)', () => {
  it('P2: Empty Trash deletes the rows, GC past retention deletes the blob only they held, and restore is notFound', async () => {
    const rig = await setup();
    const { services, notebookId, photo } = rig;
    await rig.takeVersion('v1');
    await rig.takeVersion('v2');
    expect(await listLocalVersionKeys(services.store, notebookId)).toHaveLength(2);

    services.library.accessor.trash(notebookId, 'local');
    await emptyTrash(services);
    expect(await listLocalVersionKeys(services.store, notebookId)).toEqual([]);

    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.deletedHashes).toContain(photo);
    expect(await services.blobStore.has(photo)).toBe(false);

    const mark = rig.handle.faultyIdb.transactions.length;
    const failure = await restoreLocalVersion(rig.restoreDeps(), notebookId, 'v1').then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(VersionRestoreError);
    expect(failure instanceof VersionRestoreError ? [failure.code, failure.detail] : null).toEqual([
      'notFound',
      notebookId,
    ]);
    expect(rig.writesSince(mark)).toEqual([]);
  });

  it('boot order: reconcilePurges deletes the rows, and GC before the versions prune ignores rows a purge left behind', async () => {
    const rig = await setup();
    const { services, notebookId, photo } = rig;
    const row = await rig.takeVersion('v1');
    // A purge marker that arrived by sync: the local docs are still there until the sweep.
    services.library.accessor.trash(notebookId, 'local');
    services.library.accessor.notebooks.markPurged(notebookId, 'local');
    await services.docStore.flush();

    const swept = await reconcilePurges(purgeDeps(services), {
      recoveredTitle: (title) => `${title} (recovered)`,
    });
    expect(swept.purged).toContain(notebookId);
    expect(await listLocalVersionKeys(services.store, notebookId)).toEqual([]);

    // Rows a purge from before the fix left behind, one of them malformed: the boot GC runs before the prune.
    await putLocalVersion(services.store, row);
    await putRawVersion(services.store, [notebookId, 'v-bad'], { snap: true });
    const report = await rig.gc();
    expect(report.deletionBlocked).toBe(false);
    expect(report.cancelledByConcurrentOps).toBe(false);
    expect(report.deletedHashes).toContain(photo);
    expect(await services.blobStore.has(photo)).toBe(false);
  });
});
