import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_ORIGIN,
  createNotebookHistory,
  notebookDocId,
  notebookOf,
  pageDocId,
  pageOf,
} from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { createFakeLockManager, createTestAudioHarness } from '@/test/audio';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import {
  readAllRecChunks,
  readSegmentChunks,
  sealSegmentFromChunks,
  writeRecChunk,
} from './chunks';
import {
  PENDING_AUDIO_CAP_MS,
  PLAYBACK_RATES,
  SAVED_TOAST_DURATION_MS,
  WEB_LOCK_PREFIX,
} from './constants';
import { negotiateCodec } from './recorder';
import { createAudioService } from './service';
import { runAudioBootRecovery } from './recovery';

interface SavedToastView {
  readonly key: string;
  readonly durationMs?: number;
  readonly action?: { readonly run: () => void };
}

describe('src/features/audio/service — codec order, clockFor, pause/resume, S13 backgrounding, S14 boot recovery & multi-segment player', () => {
  it('negotiates MediaRecorder codecs in strict ADR-0005 §8 order (48 kbps Opus WebM -> 64 kbps AAC MP4 -> MP4)', () => {
    expect(negotiateCodec(() => true)).toEqual({
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 48_000,
    });
    expect(negotiateCodec((m) => m !== 'audio/webm;codecs=opus')).toEqual({
      mimeType: 'audio/mp4;codecs=mp4a.40.2',
      audioBitsPerSecond: 64_000,
    });
    expect(negotiateCodec((m) => m === 'audio/mp4')).toEqual({
      mimeType: 'audio/mp4',
      audioBitsPerSecond: 64_000,
    });
    expect(negotiateCodec(() => false)).toEqual({
      mimeType: '',
      audioBitsPerSecond: 64_000,
    });
  });

  it('sets micBlocked start error, announces politely, and performs zero writes when microphone permission is denied (A14, M1, M3)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Bio 101' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { denyPermission: true },
      });

      await harness.audio.record(nb.id);
      expect(harness.audio.state()).toEqual({ kind: 'idle' });
      expect(harness.audio.startErrorFor?.(nb.id)).toEqual({
        notebookId: nb.id,
        kind: 'micBlocked',
      });
      expect(harness.announcements.some((a) => a.includes('Safari'))).toBe(true);
      expect(await readAllRecChunks(h.services.store)).toEqual([]);

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      expect(notebookOf(nbDoc, h.services.model).recordings.list({ includeTrashed: true })).toEqual(
        [],
      );
      h.services.docStore.release(nbDocId);

      harness.audio.dismissStartError?.(nb.id);
      expect(harness.audio.startErrorFor?.(nb.id)).toBeNull();
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('M2/R2/R3: maps NotReadableError, NotFoundError, unsupported codec, and unknown getUserMedia errors distinctly', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Physics' });

      // NotReadableError -> micInUse banner
      const inUse = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: {
          getUserMediaError: new DOMException('Device busy', 'NotReadableError'),
        },
      });
      await inUse.audio.record(nb.id);
      expect(inUse.audio.startErrorFor?.(nb.id)).toEqual({ notebookId: nb.id, kind: 'micInUse' });
      await inUse.audio.dispose();

      // NotFoundError -> micMissing banner
      const missing = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: {
          getUserMediaError: new DOMException('No mic', 'NotFoundError'),
        },
      });
      await missing.audio.record(nb.id);
      expect(missing.audio.startErrorFor?.(nb.id)).toEqual({
        notebookId: nb.id,
        kind: 'micMissing',
      });
      await missing.audio.dispose();

      // Unsupported codec -> notSupported banner
      const unsupported = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { supportedMimeTypes: [] },
      });
      await unsupported.audio.record(nb.id);
      expect(unsupported.audio.startErrorFor?.(nb.id)).toEqual({
        notebookId: nb.id,
        kind: 'notSupported',
      });
      await unsupported.audio.dispose();

      // Unknown error -> >= 8s action toast (startFailed with Try again)
      const unknown = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { getUserMediaError: new Error('Unexpected failure') },
      });
      await unknown.audio.record(nb.id);
      const lastToast = unknown.toasts[unknown.toasts.length - 1] as
        | {
            readonly key?: string;
            readonly durationMs?: number;
            readonly action?: { readonly key?: string };
          }
        | undefined;
      expect(lastToast?.key).toBe('audio.startFailed');
      expect(lastToast?.durationMs).toBeGreaterThanOrEqual(8000);
      expect(lastToast?.action?.key).toBe('audio.tryAgain');
      await unknown.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('M5/R4/n3: cleans up tracks, locks, empty row and name numbers when recorder throws after getUserMedia, and seals on recorder.onerror', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Chem' });
      let trackStopped = false;
      const customLocks = createFakeLockManager();

      const failingHarness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        lockManager: customLocks,
        autoRecover: false,
        captureOptions: {
          createRecorderError: new DOMException('Encoder unavailable', 'NotSupportedError'),
        },
      });
      const origGetUserMedia = failingHarness.capture.adapter.getUserMedia.bind(
        failingHarness.capture.adapter,
      );
      const patchedAdapter = {
        ...failingHarness.capture.adapter,
        async getUserMedia(constraints: MediaStreamConstraints) {
          const stream = await origGetUserMedia(constraints);
          const tracks = stream.getTracks().map((tr) => ({
            ...tr,
            stop() {
              trackStopped = true;
              tr.stop();
            },
          }));
          return {
            getAudioTracks: () => tracks,
            getTracks: () => tracks,
          };
        },
      };
      const serviceWithPatch = createAudioService({
        ...h.services,
        library: h.services.library.accessor,
        capture: patchedAdapter,
        locks: customLocks.locks,
        autoRecover: false,
        showToast: (toast: unknown) => {
          (failingHarness.toasts as unknown[]).push(toast);
          return () => undefined;
        },
      });

      // Must resolve (never reject), stop tracks, release lock, create 0 rows, show >= 8s startFailed toast
      await expect(serviceWithPatch.record(nb.id)).resolves.toBeUndefined();
      expect(trackStopped).toBe(true);
      expect(serviceWithPatch.state()).toEqual({ kind: 'idle' });
      const failToast = failingHarness.toasts[failingHarness.toasts.length - 1] as
        { readonly key?: string; readonly durationMs?: number } | undefined;
      expect(failToast?.key).toBe('audio.startFailed');
      expect(failToast?.durationMs).toBeGreaterThanOrEqual(8000);

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      expect(notebookOf(nbDoc, h.services.model).recordings.list({ includeTrashed: true })).toEqual(
        [],
      );
      h.services.docStore.release(nbDocId);
      await serviceWithPatch.dispose();
      await failingHarness.audio.dispose();

      // Now verify recorder.onerror mid-recording seals saved chunks and notifies user (R4)
      const okHarness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });
      await okHarness.audio.record(nb.id);
      const rec = okHarness.capture.latestRecorder();
      expect(rec).not.toBeNull();
      h.clock.advance(2_100);
      await vi.waitFor(async () => {
        expect((await readAllRecChunks(h.services.store)).length).toBeGreaterThan(0);
      });
      rec?.triggerError(new Event('error'));
      await vi.waitFor(() => {
        expect(okHarness.audio.state()).toEqual({ kind: 'idle' });
        const errToast = okHarness.toasts[okHarness.toasts.length - 1] as
          { readonly key?: string; readonly durationMs?: number } | undefined;
        expect(errToast?.key).toBe('audio.recorderErrorSavedToast');
        expect(errToast?.durationMs).toBeGreaterThanOrEqual(8000);
      });
      // n3: first successful recording after failed start is named "Recording 1" (no wasted number)
      const nbDoc2 = await h.services.docStore.open(nbDocId);
      const recs = notebookOf(nbDoc2, h.services.model).recordings.list();
      expect(recs).toHaveLength(1);
      expect(recs[0]?.title).toBe('Recording 1');
      expect(recs[0]?.segments.length).toBeGreaterThanOrEqual(1);
      h.services.docStore.release(nbDocId);
      await okHarness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('flushes 1 s chunks (< 1 s loss on hard kill), excludes paused intervals from offsetMs, stamps only owning notebook via clockFor, and keeps Pause/Resume in-segment', async () => {
    const bridge = createFakeBridge();
    const h = await createTestServices({ bridge });
    try {
      const nbA = h.services.library.accessor.notebooks.create({ title: 'Notebook A' });
      const nbB = h.services.library.accessor.notebooks.create({ title: 'Notebook B' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: { autoFireStart: false },
      });

      const clockA = harness.audio.clockFor(nbA.id);
      const clockB = harness.audio.clockFor(nbB.id);
      expect(clockA.current()).toBeNull();
      expect(clockB.current()).toBeNull();

      // Start recording before MediaRecorder 'start' event fires -> clock MUST still return null!
      await harness.audio.record(nbA.id);
      const recState0 = harness.audio.state();
      expect(recState0.kind).toBe('recording');
      if (recState0.kind !== 'recording') throw new Error('expected recording');
      expect(recState0.started).toBe(false);
      expect(clockA.current()).toBeNull();

      // Idle gate blocker reports busy while recording
      expect(h.idle.blockers.some((b) => b.id === 'audio' && b.isBusy())).toBe(true);
      // Wake lock held while recording
      expect(bridge.activeWakeLocks.size).toBe(1);
      // Web Lock held while recording
      expect(harness.lockManager.isHeld(`${WEB_LOCK_PREFIX}${recState0.recordingId}`)).toBe(true);

      // Fire MediaRecorder 'start'
      const recorder = harness.capture.latestRecorder();
      expect(recorder?.startTimesliceMs).toBe(1000);
      recorder?.fireStart();
      expect(clockA.current()).toEqual({ recordingId: recState0.recordingId, offsetMs: 0 });
      // Owning notebook isolation: nbB's clock stays null!
      expect(clockB.current()).toBeNull();

      // Advance 2,300 ms -> two 1 s chunks written to recChunks
      h.clock.advance(2_300);
      expect(clockA.current()?.offsetMs).toBe(2_300);
      expect(clockB.current()).toBeNull();
      await vi.waitFor(async () => {
        const mid = await readSegmentChunks(h.services.store, recState0.recordingId, 0);
        expect(mid).toHaveLength(2);
        expect(mid[1]?.peaks?.length).toBeGreaterThanOrEqual(20);
      });

      // Pause in-segment: wake lock released, Web Lock STILL held, clock returns null, zero segments sealed!
      harness.audio.pause();
      expect(harness.audio.state().kind).toBe('paused');
      expect(clockA.current()).toBeNull();
      expect(bridge.activeWakeLocks.size).toBe(0);
      expect(harness.lockManager.isHeld(`${WEB_LOCK_PREFIX}${recState0.recordingId}`)).toBe(true);

      // Advance 5,000 ms while paused -> paused strokes get null clock, elapsed stays 2,300 ms!
      h.clock.advance(5_000);
      expect(clockA.current()).toBeNull();

      const nbDocId = notebookDocId(nbA.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      expect(
        notebookOf(nbDoc, h.services.model).recordings.get(recState0.recordingId)?.segments,
      ).toEqual([]);

      // Resume in-segment: MediaRecorder.resume() called, wake lock re-acquired, clock resumes from 2,300 ms!
      harness.audio.resume();
      await Promise.resolve();
      expect(recorder?.pauseCount).toBe(1);
      expect(recorder?.resumeCount).toBe(1);
      expect(bridge.activeWakeLocks.size).toBe(1);
      h.clock.advance(1_200);
      expect(clockA.current()?.offsetMs).toBe(3_500);

      // Stop: seals single segment (durationMs = 3,500), deletes recChunks, releases locks, shows >= 8s toast, NO auto-open!
      await harness.audio.stop();
      expect(harness.audio.state()).toEqual({ kind: 'idle' });
      expect(h.idle.blockers.some((b) => b.id === 'audio' && b.isBusy())).toBe(false);
      expect(bridge.activeWakeLocks.size).toBe(0);
      expect(harness.lockManager.isHeld(`${WEB_LOCK_PREFIX}${recState0.recordingId}`)).toBe(false);
      expect(await readSegmentChunks(h.services.store, recState0.recordingId, 0)).toEqual([]);

      const sealedEntry = notebookOf(nbDoc, h.services.model).recordings.get(recState0.recordingId);
      expect(sealedEntry?.segments).toHaveLength(1);
      expect(sealedEntry?.segments[0]?.durationMs).toBe(3_500);

      // A plain view of the last toast: property access and narrowing on the full AudioToastInput union (one member
      // per string key) exceed TypeScript's union size limit (TS2590) once the string catalogue grows.
      const savedToast: SavedToastView | undefined = harness.toasts[harness.toasts.length - 1];
      expect(savedToast?.key).toBe('audio.savedToast');
      expect(savedToast?.durationMs).toBe(SAVED_TOAST_DURATION_MS);
      expect(SAVED_TOAST_DURATION_MS).toBeGreaterThanOrEqual(8_000);

      // Clicking toast Play action opens player and starts playback
      if (savedToast?.key === 'audio.savedToast') {
        savedToast.action?.run();
      }
      await vi.waitFor(() => {
        expect(harness.audio.state().kind).toBe('playing');
      });

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('seals on hidden via bridge.runInBackground, exposes S13 interrupted prompt, and resumes segmentIndex + 1 on the same recordingId', async () => {
    const baseBridge = createFakeBridge();
    const backgroundRuns: string[] = [];
    const bridge = {
      ...baseBridge,
      runInBackground<T>(name: string, task: () => Promise<T>): Promise<T> {
        backgroundRuns.push(name);
        return baseBridge.runInBackground(name, task);
      },
    };
    const h = await createTestServices({ bridge });
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Chemistry' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      await harness.audio.record(nb.id);
      const st0 = harness.audio.state();
      const firstRecId = st0.kind === 'recording' ? st0.recordingId : '';
      h.clock.advance(2_100);

      // Simulate iPadOS backgrounding ('hidden')
      baseBridge.emitVisibility('hidden');
      await vi.waitFor(() => {
        expect(harness.toasts.some((item) => item.key === 'audio.backgroundSavedToast')).toBe(true);
      });

      expect(backgroundRuns).toContain('audio.sealInterruptedSegment');
      expect(harness.audio.state()).toEqual({ kind: 'idle' });

      const prompt = harness.audio.interruptedFor(nb.id);
      expect(prompt).toMatchObject({
        notebookId: nb.id,
        recordingId: firstRecId,
        nextSegmentIndex: 1,
        priorDurationMs: 2_100,
      });

      // Returning & tapping S13 Resume continues segmentIndex = 1 on the SAME recordingId!
      baseBridge.emitVisibility('visible');
      await harness.audio.resumeInterrupted(nb.id);
      expect(harness.audio.interruptedFor(nb.id)).toBeNull();
      expect(harness.audio.state()).toMatchObject({
        kind: 'recording',
        notebookId: nb.id,
        recordingId: firstRecId,
        segmentIndex: 1,
      });

      h.clock.advance(1_500);
      expect(harness.audio.clockFor(nb.id).current()).toEqual({
        recordingId: firstRecId,
        offsetMs: 3_600,
      });

      await harness.audio.stop();

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const entry = notebookOf(nbDoc, h.services.model).recordings.get(firstRecId);
      expect(entry?.segments).toHaveLength(2);
      expect(entry?.segments[0]).toMatchObject({ startMs: 0, durationMs: 2_100 });
      expect(entry?.segments[1]).toMatchObject({ startMs: 2_100, durationMs: 1_500 });
      h.services.docStore.release(nbDocId);

      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('recovers orphan recChunks on boot (existing notebook, missing entry, gone notebook -> recoveredFrom), skips live Web Locks, and raises persisted reload notice for existing notebook (S14, A12, R1)', async () => {
    const sharedLocks = createFakeLockManager();
    const h = await createTestServices();
    try {
      const existingNb = h.services.library.accessor.notebooks.create({ title: 'Existing Notes' });
      const goneNotebookId = 'nb_deleted_long_ago';
      const liveTabRecordingId = 'rec_live_other_tab';
      const existingRecId = 'rec_orphan_existing';
      const goneRecId = 'rec_orphan_gone_nb';

      // Hold Web Lock for liveTabRecordingId as if Tab A is actively recording
      const releaseLiveLock = sharedLocks.holdManually(`${WEB_LOCK_PREFIX}${liveTabRecordingId}`);

      await writeRecChunk(h.services.store, [liveTabRecordingId, 0, 0], {
        notebookId: existingNb.id,
        mime: 'audio/webm;codecs=opus',
        startMs: 0,
        durationMs: 1000,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([1, 2, 3, 4]),
      });
      await writeRecChunk(h.services.store, [existingRecId, 0, 0], {
        notebookId: existingNb.id,
        mime: 'audio/webm;codecs=opus',
        startMs: 0,
        durationMs: 2000,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([5, 6, 7, 8]),
      });
      await writeRecChunk(h.services.store, [goneRecId, 0, 0], {
        notebookId: goneNotebookId,
        mime: 'audio/mp4',
        startMs: 0,
        durationMs: 3000,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([9, 10, 11, 12]),
      });

      // Boot Tab B with autoRecover: true
      const tabB = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        lockManager: sharedLocks,
        autoRecover: true,
      });

      await vi.waitFor(async () => {
        h.frames.step((ms) => {
          h.clock.advance(ms);
        }, 60);
        expect(await readSegmentChunks(h.services.store, goneRecId, 0)).toEqual([]);
      });

      // 1. Live Web-Locked recording was NOT touched — its recChunks still exist!
      expect(await readSegmentChunks(h.services.store, liveTabRecordingId, 0)).toHaveLength(1);

      // 2. Existing notebook received missing recording entry titled library.recoveredRecordingTitle!
      expect(await readSegmentChunks(h.services.store, existingRecId, 0)).toEqual([]);
      const existingDocId = notebookDocId(existingNb.id);
      const existingDoc = await h.services.docStore.open(existingDocId);
      const recoveredInExisting = notebookOf(existingDoc, h.services.model).recordings.get(
        existingRecId,
      );
      expect(recoveredInExisting).not.toBeNull();
      expect(recoveredInExisting?.title).toContain('Recovered recording');
      expect(recoveredInExisting?.segments[0]?.durationMs).toBe(2000);
      h.services.docStore.release(existingDocId);

      // 3. Gone notebook created a `recoveredFrom` notebook in Library!
      const recoveredNb = h.services.library.accessor.findRecoveredFrom(goneNotebookId);
      expect(recoveredNb).not.toBeNull();
      expect(recoveredNb?.recoveredFrom).toBe(goneNotebookId);
      expect(recoveredNb?.title).toContain('Recovered recording');

      // 4. R1 (M6): raises a persisted one-time reload notice for the existing notebook,
      //    and keeps no notice for the gone notebook (B9's Recovered badge/banner applies there).
      const reloadPrompt = tabB.audio.interruptedFor(existingNb.id);
      expect(reloadPrompt).toMatchObject({
        notebookId: existingNb.id,
        recordingId: existingRecId,
        reason: 'reloaded',
        nextSegmentIndex: 1,
        priorDurationMs: 2000,
      });
      expect(reloadPrompt?.offerPlayOnly).toBeFalsy();
      // Rn4: reload notice is announced politely to screen readers
      expect(
        tabB.announcements.some((a) =>
          a.includes('Recording stopped when NotEnoughNotes reloaded'),
        ),
      ).toBe(true);
      if (recoveredNb) {
        expect(tabB.audio.interruptedFor(recoveredNb.id)).toBeNull();
      }

      // Reloading again before acting rehydrates the persisted notice; >30 min later offers Play only (R1).
      await tabB.audio.dispose();
      h.clock.advance(31 * 60 * 1000);
      const tabC = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        lockManager: sharedLocks,
        autoRecover: true,
      });
      await vi.waitFor(() => {
        h.frames.step((ms) => {
          h.clock.advance(ms);
        }, 60);
        expect(tabC.audio.interruptedFor(existingNb.id)?.offerPlayOnly).toBe(true);
      });
      tabC.audio.dismissInterrupted(existingNb.id);
      expect(tabC.audio.interruptedFor(existingNb.id)).toBeNull();

      releaseLiveLock();
      await tabC.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('plays multi-segment recordings with <= 2 <audio> elements, revokes dropped URLs, uses stored durationMs, supports 0.5x..2x rates, S2 missing-blob states, rename & delete with AUDIO_ORIGIN', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'History' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const pgDoc = await h.services.docStore.open(pageDocId('pg_hist_1'));
      const history = createNotebookHistory({
        docs: h.services.docStore,
        origins: h.services.origins,
      });
      history.attach(nbDocId, nbDoc);
      history.attach(pageDocId('pg_hist_1'), pgDoc);

      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const pgAcc = pageOf(pgDoc, h.services.model);
      pgAcc.ensureMeta({ pageId: 'pg_hist_1', notebookId: nb.id }, 'system');

      // Seed a 3-segment recording + 1 missing-blob recording
      const sha0 = await h.services.blobStore.put(
        new Blob([new Uint8Array([1, 2])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const sha1 = await h.services.blobStore.put(
        new Blob([new Uint8Array([3, 4])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const sha2 = await h.services.blobStore.put(
        new Blob([new Uint8Array([5, 6])], { type: 'audio/mp4' }),
        'audio/mp4',
      );

      const rec = nbAcc.recordings.create(
        { id: 'rec_multiseg_001', title: 'Part 1' },
        AUDIO_ORIGIN,
      );
      for (const [idx, sha] of [sha0, sha1, sha2].entries()) {
        nbAcc.registerAsset(
          { sha256: sha, kind: 'audio', mime: 'audio/mp4', bytes: 2 },
          AUDIO_ORIGIN,
        );
        nbAcc.recordings.appendSegment(
          rec.id,
          { blob: sha, startMs: idx * 1000, durationMs: 1000, mime: 'audio/mp4' },
          AUDIO_ORIGIN,
        );
      }

      let pendingResolve: ((b: Blob) => void) | null = null;
      let shouldFailDevice: string | null = null;
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        requestBlob: () =>
          new Promise<Blob>((resolve, reject) => {
            if (shouldFailDevice !== null) {
              reject(Object.assign(new Error('not uploaded'), { device: shouldFailDevice }));
              return;
            }
            pendingResolve = resolve;
          }),
      });

      await harness.audio.play(nb.id, rec.id, 0);
      await vi.waitFor(() => {
        expect(harness.playback.liveUrls.size).toBe(2);
      });

      // Stored durationMs (3000 ms) used despite fake <audio>.duration === Infinity!
      expect(harness.audio.state()).toMatchObject({
        kind: 'playing',
        recordingId: rec.id,
        durationMs: 3_000,
      });
      expect(harness.audio.playerDiagnostics()?.liveElementCount).toBeLessThanOrEqual(2);
      expect(harness.playback.maxConcurrentLiveUrls).toBeLessThanOrEqual(2);

      // Advance across segment 0 -> segment 1 -> preload segment 2
      h.clock.advance(1_050);
      await vi.waitFor(() => {
        expect(harness.playback.revokedUrls.length).toBeGreaterThanOrEqual(1);
      });
      expect(harness.audio.playerDiagnostics()?.liveElementCount).toBeLessThanOrEqual(2);
      expect(harness.playback.maxConcurrentLiveUrls).toBeLessThanOrEqual(2);
      expect(harness.audio.playerDiagnostics()?.lastTransitionGapMs).toBeLessThan(50);

      // Test all 6 speeds + preservesPitch
      for (const rate of PLAYBACK_RATES) {
        harness.audio.setRate(rate);
        expect(h.services.device.get('audio.playbackRate')).toBe(rate);
        const latestEl = harness.playback.elements[harness.playback.elements.length - 1];
        expect(latestEl?.playbackRate).toBe(rate);
        expect(latestEl?.preservesPitch).toBe(true);
      }

      // Draw a stroke so canvas Undo has an entry, then Rename & Delete recording -> D6 Undo must NOT touch audio!
      history.run('stroke', { pageId: 'pg_hist_1' }, () => {
        pgAcc.setStroke('s_canvas', new Uint8Array([1, 2, 3]), 'local');
      });
      await harness.audio.renameRecording(nb.id, rec.id, 'Renamed Multi');
      expect(nbAcc.recordings.get(rec.id)?.title).toBe('Renamed Multi');
      history.undo();
      expect(pgAcc.strokeIds()).toEqual([]);
      expect(nbAcc.recordings.get(rec.id)?.title).toBe('Renamed Multi');

      await harness.audio.deleteRecording(nb.id, rec.id);
      expect(nbAcc.recordings.list()).toEqual([]);
      expect(harness.audio.state()).toEqual({ kind: 'idle' });
      expect(harness.playback.liveUrls.size).toBe(0);

      // Test S2 missing-blob states ('downloading', 'notUploadedYet', 'availableOnline')
      const missingSha = 'f'.repeat(64);
      const recMissing = nbAcc.recordings.create(
        { id: 'rec_missing_blob', title: 'Cloud' },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        recMissing.id,
        { blob: missingSha, startMs: 0, durationMs: 2_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      const playPromise = harness.audio.play(nb.id, recMissing.id, 0);
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({
          missingBlob: { kind: 'downloading' },
        });
      });
      const resolver = pendingResolve as ((b: Blob) => void) | null;
      resolver?.(new Blob([new Uint8Array([7, 8])], { type: 'audio/mp4' }));
      await playPromise;
      expect(harness.audio.state()).toMatchObject({
        kind: 'playing',
        missingBlob: null,
      });

      harness.audio.closePlayer();
      shouldFailDevice = "Kav1n's iPad";
      await harness.audio.play(nb.id, recMissing.id, 0);
      expect(harness.audio.state()).toMatchObject({
        kind: 'pausedPlayback',
        missingBlob: { kind: 'notUploadedYet', device: "Kav1n's iPad" },
      });

      harness.audio.closePlayer();
      harness.playback.setOnline(false);
      await harness.audio.play(nb.id, recMissing.id, 0);
      expect(harness.audio.state()).toMatchObject({
        kind: 'pausedPlayback',
        missingBlob: { kind: 'availableOnline' },
      });
      expect(t('blob.downloading')).toBeTruthy();

      history.destroy();
      h.services.docStore.release(pageDocId('pg_hist_1'));
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('M1: recovers from transient QuotaExceededError on recChunks put and seals all chunks in order without holes', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'M1 Transient Quota' });
      const baseStore = h.services.store;
      let recPutAttempt = 0;
      const wrappedStore: typeof baseStore = {
        ...baseStore,
        tx(stores, mode, fn, options) {
          if (mode === 'readwrite' && stores.includes('recChunks')) {
            recPutAttempt += 1;
            // Reject attempts 2 and 3 (chunk 2), recover from attempt 4 onward
            if (recPutAttempt === 2 || recPutAttempt === 3) {
              return Promise.reject(
                new DOMException('Storage quota exceeded', 'QuotaExceededError'),
              );
            }
          }
          return baseStore.tx(stores, mode, fn, options);
        },
      };

      const harness = createTestAudioHarness({
        ...h.services,
        store: wrappedStore,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: {
          autoTimesliceClock: undefined,
          emitTailOnStop: false,
          supportedMimeTypes: ['audio/mp4'],
        },
      });

      await harness.audio.record(nb.id);
      const rec = harness.capture.latestRecorder();
      expect(rec).not.toBeNull();

      // Chunk 1 succeeds immediately
      h.clock.advance(1_000);
      rec?.emitChunk(new Uint8Array([10]));
      await vi.waitFor(() => {
        expect(recPutAttempt).toBe(1);
      });
      expect(harness.audio.state()).toMatchObject({ kind: 'recording', savingProblem: null });

      // Chunk 2 fails (attempt 2) -> RM1 SafetyBanner warning (not blocking durationMs:0 toast) + savingProblem === 'quota'
      h.clock.advance(1_000);
      rec?.emitChunk(new Uint8Array([20]));
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({ kind: 'recording', savingProblem: 'quota' });
      });
      expect(harness.audio.savingWarningFor?.(nb.id)).toBe('quota');
      expect(harness.activeToasts.some((item) => item.key === 'audio.saveWarningQuota')).toBe(
        false,
      );

      // Chunk 3 also sees attempt 3 fail (chunk 2 stays at head of pending queue!)
      h.clock.advance(1_000);
      rec?.emitChunk(new Uint8Array([30]));
      await vi.waitFor(() => {
        expect(recPutAttempt).toBe(3);
      });

      // Chunk 4 triggers drain -> chunk 2, chunk 3, and chunk 4 all succeed in exact order!
      h.clock.advance(1_000);
      rec?.emitChunk(new Uint8Array([40]));
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({ kind: 'recording', savingProblem: null });
      });
      // Persistent warning banner was cleared when writes recovered!
      expect(harness.audio.savingWarningFor?.(nb.id)).toBeNull();

      await harness.audio.stop();

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      const saved = nbAcc.recordings.list();
      expect(saved).toHaveLength(1);
      expect(saved[0]?.segments).toHaveLength(1);

      const segSha = saved[0]?.segments[0]?.blob ?? '';
      const blob = await h.services.blobStore.get(segSha);
      if (!blob) throw new Error('Expected sealed blob');
      const joinedBytes = new Uint8Array(await blob.arrayBuffer());
      expect(Array.from(joinedBytes)).toEqual([10, 20, 30, 40]);

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('M1: unrecoverable write failure seals stored prefix without rejecting stop(), and 30-min cap auto-stops and seals', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'M1 Unrecoverable & Cap' });
      const baseStore = h.services.store;
      let failWrites = false;
      const wrappedStore: typeof baseStore = {
        ...baseStore,
        tx(stores, mode, fn, options) {
          if (failWrites && mode === 'readwrite' && stores.includes('recChunks')) {
            return Promise.reject(new Error('Disk I/O failure'));
          }
          return baseStore.tx(stores, mode, fn, options);
        },
      };

      const harness = createTestAudioHarness({
        ...h.services,
        store: wrappedStore,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: {
          autoTimesliceClock: undefined,
          emitTailOnStop: false,
          supportedMimeTypes: ['audio/mp4'],
        },
      });

      // Part A: Unrecoverable write after 2 saved chunks -> stop() resolves, seals [11, 22], shows partialSaveErrorToast
      await harness.audio.record(nb.id);
      const rec1 = harness.capture.latestRecorder();
      h.clock.advance(1_000);
      rec1?.emitChunk(new Uint8Array([11]));
      h.clock.advance(1_000);
      rec1?.emitChunk(new Uint8Array([22]));
      await vi.waitFor(async () => {
        const all = await readAllRecChunks(baseStore, h.clock.now());
        expect(all).toHaveLength(2);
      });

      failWrites = true;
      h.clock.advance(1_000);
      rec1?.emitChunk(new Uint8Array([33]));
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({ kind: 'recording', savingProblem: 'error' });
      });
      expect(harness.audio.savingWarningFor?.(nb.id)).toBe('error');
      expect(harness.activeToasts.some((item) => item.key === 'audio.saveWarningError')).toBe(
        false,
      );

      await expect(harness.audio.stop()).resolves.toBeUndefined();
      expect(harness.audio.state()).toEqual({ kind: 'idle' });
      expect(harness.audio.savingWarningFor?.(nb.id)).toBeNull();
      expect(harness.toasts).toContainEqual(
        expect.objectContaining({ key: 'audio.partialSaveErrorToast', tone: 'danger' }),
      );

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      const savedAfterPartA = nbAcc.recordings.list();
      expect(savedAfterPartA).toHaveLength(1);
      const prefixSha = savedAfterPartA[0]?.segments[0]?.blob ?? '';
      const prefixBlob = await h.services.blobStore.get(prefixSha);
      if (!prefixBlob) throw new Error('Expected prefix blob');
      expect(Array.from(new Uint8Array(await prefixBlob.arrayBuffer()))).toEqual([11, 22]);

      // Part B: 30-minute pending audio cap stops and seals stored prefix automatically with pendingCapToast
      failWrites = false;
      await harness.audio.record(nb.id);
      const rec2 = harness.capture.latestRecorder();
      h.clock.advance(1_000);
      rec2?.emitChunk(new Uint8Array([77]));
      await vi.waitFor(async () => {
        const all = await readAllRecChunks(baseStore, h.clock.now());
        expect(all.length).toBeGreaterThanOrEqual(1);
      });

      failWrites = true;
      h.clock.advance(PENDING_AUDIO_CAP_MS + 1_000);
      rec2?.emitChunk(new Uint8Array([88]));

      await vi.waitFor(() => {
        expect(harness.audio.state()).toEqual({ kind: 'idle' });
      });
      expect(harness.toasts).toContainEqual(
        expect.objectContaining({ key: 'audio.pendingCapToast', tone: 'danger' }),
      );
      expect(nbAcc.recordings.list()).toHaveLength(2);
      expect(nbAcc.recordings.list()[1]?.segments).toHaveLength(1);

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('M2: sealing twice and crash between docStore.flush() and deleteSegmentChunks both produce one segment with unchanged timeline', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'M2 Idempotent Seal' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      nbAcc.recordings.create({ id: 'rec_m2_dup', title: 'Lecture M2' }, AUDIO_ORIGIN);

      await writeRecChunk(h.services.store, ['rec_m2_dup', 0, 0], {
        notebookId: nb.id,
        mime: 'audio/mp4',
        startMs: 0,
        durationMs: 2_000,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([1, 2, 3, 4]),
      });

      const pumpRecovery = async (): Promise<void> => {
        let done = false;
        const p = runAudioBootRecovery({
          store: h.services.store,
          docStore: h.services.docStore,
          blobStore: h.services.blobStore,
          library: h.services.library.accessor,
          model: h.services.model,
          scheduler: h.services.scheduler,
          clock: h.clock,
          ids: h.services.ids,
          locks: null,
        }).finally(() => {
          done = true;
        });
        const isDone = (): boolean => done;
        while (!isDone()) {
          h.frames.step((ms) => {
            h.clock.advance(ms);
          }, 60);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await p;
      };

      // Run recovery 1 -> seals segment [0..2000]
      await pumpRecovery();
      expect(nbAcc.recordings.get('rec_m2_dup')?.segments).toHaveLength(1);
      expect(nbAcc.recordings.get('rec_m2_dup')?.segments[0]).toMatchObject({
        startMs: 0,
        durationMs: 2_000,
      });

      // Simulate crash between flush() and deleteSegmentChunks: identical chunk row is still in recChunks on next boot!
      await writeRecChunk(h.services.store, ['rec_m2_dup', 0, 0], {
        notebookId: nb.id,
        mime: 'audio/mp4',
        startMs: 0,
        durationMs: 2_000,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([1, 2, 3, 4]),
      });

      await pumpRecovery();

      // Must still have ONE segment at startMs=0, durationMs=2000, and recChunks cleaned up!
      const segmentsAfter = nbAcc.recordings.get('rec_m2_dup')?.segments ?? [];
      expect(segmentsAfter).toHaveLength(1);
      expect(segmentsAfter[0]).toMatchObject({ startMs: 0, durationMs: 2_000 });
      const remainingRows = await h.services.store.tx(['recChunks'], 'readonly', (tx) =>
        tx.objectStore('recChunks').count(),
      );
      expect(remainingRows).toBe(0);

      // Direct sealSegmentFromChunks twice on identical chunks also yields one segment
      await writeRecChunk(h.services.store, ['rec_m2_dup', 1, 0], {
        notebookId: nb.id,
        mime: 'audio/mp4',
        startMs: 2_000,
        durationMs: 1_500,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([9, 8, 7]),
      });
      await sealSegmentFromChunks({
        store: h.services.store,
        blobStore: h.services.blobStore,
        docStore: h.services.docStore,
        notebook: nbAcc,
        recordingId: 'rec_m2_dup',
        segmentIndex: 1,
        startMs: 2_000,
        durationMs: 1_500,
        mime: 'audio/mp4',
      });
      await writeRecChunk(h.services.store, ['rec_m2_dup', 1, 0], {
        notebookId: nb.id,
        mime: 'audio/mp4',
        startMs: 2_000,
        durationMs: 1_500,
        createdAtMs: h.clock.now(),
        data: new Uint8Array([9, 8, 7]),
      });
      await sealSegmentFromChunks({
        store: h.services.store,
        blobStore: h.services.blobStore,
        docStore: h.services.docStore,
        notebook: nbAcc,
        recordingId: 'rec_m2_dup',
        segmentIndex: 1,
        startMs: 2_000,
        durationMs: 1_500,
        mime: 'audio/mp4',
      });
      expect(nbAcc.recordings.get('rec_m2_dup')?.segments).toHaveLength(2);
      expect(nbAcc.recordings.get('rec_m2_dup')?.segments[1]).toMatchObject({
        startMs: 2_000,
        durationMs: 1_500,
      });

      h.services.docStore.release(nbDocId);
    } finally {
      await h.dispose();
    }
  });

  it('T12a: two segments with byte-identical audio are both kept, a repeat seal of either stays one, and recovery re-seals do not duplicate or drop either', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'T12a identical' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      nbAcc.recordings.create({ id: 'rec_t12a', title: 'Same bytes' }, AUDIO_ORIGIN);
      const bytes = new Uint8Array([5, 4, 3, 2, 1]);
      const row = async (segIdx: number, startMs: number): Promise<void> =>
        writeRecChunk(h.services.store, ['rec_t12a', segIdx, 0], {
          notebookId: nb.id,
          mime: 'audio/mp4',
          startMs,
          durationMs: 2_000,
          createdAtMs: h.clock.now(),
          data: bytes,
        });
      const seal = (segIdx: number, startMs: number) =>
        sealSegmentFromChunks({
          store: h.services.store,
          blobStore: h.services.blobStore,
          docStore: h.services.docStore,
          notebook: nbAcc,
          recordingId: 'rec_t12a',
          segmentIndex: segIdx,
          startMs,
          durationMs: 2_000,
          mime: 'audio/mp4',
        });
      const segs = () => nbAcc.recordings.get('rec_t12a')?.segments ?? [];
      const rowsLeft = () =>
        h.services.store.tx(['recChunks'], 'readonly', (tx) => tx.objectStore('recChunks').count());

      await row(0, 0);
      const first = await seal(0, 0);
      await row(1, 2_000);
      const second = await seal(1, 2_000);
      expect(first?.alreadySealed).toBe(false);
      expect(second?.alreadySealed).toBe(false);
      expect(first?.sha256).toBe(second?.sha256);
      expect(segs().map((s) => s.startMs)).toEqual([0, 2_000]);
      expect(await rowsLeft()).toBe(0);

      // Repeat seal of the same segment (crash between flush and delete): still two segments.
      await row(1, 2_000);
      expect((await seal(1, 2_000))?.alreadySealed).toBe(true);
      await row(0, 0);
      expect((await seal(0, 0))?.alreadySealed).toBe(true);
      expect(segs()).toHaveLength(2);
      expect(await rowsLeft()).toBe(0);

      // Boot recovery re-seals both (rows left over, segment 0 stored with startMs 0 so its
      // start is derived): still two segments, none appended twice.
      await row(0, 0);
      await row(1, 2_000);
      const runRecovery = async (): Promise<void> => {
        let done = false;
        const p = runAudioBootRecovery({
          store: h.services.store,
          docStore: h.services.docStore,
          blobStore: h.services.blobStore,
          library: h.services.library.accessor,
          model: h.services.model,
          scheduler: h.services.scheduler,
          clock: h.clock,
          ids: h.services.ids,
          locks: null,
        }).finally(() => {
          done = true;
        });
        const isDone = (): boolean => done;
        while (!isDone()) {
          h.frames.step((ms) => {
            h.clock.advance(ms);
          }, 60);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        await p;
      };
      await runRecovery();
      expect(segs().map((s) => s.startMs)).toEqual([0, 2_000]);
      expect(await rowsLeft()).toBe(0);

      // Recovery of a never-sealed pair (fresh recording): both are appended.
      nbAcc.recordings.create({ id: 'rec_t12a_b', title: 'Same bytes B' }, AUDIO_ORIGIN);
      for (const [segIdx, startMs] of [
        [0, 0],
        [1, 2_000],
      ] as const) {
        await writeRecChunk(h.services.store, ['rec_t12a_b', segIdx, 0], {
          notebookId: nb.id,
          mime: 'audio/mp4',
          startMs,
          durationMs: 2_000,
          createdAtMs: h.clock.now(),
          data: bytes,
        });
      }
      await runRecovery();
      expect(nbAcc.recordings.get('rec_t12a_b')?.segments.map((s) => s.startMs)).toEqual([
        0, 2_000,
      ]);
      expect(await rowsLeft()).toBe(0);

      h.services.docStore.release(nbDocId);
    } finally {
      await h.dispose();
    }
  });

  it('T13a (T12a-review m2): fractional startMs re-seals stay one segment, and three byte-identical derived-start segments recover as three (positions claimed after every seal)', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'T13a identical' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      nbAcc.ensureMeta({ notebookId: nb.id }, 'system');
      const bytes = new Uint8Array([9, 8, 7, 6, 5]);
      const row = (recId: string, segIdx: number, startMs: number): Promise<void> =>
        writeRecChunk(h.services.store, [recId, segIdx, 0], {
          notebookId: nb.id,
          mime: 'audio/mp4',
          startMs,
          durationMs: 1_000,
          createdAtMs: h.clock.now(),
          data: bytes,
        });
      const rowsLeft = () =>
        h.services.store.tx(['recChunks'], 'readonly', (tx) => tx.objectStore('recChunks').count());

      // (1) Mutation 2: identity compares the ROUNDED start. 2000.4 and 2000.2 both round to 2000,
      // so the second seal is the same segment (without Math.round it would append a duplicate).
      nbAcc.recordings.create({ id: 'rec_round', title: 'Round' }, AUDIO_ORIGIN);
      const sealAt = (startMs: number) =>
        sealSegmentFromChunks({
          store: h.services.store,
          blobStore: h.services.blobStore,
          docStore: h.services.docStore,
          notebook: nbAcc,
          recordingId: 'rec_round',
          segmentIndex: 1,
          startMs,
          durationMs: 1_000,
          mime: 'audio/mp4',
        });
      await row('rec_round', 1, 2_000.4);
      expect((await sealAt(2_000.4))?.alreadySealed).toBe(false);
      await row('rec_round', 1, 2_000.2);
      expect((await sealAt(2_000.2))?.alreadySealed).toBe(true);
      expect(nbAcc.recordings.get('rec_round')?.segments.map((s) => s.startMs)).toEqual([2_000]);
      expect(await rowsLeft()).toBe(0);

      // (2) Mutations 5 and 6: three never-sealed segments, identical bytes, stored startMs 0 (a
      // legacy raw-Blob row normalizes to 0), so every start is derived and identity is "first
      // unclaimed segment with this hash". Every appended position must be claimed, and with the
      // right index, or a later segment matches an earlier one and its audio is dropped.
      nbAcc.recordings.create({ id: 'rec_raw3', title: 'Raw3' }, AUDIO_ORIGIN);
      for (const segIdx of [0, 1, 2]) await row('rec_raw3', segIdx, 0);
      let done = false;
      const p = runAudioBootRecovery({
        store: h.services.store,
        docStore: h.services.docStore,
        blobStore: h.services.blobStore,
        library: h.services.library.accessor,
        model: h.services.model,
        scheduler: h.services.scheduler,
        clock: h.clock,
        ids: h.services.ids,
        locks: null,
      }).finally(() => {
        done = true;
      });
      const isDone = (): boolean => done;
      while (!isDone()) {
        h.frames.step((ms) => {
          h.clock.advance(ms);
        }, 60);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await p;
      expect(nbAcc.recordings.get('rec_raw3')?.segments.map((s) => s.startMs)).toEqual([
        0, 1_000, 2_000,
      ]);
      expect(await rowsLeft()).toBe(0);

      h.services.docStore.release(nbDocId);
    } finally {
      await h.dispose();
    }
  });

  it('m2, m3, m4, n1, n2, n4: blocked 2nd-segment play pauses politely at boundary, empty boot skips runtime load, 0-chunk stop trashes row, resume announces distinctly, and partial chunks keep real elapsed ms', async () => {
    const h = await createTestServices();
    try {
      // m3: Boot with autoRecover: true when recChunks is empty -> checks count() === 0 and never enqueues audio.recover.scan
      const enqueueLabels: string[] = [];
      const origEnqueue = h.services.scheduler.enqueue.bind(h.services.scheduler);
      const spiedScheduler = {
        ...h.services.scheduler,
        enqueue(task: Parameters<typeof origEnqueue>[0], signal?: AbortSignal) {
          enqueueLabels.push(task.label);
          return origEnqueue(task, signal);
        },
      };
      const emptyBoot = createTestAudioHarness({
        ...h.services,
        scheduler: spiedScheduler,
        library: h.services.library.accessor,
        autoRecover: true,
      });
      for (let i = 0; i < 4; i++) {
        h.frames.step((ms) => {
          h.clock.advance(ms);
        }, 60);
        await new Promise((r) => setTimeout(r, 0));
      }
      expect(enqueueLabels).not.toContain('audio.recover.scan');
      await emptyBoot.audio.dispose();

      // m4: Start then stop before first chunk -> trashes empty row with AUDIO_ORIGIN and shows nothingRecordedToast
      const nb = h.services.library.accessor.notebooks.create({ title: 'Minor & Nit Suite' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
        captureOptions: {
          autoTimesliceClock: undefined,
          emitTailOnStop: false,
          supportedMimeTypes: ['audio/mp4'],
        },
      });

      await harness.audio.record(nb.id);
      // n2: Pause then Resume announces distinct 'Recording resumed'
      harness.audio.pause();
      harness.audio.resume();
      expect(harness.announcements).toContain(t('audio.resumedAnnounce'));
      expect(t('audio.resumedAnnounce')).not.toBe(t('audio.startedAnnounce'));

      await harness.audio.stop();
      expect(harness.toasts).toContainEqual(
        expect.objectContaining({ key: 'audio.nothingRecordedToast', tone: 'neutral' }),
      );
      expect(harness.toasts.some((item) => item.key === 'audio.savedToast')).toBe(false);

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      expect(nbAcc.recordings.list()).toEqual([]);
      expect(nbAcc.recordings.listTrash()).toHaveLength(1);

      // n4: Partial chunk emitted at 350 ms stores real elapsed 350 ms (not 1000 ms)
      await harness.audio.record(nb.id);
      const st = harness.audio.state();
      const partialRecId = st.kind === 'recording' ? st.recordingId : '';
      const rec = harness.capture.latestRecorder();
      h.clock.advance(350);
      rec?.emitChunk(new Uint8Array([1, 2, 3]));
      await vi.waitFor(async () => {
        const rows = await readSegmentChunks(h.services.store, partialRecId, 0);
        expect(rows).toHaveLength(1);
        expect(rows[0]?.durationMs).toBe(350);
      });
      await harness.audio.stop();
      expect(nbAcc.recordings.get(partialRecId)?.segments[0]?.durationMs).toBe(350);

      // n1: Blank rename uses caller's localized defaultTitle ('Recording 2' for 2nd recording entry)
      await harness.audio.renameRecording(nb.id, partialRecId, '   ');
      expect(nbAcc.recordings.get(partialRecId)?.title).toBe('Recording 2');

      // m2: Multi-segment playback whose 2nd play() rejects pauses at boundary (1000 ms), announces politely, and Play resumes from 1000 ms
      const seg0Sha = await h.services.blobStore.put(
        new Blob([new Uint8Array([1, 2])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const seg1Sha = await h.services.blobStore.put(
        new Blob([new Uint8Array([3, 4])], { type: 'audio/mp4' }),
        'audio/mp4',
      );
      const multi = nbAcc.recordings.create(
        { id: 'rec_m2_block', title: 'Safari Handoff' },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: seg0Sha, kind: 'audio', mime: 'audio/mp4', bytes: 2 },
        AUDIO_ORIGIN,
      );
      nbAcc.registerAsset(
        { sha256: seg1Sha, kind: 'audio', mime: 'audio/mp4', bytes: 2 },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        multi.id,
        { blob: seg0Sha, startMs: 0, durationMs: 1_000, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );
      nbAcc.recordings.appendSegment(
        multi.id,
        { blob: seg1Sha, startMs: 1_000, durationMs: 1_500, mime: 'audio/mp4' },
        AUDIO_ORIGIN,
      );

      const nextCall = harness.playback.playCallCount + 2;
      harness.playback.failPlayOnCall(nextCall);

      await harness.audio.play(nb.id, multi.id, 0);
      await vi.waitFor(() => {
        expect(harness.playback.liveUrls.size).toBe(2);
      });

      // Advance past segment 0 boundary (1000 ms) -> 2nd play() rejects!
      h.clock.advance(1_050);
      await vi.waitFor(() => {
        expect(harness.audio.state()).toMatchObject({
          kind: 'pausedPlayback',
          recordingId: multi.id,
          positionMs: 1_000,
        });
      });
      expect(harness.announcements).toContain(t('audio.playbackPausedAnnounce'));
      // Reused single primary <audio> element!
      expect(harness.audio.playerDiagnostics()?.liveElementCount).toBe(1);

      // User taps Play -> continues cleanly right from the 1000 ms boundary!
      await harness.audio.play(nb.id, multi.id);
      expect(harness.audio.state()).toMatchObject({
        kind: 'playing',
        recordingId: multi.id,
        positionMs: 1_000,
      });
      h.clock.advance(500);
      expect(harness.audio.state()).toMatchObject({
        kind: 'playing',
        positionMs: 1_500,
      });

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });

  it('Rn8: never repeats a default recording name after deleting an earlier recording', async () => {
    const h = await createTestServices();
    try {
      const nb = h.services.library.accessor.notebooks.create({ title: 'Unique Names' });
      const harness = createTestAudioHarness({
        ...h.services,
        library: h.services.library.accessor,
        autoRecover: false,
      });

      // Record Recording 1
      await harness.audio.record(nb.id);
      h.clock.advance(1_100);
      await harness.audio.stop();

      // Record Recording 2
      await harness.audio.record(nb.id);
      h.clock.advance(1_100);
      await harness.audio.stop();

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nbAcc = notebookOf(nbDoc, h.services.model);
      const beforeDelete = nbAcc.recordings.list();
      expect(beforeDelete.map((r) => r.title)).toEqual(['Recording 1', 'Recording 2']);

      // Delete Recording 1, then record again -> must be "Recording 3" (never duplicate "Recording 2")
      const rec1Id = beforeDelete[0]?.id;
      if (!rec1Id) throw new Error('expected Recording 1');
      await harness.audio.deleteRecording(nb.id, rec1Id);

      await harness.audio.record(nb.id);
      h.clock.advance(1_100);
      await harness.audio.stop();

      const after = nbAcc.recordings.list();
      expect(after.map((r) => r.title)).toEqual(['Recording 2', 'Recording 3']);

      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
    } finally {
      await h.dispose();
    }
  });
});
