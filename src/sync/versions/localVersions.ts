import * as Y from 'yjs';
import { type Clock, scheduleClockTimer, type TimerCancel } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import type { Scheduler } from '@/lib/scheduler';
import {
  compareHlc,
  type DocId,
  type HlcTimestamp,
  isPurgeValid,
  LOAD_ORIGIN,
  type ModelContext,
  notebookDocId,
  pageDocId,
} from '@/model';
import type { DocStore, LocalStore, LocalVersionSummary } from '@/storage';
import {
  collectNotebookBlobHashes,
  deleteLocalVersions,
  deleteNotebookVersions,
  listKeptPageIds,
  listLocalVersionNotebooks,
  listLocalVersions,
  LOCAL_VERSION_MAX_TEXT,
  packLocalVersionDocs,
  putLocalVersion,
  summarizeLocalVersion,
} from '@/storage/versions';
import { selectLocalVersionsToKeep } from './retention';

/**
 * Local versions (B11v V4; ADR-0003 §10): a notebook gets a version row when it closes with local edits newer than
 * its newest version, and, while it stays open, at an idle moment at most every `LOCAL_VERSION_INTERVAL_MS` if it has
 * new edits. Nothing is written on `pagehide` or when the page hides, nothing while storage is above 90 % of its
 * quota, and every step waits in the `compaction` lane, so a version is never taken during pen or finger contact.
 * Retention runs after each write and once per boot at idle. Work runs one job at a time.
 */

export const LOCAL_VERSION_INTERVAL_MS = 600_000;
/** Versions are skipped, without UI, while usage is above this share of the quota. */
export const LOCAL_VERSION_STORAGE_LIMIT = 0.9;

export type LocalVersionReason = 'close' | 'interval' | 'explicit';

/** The idle gate subset (`services.idle`). */
export interface VersionsIdle {
  isIdle(): boolean;
  whenIdle(signal?: AbortSignal): Promise<void>;
}

/** The session subset (`services.session`). */
export interface VersionsSession {
  readonly currentNotebookId: string | null;
  subscribe(cb: () => void): Unsubscribe;
}

export interface LocalVersionsLibrary {
  readonly notebooks: {
    get(id: string): {
      readonly title: string;
      readonly deletedAt?: HlcTimestamp | undefined;
      readonly purgedAt?: HlcTimestamp | undefined;
      readonly purgeOf?: HlcTimestamp | undefined;
    } | null;
  };
}

export interface LocalVersionsDeps {
  readonly store: LocalStore;
  readonly docStore: Pick<DocStore, 'flush' | 'lastLocalAt' | 'exportState'>;
  readonly model: ModelContext;
  readonly library: () => LocalVersionsLibrary;
  readonly scheduler: Pick<Scheduler, 'enqueue'>;
  readonly clock: Clock;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly idle: VersionsIdle;
  readonly session: VersionsSession;
  /** `bridge.storageEstimate()`; `null` or a failure means "unknown", which never skips. */
  readonly estimate?: () => Promise<{ readonly usage: number; readonly quota: number } | null>;
  /** Whether the page is visible; the interval trigger never fires while it is hidden. Defaults to always. */
  readonly visible?: () => boolean;
  /** The zone of "local calendar day" for retention; the device's zone when omitted (tests pin it). */
  readonly timeZone?: string;
  readonly intervalMs?: number;
  readonly onDiagnostic?: (code: string) => void;
}

