import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Scheduler } from '@/lib/scheduler';
import {
  AUDIO_ORIGIN,
  isPurgeValid,
  type LibraryAccessor,
  type ModelContext,
  type RecordingSegment,
  notebookDocId,
  notebookOf,
} from '@/model';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import { formatDate, t } from '@/ui/strings';
import { WEB_LOCK_PREFIX, type LockManagerLike } from './constants';
import { readAllRecChunks, sealSegmentFromChunks, type NormalizedRecChunk } from './chunks';

export interface AudioBootRecoveryDeps {
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly library: LibraryAccessor;
  readonly model: ModelContext;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly locks?: LockManagerLike | null;
  readonly signal?: AbortSignal;
}

export interface RecoveredRecordingSummary {
  readonly recordingId: string;
  readonly notebookId: string;
  readonly title: string;
  readonly createdNewNotebook: boolean;
  readonly ownerExists: boolean;
  readonly segmentsRecovered: number;
  readonly nextSegmentIndex: number;
  readonly totalDurationMs: number;
  readonly lastChunkAtMs: number;
}

function getDefaultLocks(): LockManagerLike | null {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    return navigator.locks as unknown as LockManagerLike;
  }
  return null;
}

async function tryWithRecordingLock<T>(
  locks: LockManagerLike | null,
  recordingId: string,
  fn: () => Promise<T>,
): Promise<{ readonly acquired: false } | { readonly acquired: true; readonly value: T }> {
  if (locks === null) {
    return { acquired: true, value: await fn() };
  }
  const lockName = `${WEB_LOCK_PREFIX}${recordingId}`;
  return locks.request(lockName, { ifAvailable: true }, async (lock) => {
    if (lock === null) {
      return { acquired: false as const };
    }
    return { acquired: true as const, value: await fn() };
  });
}

async function resolveOwnerNotebookIfMissing(
  recordingId: string,
  library: LibraryAccessor,
  docStore: DocStore,
  model: ModelContext,
): Promise<string | null> {
  const candidates = library.notebooks.list({ includeTrashed: true });
  for (const entry of candidates) {
    const nbDocId = notebookDocId(entry.id);
    const doc = await docStore.open(nbDocId);
    try {
      const nbAcc = notebookOf(doc, model);
      if (nbAcc.recordings.get(recordingId) !== null) {
        return entry.id;
      }
    } finally {
      docStore.release(nbDocId);
    }
  }
  return null;
}

/**
 * Runs orphan `recChunks` recovery once per boot on the `compaction` lane after `scheduler.quiet()`
 * (`S14`, ARCH §7.10, `ia.md` §4.2, A12):
 * - Skips any `recordingId` whose Web Lock `nen-audio-rec:<recordingId>` is currently held by a live tab.
 * - Existing notebook (trashed included): appends recovered segment(s), creating a missing `nb:` entry
 *   titled `library.recoveredRecordingTitle` first.
 * - Gone/purged notebook: creates (or reuses via `findRecoveredFrom`) a notebook with that title and
 *   `recoveredFrom` set to the old notebook id so B9's Recovered badge/banner/Keep apply.
 * - Deletes `recChunks` rows ONLY after `docStore.flush()` resolves; never raises S13 banner.
 */
