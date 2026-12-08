// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compose } from '@/app/compose';
import { AUDIO_ORIGIN, notebookDocId, notebookOf } from '@/model';
import { createFakeBridge } from '@/platform/testing';
import { BlobUnavailableError, type SyncHandle } from '@/sync';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('src/app/compose — B8 step 6 wires late requestBlob to services.sync', () => {
  it('routes S2 missing-blob playback through services.sync.engine.requestBlob and surfaces BlobUnavailableError device names', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-audio-url');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);

    const comp = await compose({ bridge: createFakeBridge() });
    try {
      const missingSha = 'a'.repeat(64);
      const pendingSha = 'b'.repeat(64);
      const fetchedBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/mp4' });

      const requestBlobSpy = vi.fn(
        (sha256: string, _priority: 'visible' | 'soon' | 'background') => {
          if (sha256 === missingSha) {
            return Promise.resolve(fetchedBlob);
          }
          return Promise.reject(new BlobUnavailableError('notUploadedYet', 'Kav1n iPad'));
        },
      );

      comp.services.sync = {
        engine: {
          requestBlob: requestBlobSpy,
        },
      } as unknown as SyncHandle;

      const nb = comp.services.library.accessor.notebooks.create({ title: 'Synced Lecture' });
      const nbDocId = notebookDocId(nb.id);
      const nbDoc = await comp.services.docStore.open(nbDocId);
      try {
        const nbAcc = notebookOf(nbDoc, comp.services.model);
        nbAcc.ensureMeta({ notebookId: nb.id }, 'system');

        nbAcc.registerAsset(
          { sha256: missingSha, kind: 'audio', mime: 'audio/mp4', bytes: fetchedBlob.size },
          AUDIO_ORIGIN,
        );
        const rec1 = nbAcc.recordings.create({ title: 'Lecture 1' }, AUDIO_ORIGIN);
        nbAcc.recordings.appendSegment(
          rec1.id,
          { blob: missingSha, mime: 'audio/mp4', startMs: 0, durationMs: 2_000 },
          AUDIO_ORIGIN,
        );

        nbAcc.registerAsset(
          { sha256: pendingSha, kind: 'audio', mime: 'audio/mp4', bytes: 512 },
          AUDIO_ORIGIN,
        );
        const rec2 = nbAcc.recordings.create({ title: 'Lecture 2' }, AUDIO_ORIGIN);
        nbAcc.recordings.appendSegment(
          rec2.id,
          { blob: pendingSha, mime: 'audio/mp4', startMs: 0, durationMs: 2_000 },
          AUDIO_ORIGIN,
        );
        await comp.services.docStore.flush();

        // Missing from local BlobStore -> S2 fetches via services.sync.engine.requestBlob(sha, 'visible')
        expect(await comp.services.blobStore.get(missingSha)).toBeNull();
        await comp.services.audio.play(nb.id, rec1.id, 0);

        expect(requestBlobSpy).toHaveBeenCalledWith(missingSha, 'visible');
        expect(comp.services.audio.state()).toMatchObject({
          kind: 'playing',
          recordingId: rec1.id,
          missingBlob: null,
        });

        // Not-uploaded-yet rejection surfaces the originating device name on AudioState.missingBlob
        await comp.services.audio.play(nb.id, rec2.id, 0);
        expect(requestBlobSpy).toHaveBeenCalledWith(pendingSha, 'visible');
        expect(comp.services.audio.state()).toMatchObject({
          kind: 'pausedPlayback',
          recordingId: rec2.id,
          missingBlob: { kind: 'notUploadedYet', device: 'Kav1n iPad' },
        });
      } finally {
        comp.services.docStore.release(nbDocId);
      }
    } finally {
      comp.dispose();
    }
  });
});