export interface LocalVersionsManager {
  /**
   * Takes a version of `notebookId` now. `close` and `interval` take one only when the notebook has local edits newer
   * than its newest version (`interval` also only `LOCAL_VERSION_INTERVAL_MS` after the newest); `explicit` (E2E,
   * tests) always does. Resolves the new row's summary, or `null` when skipped.
   */
  create(notebookId: string, reason?: LocalVersionReason): Promise<LocalVersionSummary | null>;
  /** Runs retention for one notebook, or for every notebook with rows. */
  prune(notebookId?: string): Promise<void>;
  /**
   * Keeps these rows of `notebookId` through retention until the returned unpin runs: the version history sheet pins
   * the rows it lists, so a prune never removes a row the user can still tap. Pins count per row, and a second unpin
   * does nothing. A validly purged notebook loses its rows all the same.
   */
  pin(notebookId: string, versionIds: readonly string[]): Unsubscribe;
  /** Resolves once queued work has finished. */
  settled(): Promise<void>;
  dispose(): void;
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function clip(text: string): string {
  return text.length > LOCAL_VERSION_MAX_TEXT ? text.slice(0, LOCAL_VERSION_MAX_TEXT) : text;
}

function maxHlc(a: HlcTimestamp | null, b: HlcTimestamp | null): HlcTimestamp | null {
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  return compareHlc(a, b) >= 0 ? a : b;
}

/** Whether `marker` (the notebook's newest local edit now) is newer than what the newest version holds. */
function hasNewerEdits(
  marker: HlcTimestamp | null,
  newest: LocalVersionSummary | undefined,
): boolean {
  if (newest === undefined) {
    return marker !== null;
  }
  if (marker === null) {
    return false;
  }
  return newest.editedAt === null || compareHlc(marker, newest.editedAt) > 0;
}

function decode(state: Uint8Array, guid: string): Y.Doc {
  const doc = new Y.Doc({ guid, gc: true });
  Y.applyUpdateV2(doc, state, LOAD_ORIGIN);
  return doc;
}

export function createLocalVersions(deps: LocalVersionsDeps): LocalVersionsManager {
  const { store, docStore, clock } = deps;
  const intervalMs = deps.intervalMs ?? LOCAL_VERSION_INTERVAL_MS;
  const visible = deps.visible ?? ((): boolean => true);
  const life = new AbortController();
  let disposed = false;
  let queue: Promise<unknown> = Promise.resolve();
  let openNotebook: string | null = deps.session.currentNotebookId;
  let cancelInterval: TimerCancel | null = null;
  /** Pinned rows: notebook id, then version id, then how many holders pin it. */
  const pins = new Map<string, Map<string, number>>();

  const diagnose = (code: string): void => {
    deps.onDiagnostic?.(code);
  };

  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  const gate = async (label: string): Promise<void> => {
    if (disposed) {
      throw abortError();
    }
    await deps.scheduler.enqueue(
      {
        lane: 'compaction',
        label,
        run(): boolean {
          return false;
        },
      },
      life.signal,
    );
  };

  const storageFull = async (): Promise<boolean> => {
    if (deps.estimate === undefined) {
      return false;
    }
    try {
      const estimate = await deps.estimate();
      if (
        estimate === null ||
        !Number.isFinite(estimate.usage) ||
        !Number.isFinite(estimate.quota) ||
        estimate.quota <= 0
      ) {
        return false;
      }
      return estimate.usage > estimate.quota * LOCAL_VERSION_STORAGE_LIMIT;
    } catch {
      return false;
    }
  };

  const pruneNotebook = async (notebookId: string): Promise<void> => {
    const entry = deps.library().notebooks.get(notebookId);
    if (entry === null) {
      // A missing `lib` entry deletes nothing (V4): the library may not have synced it yet.
      return;
    }
    await gate('versions.prune');
    if (isPurgeValid(entry)) {
      await deleteNotebookVersions(store, notebookId);
      diagnose('versions.purgedRows');
      return;
    }
    const rows = await listLocalVersions(store, notebookId);
    const keep = selectLocalVersionsToKeep(rows, clock.now(), deps.timeZone);
    const pinned = pins.get(notebookId);
    const drop = rows.filter(
      (row) => !keep.has(row.versionId) && pinned?.has(row.versionId) !== true,
    );
    if (drop.length > 0) {
      await deleteLocalVersions(
        store,
        drop.map((row) => [notebookId, row.versionId] as const),
      );
    }
  };

  const pruneAll = async (): Promise<void> => {
    for (const notebookId of await listLocalVersionNotebooks(store)) {
      if (disposed) {
        return;
      }
      await pruneNotebook(notebookId);
    }
  };

  const take = async (
    notebookId: string,
    reason: LocalVersionReason,
  ): Promise<LocalVersionSummary | null> => {
    const entry = deps.library().notebooks.get(notebookId);
    if (entry === null || isPurgeValid(entry)) {
      return null;
    }
    const versions = await listLocalVersions(store, notebookId);
    const newest = versions[0];
    if (
      reason === 'interval' &&
      newest !== undefined &&
      clock.now() - newest.createdAt < intervalMs
    ) {
      return null;
    }
    if (await storageFull()) {
      diagnose('versions.skippedStorage');
      return null;
    }
    await gate('versions.read');
    await docStore.flush();
    const nbId = notebookDocId(notebookId);
    // Every doc's newest local edit is read BEFORE its state, so the version holds at least what its marker says.
    let marker = await docStore.lastLocalAt(nbId);
    const nbState = await docStore.exportState(nbId);
    const nb = decode(nbState, nbId);
    const pages: Y.Doc[] = [];
    try {
      const pageIds = listKeptPageIds(nb, deps.model);
      if (pageIds.length === 0 && nb.getMap('meta').size === 0) {
        // Nothing stored for this notebook (never opened here, or already purged): nothing to keep.
        return null;
      }
      for (const pageId of pageIds) {
        marker = maxHlc(marker, await docStore.lastLocalAt(pageDocId(pageId)));
      }
      if (reason !== 'explicit' && !hasNewerEdits(marker, newest)) {
        return null;
      }
      const states: [DocId, Uint8Array][] = [[nbId, nbState]];
      for (const pageId of pageIds) {
        await gate('versions.read');
        const pgId = pageDocId(pageId);
        const state = await docStore.exportState(pgId);
        states.push([pgId, state]);
        pages.push(decode(state, pgId));
      }
      const blobs = collectNotebookBlobHashes(nb, pages, deps.model);
      const { docs, docIndex } = await packLocalVersionDocs(states);
      const row = {
        notebookId,
        versionId: deps.model.ids.newId(),
        createdAt: clock.now(),
        deviceId: deps.deviceId,
        deviceName: clip(deps.deviceName),
        title: clip(deps.library().notebooks.get(notebookId)?.title ?? entry.title),
        docIndex,
        docs,
        blobs,
        editedAt: marker,
      };
      await gate('versions.write');
      await putLocalVersion(store, row);
      diagnose(`versions.created.${reason}`);
      await pruneNotebook(notebookId);
      return summarizeLocalVersion(row);
    } finally {
      nb.destroy();
      for (const page of pages) {
        page.destroy();
      }
    }
  };

  const request = (
    notebookId: string,
    reason: LocalVersionReason,
  ): Promise<LocalVersionSummary | null> =>
    enqueue(async () => {
      if (disposed) {
        return null;
      }
      try {
        return await take(notebookId, reason);
      } catch (error: unknown) {
        if (!isAbortError(error)) {
          diagnose('versions.failed');
        }
        if (reason === 'explicit') {
          throw error;
        }
        return null;
      }
    });

  const stopInterval = (): void => {
    cancelInterval?.();
    cancelInterval = null;
  };

  const armInterval = (): void => {
    stopInterval();
    if (disposed || openNotebook === null) {
      return;
    }
    const notebookId = openNotebook;
    cancelInterval = scheduleClockTimer(clock, intervalMs, () => {
      cancelInterval = null;
      void (async () => {
        try {
          await deps.idle.whenIdle(life.signal);
        } catch {
          return;
        }
        if (disposed || openNotebook !== notebookId) {
          return;
        }
        if (visible()) {
          await request(notebookId, 'interval');
        }
        if (openNotebook === notebookId) {
          armInterval();
        }
      })();
    });
  };

  const unsubscribeSession = deps.session.subscribe(() => {
    const next = deps.session.currentNotebookId;
    if (next === openNotebook) {
      return;
    }
    const closed = openNotebook;
    openNotebook = next;
    if (closed !== null) {
      void request(closed, 'close');
    }
    armInterval();
  });
  armInterval();

  // Retention once per boot, at the first idle moment.
  void deps.idle.whenIdle(life.signal).then(
    () =>
      enqueue(async () => {
        if (disposed) {
          return;
        }
        try {
          await pruneAll();
        } catch (error: unknown) {
          if (!isAbortError(error)) {
            diagnose('versions.pruneFailed');
          }
        }
      }),
    () => undefined,
  );

  return {
    create: (notebookId, reason = 'explicit') => request(notebookId, reason),
    prune: (notebookId) =>
      enqueue(async () => {
        await (notebookId === undefined ? pruneAll() : pruneNotebook(notebookId));
      }),
    settled: () => queue.then(() => undefined),
    pin(notebookId, versionIds): Unsubscribe {
      const ids = [...new Set(versionIds)];
      const counts = pins.get(notebookId) ?? new Map<string, number>();
      pins.set(notebookId, counts);
      for (const id of ids) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      let pinned = true;
      return () => {
        if (!pinned) {
          return;
        }
        pinned = false;
        for (const id of ids) {
          const left = (counts.get(id) ?? 0) - 1;
          if (left > 0) {
            counts.set(id, left);
          } else {
            counts.delete(id);
          }
        }
        if (counts.size === 0 && pins.get(notebookId) === counts) {
          pins.delete(notebookId);
        }
      };
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      unsubscribeSession();
      stopInterval();
      life.abort();
    },
  };
}