export async function runAudioBootRecovery(
  deps: AudioBootRecoveryDeps,
): Promise<readonly RecoveredRecordingSummary[]> {
  const { store, docStore, blobStore, library, model, scheduler, clock, ids, signal } = deps;
  const shouldStop = (): boolean => signal?.aborted === true || store.closed;
  await scheduler.quiet(undefined, signal);
  if (shouldStop()) return [];

  // Run discovery at `compaction` priority so pen/finger contacts always preempt recovery (E4).
  await scheduler.enqueue(
    {
      lane: 'compaction',
      label: 'audio.recover.scan',
      run: () => false,
    },
    signal,
  );
  if (shouldStop()) return [];

  const allChunks = await readAllRecChunks(store, clock.now());
  if (allChunks.length === 0) {
    return [];
  }

  // Group chunks by recordingId -> segmentIndex
  const byRecording = new Map<string, Map<number, NormalizedRecChunk[]>>();
  for (const chunk of allChunks) {
    const [recId, segIdx] = chunk.key;
    let segMap = byRecording.get(recId);
    if (segMap === undefined) {
      segMap = new Map();
      byRecording.set(recId, segMap);
    }
    let list = segMap.get(segIdx);
    if (list === undefined) {
      list = [];
      segMap.set(segIdx, list);
    }
    list.push(chunk);
  }

  const locks = deps.locks !== undefined ? deps.locks : getDefaultLocks();
  const summaries: RecoveredRecordingSummary[] = [];

  for (const [recordingId, segMap] of byRecording.entries()) {
    if (shouldStop()) break;

    await scheduler.enqueue(
      {
        lane: 'compaction',
        label: 'audio.recover.recording',
        run: () => false,
      },
      signal,
    );
    if (shouldStop()) break;

    const lockRes = await tryWithRecordingLock(locks, recordingId, async () => {
      const sortedSegIndices = [...segMap.keys()].sort((a, b) => a - b);
      const firstSegChunks = segMap.get(sortedSegIndices[0] ?? 0) ?? [];
      const firstChunk = firstSegChunks[0];
      if (!firstChunk) return null;

      const createdAtMs = firstChunk.createdAtMs || clock.now();
      const recoveredTitle = t('library.recoveredRecordingTitle', {
        date: formatDate(createdAtMs),
      });

      let rawOwnerId = firstChunk.notebookId;
      if (!rawOwnerId) {
        rawOwnerId =
          (await resolveOwnerNotebookIfMissing(recordingId, library, docStore, model)) ??
          recordingId;
      }

      const existingLibEntry = library.notebooks.get(rawOwnerId);
      const ownerExists = existingLibEntry !== null && !isPurgeValid(existingLibEntry);

      let targetNotebookId = rawOwnerId;
      let createdNewNotebook = false;

      if (!ownerExists) {
        const alreadyRecovered = library.findRecoveredFrom(rawOwnerId);
        if (alreadyRecovered !== null) {
          targetNotebookId = alreadyRecovered.id;
        } else {
          targetNotebookId = ids.newId();
          createdNewNotebook = true;
        }
      }

      const nbDocId = notebookDocId(targetNotebookId);
      const nbDoc = await docStore.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, model);
        let recEntry = nbAcc.recordings.get(recordingId);
        let publishedInLib = !createdNewNotebook;

        let cumulativeStartMs =
          recEntry?.segments.reduce((end, s) => Math.max(end, s.startMs + s.durationMs), 0) ?? 0;
        let segmentsRecovered = 0;
        const claimedPositions = new Set<number>();
        let lastChunkAtMs = createdAtMs;
        let maxSegIndex = sortedSegIndices[sortedSegIndices.length - 1] ?? 0;

        for (const segIdx of sortedSegIndices) {
          const chunks = segMap.get(segIdx);
          if (!chunks || chunks.length === 0) continue;
          const first = chunks[0];
          const last = chunks[chunks.length - 1];
          if (!first || !last) continue;
          const chunkEndAtMs = (last.createdAtMs || createdAtMs) + Math.max(0, last.durationMs);
          if (chunkEndAtMs > lastChunkAtMs) {
            lastChunkAtMs = chunkEndAtMs;
          }
          if (segIdx > maxSegIndex) {
            maxSegIndex = segIdx;
          }

          const startMsDerived = !(first.startMs > 0);
          const startMs = startMsDerived ? cumulativeStartMs : first.startMs;
          const sealed = await sealSegmentFromChunks({
            store,
            blobStore,
            docStore,
            notebook: nbAcc,
            recordingId,
            segmentIndex: segIdx,
            startMs,
            durationMs: last.durationMs,
            mime: last.mime,
            ...(last.peaks !== undefined ? { peaks: last.peaks } : {}),
            chunks,
            // A derived `startMs` moves once the segment is appended, so a re-seal after a crash
            // matches the first not-yet-claimed segment with the same hash (T12a). A stored
            // `startMs` uses the default identity (hash AND startMs).
            ...(startMsDerived
              ? {
                  isSameSegment: (seg: RecordingSegment, idx: number, sha: string) => {
                    if (seg.blob !== sha || claimedPositions.has(idx)) return false;
                    claimedPositions.add(idx);
                    return true;
                  },
                }
              : {}),
            afterBlobPut: () => {
              nbAcc.ensureMeta({ notebookId: targetNotebookId }, 'system');
              if (createdNewNotebook && nbAcc.pages.list({ includeTrashed: true }).length === 0) {
                nbAcc.pages.create(undefined, 'system');
              }
              recEntry ??= nbAcc.recordings.create(
                { id: recordingId, title: recoveredTitle },
                AUDIO_ORIGIN,
              );
              if (!publishedInLib) {
                library.notebooks.create(
                  {
                    id: targetNotebookId,
                    title: recoveredTitle,
                    pageCount: 1,
                    recoveredFrom: rawOwnerId,
                  },
                  'system',
                );
                publishedInLib = true;
              }
            },
          });
          if (sealed !== null) {
            if (sealed.segmentPosition !== undefined) claimedPositions.add(sealed.segmentPosition);
            if (!sealed.alreadySealed) {
              cumulativeStartMs = startMs + sealed.durationMs;
              segmentsRecovered += 1;
            } else {
              const latestEntry = nbAcc.recordings.get(recordingId);
              cumulativeStartMs =
                latestEntry?.segments.reduce(
                  (end, s) => Math.max(end, s.startMs + s.durationMs),
                  0,
                ) ?? cumulativeStartMs;
            }
          }
        }

        const latestEntry = nbAcc.recordings.get(recordingId);
        const resolvedTitle = latestEntry?.title ?? recEntry?.title ?? recoveredTitle;
        const nextSegmentIndex = Math.max(maxSegIndex + 1, latestEntry?.segments.length ?? 0);

        return {
          recordingId,
          notebookId: targetNotebookId,
          title: resolvedTitle,
          createdNewNotebook,
          ownerExists,
          segmentsRecovered,
          nextSegmentIndex,
          totalDurationMs: cumulativeStartMs,
          lastChunkAtMs,
        };
      } finally {
        docStore.release(nbDocId);
      }
    });

    if (lockRes.acquired && lockRes.value !== null && lockRes.value.segmentsRecovered > 0) {
      summaries.push(lockRes.value);
    }
  }

  return summaries;
}
