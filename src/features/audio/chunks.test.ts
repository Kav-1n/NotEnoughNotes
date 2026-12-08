import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { AUDIO_ORIGIN, notebookDocId, notebookOf } from '@/model';
import { createTestServices } from '@/test/services';
import {
  deleteSegmentChunks,
  patchWebmDuration,
  readAllRecChunks,
  readSegmentChunks,
  sealSegmentFromChunks,
  writeRecChunk,
} from './chunks';

/** Builds a minimal valid EBML + WebM Segment (unknown size) + Info + Cluster buffer for testing. */
function makeSyntheticWebm(opts?: {
  readonly timestampScaleNs?: number;
  readonly existingDurationFloat64?: number;
}): Uint8Array {
  // EBML header: 0x1A45DFA3, size 0x84 (4 bytes: 0x4286 0x81 0x01)
  const ebmlHeader = [0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01];

  // Info payload: TimestampScale (0x2AD7B1) + optional Duration (0x4489)
  const scale = opts?.timestampScaleNs ?? 1_000_000;
  const scaleBytes = [
    0x2a,
    0xd7,
    0xb1,
    0x84,
    (scale >>> 24) & 0xff,
    (scale >>> 16) & 0xff,
    (scale >>> 8) & 0xff,
    scale & 0xff,
  ];

  const durBytes: number[] = [];
  if (opts?.existingDurationFloat64 !== undefined) {
    const b = new Uint8Array(11);
    b[0] = 0x44;
    b[1] = 0x89;
    b[2] = 0x88;
    new DataView(b.buffer).setFloat64(3, opts.existingDurationFloat64, false);
    durBytes.push(...b);
  }

  const infoPayload = [...scaleBytes, ...durBytes];
  const infoElem = [0x15, 0x49, 0xa9, 0x66, 0x80 | infoPayload.length, ...infoPayload];

  // Minimal Cluster: 0x1F43B675, size 0x84, Timestamp 0xE7 0x81 0x00, dummy 0xA3 0x80
  const cluster = [0x1f, 0x43, 0xb6, 0x75, 0x85, 0xe7, 0x81, 0x00, 0xa3, 0x80];

  // Segment header with unknown size (0x01FF..FF)
  const segHeader = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];

  return new Uint8Array([...ebmlHeader, ...segHeader, ...infoElem, ...cluster]);
}

function readPatchedFloat64Duration(bytes: Uint8Array): number | null {
  for (let i = 0; i + 11 <= bytes.byteLength; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89 && bytes[i + 2] === 0x88) {
      return new DataView(bytes.buffer, bytes.byteOffset + i + 3, 8).getFloat64(0, false);
    }
  }
  return null;
}

