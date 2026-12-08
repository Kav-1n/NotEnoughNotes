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
import { readAllRecChunks, readSegmentChunks, writeRecChunk } from './chunks';
import { PLAYBACK_RATES, SAVED_TOAST_DURATION_MS, WEB_LOCK_PREFIX } from './constants';
import { negotiateCodec } from './recorder';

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

  it('shows micPermissionDenied toast and performs zero writes when microphone permission is denied (A14)', async () => {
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
      expect(harness.toasts).toEqual([
        { key: 'audio.micPermissionDenied', tone: 'warning', icon: 'mic-off' },
      ]);
      expect(await readAllRecChunks(h.services.store)).toEqual([]);

      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      expect(notebookOf(nbDoc, h.services.model).recordings.list({ includeTrashed: true })).toEqual(
        [],
      );
      h.services.docStore.release(nbDocId);
      await harness.audio.dispose();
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

      const savedToast = harness.toasts[harness.toasts.length - 1];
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

  it('recovers orphan recChunks on boot (existing notebook, missing entry, gone notebook -> recoveredFrom), skips live Web Locks, and never raises S13 banner (S14, A12)', async () => {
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

      // 4. Never raises S13 interrupted banner after boot recovery!
      expect(tabB.audio.interruptedFor(existingNb.id)).toBeNull();
      if (recoveredNb) {
        expect(tabB.audio.interruptedFor(recoveredNb.id)).toBeNull();
      }

      releaseLiveLock();
      await tabB.audio.dispose();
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
});