describe('src/features/audio/chunks — EBML WebM duration patcher, recChunks store & D5/D6/A12 sealing', () => {
  it('inserts or overwrites EBML Duration (0x4489) accurately and preserves Cluster bytes', () => {
    const unpatched = makeSyntheticWebm();
    expect(readPatchedFloat64Duration(unpatched)).toBeNull();

    const patched = patchWebmDuration(unpatched, 14_250);
    expect(patched.byteLength).toBeGreaterThan(unpatched.byteLength);
    expect(readPatchedFloat64Duration(patched)).toBeCloseTo(14_250, 3);
    // Trailing Cluster bytes stay bit-identical
    expect(Array.from(patched.slice(-10))).toEqual(Array.from(unpatched.slice(-10)));

    // Existing Duration element is overwritten in place without growing buffer
    const withExisting = makeSyntheticWebm({ existingDurationFloat64: 1000 });
    const overwritten = patchWebmDuration(withExisting, 28_500);
    expect(overwritten.byteLength).toBe(withExisting.byteLength);
    expect(readPatchedFloat64Duration(overwritten)).toBeCloseTo(28_500, 3);

    // Custom TimestampScale (500_000 ns = 0.5 ms per unit -> 2000 units for 1000 ms)
    const halfMsScale = makeSyntheticWebm({ timestampScaleNs: 500_000 });
    const scaledPatched = patchWebmDuration(halfMsScale, 1000);
    expect(readPatchedFloat64Duration(scaledPatched)).toBeCloseTo(2000, 3);
  });

  it('never throws on arbitrary malformed/fuzzed byte buffers (fast-check property)', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 0, maxLength: 160 }),
        fc.double({ noNaN: false }),
        (buf, dur) => {
          const out = patchWebmDuration(buf, dur);
          expect(out).toBeInstanceOf(Uint8Array);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('writes, normalizes, reads in chunk order, falls back to Uint8Array, and deletes by segment range', async () => {
    const h = await createTestServices();
    try {
      const blobChunk = new Blob([new Uint8Array([10, 20, 30])], {
        type: 'audio/webm;codecs=opus',
      });
      await writeRecChunk(h.services.store, ['rec_a', 0, 1], {
        notebookId: 'nb_1',
        mime: 'audio/webm;codecs=opus',
        startMs: 0,
        durationMs: 2000,
        createdAtMs: 1000,
        data: blobChunk,
        peaks: new Uint8Array([40, 80]),
      });
      // Out-of-order write + forced Uint8Array fallback (WinCairo WebKit path)
      await writeRecChunk(
        h.services.store,
        ['rec_a', 0, 0],
        {
          notebookId: 'nb_1',
          mime: 'audio/webm;codecs=opus',
          startMs: 0,
          durationMs: 1000,
          createdAtMs: 1000,
          data: blobChunk,
        },
        true,
      );
      await writeRecChunk(h.services.store, ['rec_a', 1, 0], {
        notebookId: 'nb_1',
        mime: 'audio/mp4',
        startMs: 2000,
        durationMs: 1000,
        createdAtMs: 3000,
        data: new Uint8Array([99]),
      });

      const seg0 = await readSegmentChunks(h.services.store, 'rec_a', 0);
      expect(seg0.map((c) => c.key[2])).toEqual([0, 1]);
      expect(seg0[0]?.data).toBeInstanceOf(Uint8Array);
      expect(seg0[1]?.peaks).toEqual(new Uint8Array([40, 80]));

      const all = await readAllRecChunks(h.services.store);
      expect(all).toHaveLength(3);

      await deleteSegmentChunks(h.services.store, 'rec_a', 0);
      expect(await readSegmentChunks(h.services.store, 'rec_a', 0)).toEqual([]);
      expect(await readSegmentChunks(h.services.store, 'rec_a', 1)).toHaveLength(1);
    } finally {
      await h.dispose();
    }
  });

  it('enforces D5 (registerAsset before appendSegment), D6 (AUDIO_ORIGIN), and A12 (keeps recChunks on flush failure)', async () => {
    const h = await createTestServices();
    try {
      const nbEntry = h.services.library.accessor.notebooks.create({ title: 'Physics' });
      const nbDocId = notebookDocId(nbEntry.id);
      const nbDoc = await h.services.docStore.open(nbDocId);
      const nb = notebookOf(nbDoc, h.services.model);
      nb.ensureMeta({ notebookId: nbEntry.id }, 'system');
      const rec = nb.recordings.create({ id: 'rec_d5_test_01', title: 'Lecture' }, AUDIO_ORIGIN);

      const webmBytes = makeSyntheticWebm();
      await writeRecChunk(h.services.store, [rec.id, 0, 0], {
        notebookId: nbEntry.id,
        mime: 'audio/webm;codecs=opus',
        startMs: 0,
        durationMs: 1000,
        createdAtMs: 1000,
        data: webmBytes,
        peaks: new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
      });

      const callOrder: string[] = [];
      const originsUsed: unknown[] = [];
      const wrappedNotebook = {
        ...nb,
        registerAsset(
          asset: Parameters<typeof nb.registerAsset>[0],
          origin?: Parameters<typeof nb.registerAsset>[1],
        ) {
          callOrder.push('registerAsset');
          originsUsed.push(origin);
          return nb.registerAsset(asset, origin);
        },
        recordings: {
          ...nb.recordings,
          appendSegment(
            id: string,
            seg: Parameters<typeof nb.recordings.appendSegment>[1],
            origin?: Parameters<typeof nb.recordings.appendSegment>[2],
          ) {
            callOrder.push('appendSegment');
            originsUsed.push(origin);
            nb.recordings.appendSegment(id, seg, origin);
          },
        },
      };

      // Simulate flush failure first -> recChunks MUST remain intact (A12)!
      const failingDocStore = {
        ...h.services.docStore,
        flush: () => Promise.reject(new Error('Simulated IDB ops flush failure')),
      };
      await expect(
        sealSegmentFromChunks({
          store: h.services.store,
          blobStore: h.services.blobStore,
          docStore: failingDocStore,
          notebook: wrappedNotebook,
          recordingId: rec.id,
          segmentIndex: 0,
          startMs: 0,
          durationMs: 1000,
          mime: 'audio/webm;codecs=opus',
        }),
      ).rejects.toThrow('Simulated IDB ops flush failure');

      // Verify D5 order & D6 AUDIO_ORIGIN
      expect(callOrder).toEqual(['registerAsset', 'appendSegment']);
      expect(originsUsed).toEqual([AUDIO_ORIGIN, AUDIO_ORIGIN]);
      // Verify recChunks were NOT deleted on flush failure!
      expect(await readSegmentChunks(h.services.store, rec.id, 0)).toHaveLength(1);

      // Now seal with working docStore.flush -> recChunks deleted cleanly after flush resolves
      const rec2 = nb.recordings.create({ id: 'rec_d5_test_02', title: 'Lecture 2' }, AUDIO_ORIGIN);
      await writeRecChunk(h.services.store, [rec2.id, 0, 0], {
        notebookId: nbEntry.id,
        mime: 'audio/webm;codecs=opus',
        startMs: 0,
        durationMs: 1200,
        createdAtMs: 1000,
        data: webmBytes,
      });

      const sealed = await sealSegmentFromChunks({
        store: h.services.store,
        blobStore: h.services.blobStore,
        docStore: h.services.docStore,
        notebook: nb,
        recordingId: rec2.id,
        segmentIndex: 0,
        startMs: 0,
        durationMs: 1200,
        mime: 'audio/webm;codecs=opus',
      });
      expect(sealed?.durationMs).toBe(1200);
      expect(await readSegmentChunks(h.services.store, rec2.id, 0)).toEqual([]);
      const storedBlob = await h.services.blobStore.get(sealed?.sha256 ?? '');
      expect(storedBlob).not.toBeNull();

      h.services.docStore.release(nbDocId);
    } finally {
      await h.dispose();
    }
  });

  it('hashes and stores a 45-minute 48 kbps segment (~16.2 MB) well within interactive budget', async () => {
    const h = await createTestServices();
    try {
      // 45 min * 60 s * 6,000 bytes/s = 16,200,000 bytes
      const payload = new Uint8Array(16_200_000);
      payload[0] = 0x55;
      payload[payload.length - 1] = 0xaa;
      const blob = new Blob([payload], { type: 'audio/mp4' });

      const t0 = performance.now();
      const sha = await h.services.blobStore.put(blob, 'audio/mp4');
      const elapsedMs = performance.now() - t0;

      expect(sha).toHaveLength(64);
      expect(elapsedMs).toBeLessThan(2_500);
    } finally {
      await h.dispose();
    }
  });
});
