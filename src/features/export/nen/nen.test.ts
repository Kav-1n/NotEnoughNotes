import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/sha256';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createTestServices, inspectDecodedNenDoc } from '@/test/services';
import * as exportEntry from '../index';
import { loadNenWriter, type NenManifest } from '../index';

const VALID_ENTRY_PATH_RE =
  /^(?:manifest\.json|docs\/(?:nb|pg):[A-Za-z0-9_-]+\.ybin|blobs\/[0-9a-f]{64})$/;

describe('src/features/export — lazy .nen writer & ADR-0003 §10 archive contract', () => {
  it('exports only loadNenWriter at runtime from src/features/export/index.ts', async () => {
    expect(Object.keys(exportEntry)).toEqual(['loadNenWriter']);
    const writeNen = await loadNenWriter();
    expect(typeof writeNen).toBe('function');
  });

  it('round-trips a notebook (including trashed pages and blobs) through fflate unzipSync and Y.applyUpdateV2', async () => {
    const { services, dispose, clock } = await createTestServices({
      appVersion: '0.1.0-test',
    });

    try {
      clock.setWall(Date.UTC(2026, 11, 7, 12, 0, 0));

      const nbEntry = services.library.accessor.notebooks.create(
        { title: 'Linear Algebra Notes', pageCount: 2 },
        'local',
      );
      const nbId = notebookDocId(nbEntry.id);
      const nbDoc = await services.docStore.open(nbId);
      const nbAcc = notebookOf(nbDoc, services.model);
      nbAcc.ensureMeta({ notebookId: nbEntry.id }, 'local');

      const livePage = nbAcc.pages.create(undefined, 'local');
      const trashedPage = nbAcc.pages.create(undefined, 'local');
      nbAcc.pages.trash(trashedPage.id, 'local');

      const livePgId = pageDocId(livePage.id);
      const trashedPgId = pageDocId(trashedPage.id);
      const livePgDoc = await services.docStore.open(livePgId);
      const trashedPgDoc = await services.docStore.open(trashedPgId);

      const livePgAcc = pageOf(livePgDoc, services.model);
      livePgAcc.ensureMeta({ pageId: livePage.id, notebookId: nbEntry.id }, 'local');
      livePgAcc.setStroke('stroke-1', new Uint8Array([10, 20, 30]), 'local');
      livePgAcc.setStroke('stroke-2', new Uint8Array([40, 50, 60]), 'local');

      const trashedPgAcc = pageOf(trashedPgDoc, services.model);
      trashedPgAcc.ensureMeta({ pageId: trashedPage.id, notebookId: nbEntry.id }, 'local');
      trashedPgAcc.setStroke('stroke-trashed', new Uint8Array([99, 88]), 'local');

      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 7, 8, 9]);
      const pngSha = await sha256Hex(pngBytes);
      const textBytes = new TextEncoder().encode('plain attachment payload');
      const textSha = await sha256Hex(textBytes);

      const [nbState, livePgState, trashedPgState] = await Promise.all([
        services.docStore.exportState(nbId),
        services.docStore.exportState(livePgId),
        services.docStore.exportState(trashedPgId),
      ]);

      services.docStore.release(livePgId);
      services.docStore.release(trashedPgId);
      services.docStore.release(nbId);

      const exportedAt = clock.now();
      const writeNen = await loadNenWriter();
      const archiveBlob = await writeNen({
        entry: nbEntry,
        docs: [
          { docId: nbId, state: nbState },
          { docId: livePgId, state: livePgState },
          { docId: trashedPgId, state: trashedPgState },
        ],
        blobs: [
          { sha256: pngSha, mime: 'image/png', data: new Blob([pngBytes], { type: 'image/png' }) },
          { sha256: pngSha, mime: 'image/png', data: pngBytes }, // duplicate hash deduplicated
          { sha256: textSha, mime: 'text/plain', data: textBytes },
        ],
        appVersion: '0.1.0-test',
        exportedAt,
        omitted: [{ kind: 'blob', sha256: 'a'.repeat(64), reason: 'timeout' }],
      });

      expect(archiveBlob.type).toBe('application/zip');
      const rawZip = new Uint8Array(await archiveBlob.arrayBuffer());
      const unzipped = unzipSync(rawZip);
      const entryNames = Object.keys(unzipped).sort();

      // Every entry path matches ONLY the three ADR-0003 §10 forms
      for (const path of entryNames) {
        expect(path).toMatch(VALID_ENTRY_PATH_RE);
      }
      expect(entryNames).toEqual(
        [
          'manifest.json',
          `docs/${nbId}.ybin`,
          `docs/${livePgId}.ybin`,
          `docs/${trashedPgId}.ybin`,
          `blobs/${pngSha}`,
          `blobs/${textSha}`,
        ].sort(),
      );

      const manifestRaw = unzipped['manifest.json'];
      expect(manifestRaw).toBeDefined();
      const manifest = JSON.parse(new TextDecoder().decode(manifestRaw)) as NenManifest;

      expect(manifest.format).toBe('nen');
      expect(manifest.version).toBe(1);
      expect(manifest.appVersion).toBe('0.1.0-test');
      expect(manifest.exportedAt).toBe(exportedAt);
      expect(manifest.entry.id).toBe(nbEntry.id);
      expect(manifest.entry.title).toBe('Linear Algebra Notes');
      expect(manifest.omitted).toEqual([
        { kind: 'blob', sha256: 'a'.repeat(64), reason: 'timeout' },
      ]);

      // Verify manifest.totalBytes equals exact uncompressed sum of all archive entries
      const actualUncompressedTotal = Object.values(unzipped).reduce(
        (sum, bytes) => sum + bytes.byteLength,
        0,
      );
      expect(manifest.totalBytes).toBe(actualUncompressedTotal);

      // Verify doc hashes, sizes, and Y.applyUpdateV2 round-trip
      expect(manifest.docs).toHaveLength(3);
      for (const docMeta of manifest.docs) {
        const ybin = unzipped[`docs/${docMeta.docId}.ybin`];
        expect(ybin).toBeDefined();
        if (!ybin) continue;
        expect(docMeta.bytes).toBe(ybin.byteLength);
        expect(docMeta.sha256).toBe(await sha256Hex(ybin));
      }

      const decodedNb = inspectDecodedNenDoc(
        nbId,
        unzipped[`docs/${nbId}.ybin`] ?? new Uint8Array(),
        services.model,
      );
      expect(decodedNb.pageIds).toEqual([livePage.id, trashedPage.id]);

      const decodedLivePg = inspectDecodedNenDoc(
        livePgId,
        unzipped[`docs/${livePgId}.ybin`] ?? new Uint8Array(),
        services.model,
      );
      expect(decodedLivePg.strokeIds).toEqual(['stroke-1', 'stroke-2']);

      const decodedTrashedPg = inspectDecodedNenDoc(
        trashedPgId,
        unzipped[`docs/${trashedPgId}.ybin`] ?? new Uint8Array(),
        services.model,
      );
      expect(decodedTrashedPg.strokeIds).toEqual(['stroke-trashed']);

      // Verify blob hashes, sizes, and exact bytes
      expect(manifest.blobs).toEqual([
        { sha256: pngSha, mime: 'image/png', bytes: pngBytes.byteLength },
        { sha256: textSha, mime: 'text/plain', bytes: textBytes.byteLength },
      ]);
      expect(unzipped[`blobs/${pngSha}`]).toEqual(pngBytes);
      expect(unzipped[`blobs/${textSha}`]).toEqual(textBytes);
    } finally {
      await dispose();
    }
  });

  it('rejects invalid exportedAt, disallowed or duplicate docIds, and mismatched blob SHA-256 hashes', async () => {
    const { services, dispose } = await createTestServices();
    try {
      const entry = services.library.accessor.notebooks.create({ title: 'Guard Test' }, 'local');
      const writeNen = await loadNenWriter();

      await expect(
        writeNen({
          entry,
          docs: [],
          blobs: [],
          appVersion: '0.1.0',
          exportedAt: Number.NaN,
        }),
      ).rejects.toThrow(/finite exportedAt/);

      await expect(
        writeNen({
          entry,
          docs: [{ docId: 'lib', state: new Uint8Array([0, 0]) }],
          blobs: [],
          appVersion: '0.1.0',
          exportedAt: 1000,
        }),
      ).rejects.toThrow(/Invalid \.nen document id/);

      await expect(
        writeNen({
          entry,
          docs: [{ docId: 'nb:../traversal', state: new Uint8Array([0, 0]) }],
          blobs: [],
          appVersion: '0.1.0',
          exportedAt: 1000,
        }),
      ).rejects.toThrow(/Invalid \.nen document id/);

      const dupId = notebookDocId(entry.id);
      await expect(
        writeNen({
          entry,
          docs: [
            { docId: dupId, state: new Uint8Array([0, 0]) },
            { docId: dupId, state: new Uint8Array([0, 0]) },
          ],
          blobs: [],
          appVersion: '0.1.0',
          exportedAt: 1000,
        }),
      ).rejects.toThrow(/Duplicate \.nen document id/);

      await expect(
        writeNen({
          entry,
          docs: [],
          blobs: [{ sha256: 'NOT_HEX', mime: 'image/png', data: new Uint8Array([1, 2]) }],
          appVersion: '0.1.0',
          exportedAt: 1000,
        }),
      ).rejects.toThrow(/Invalid \.nen blob SHA-256/);

      await expect(
        writeNen({
          entry,
          docs: [],
          blobs: [
            {
              sha256: 'f'.repeat(64),
              mime: 'image/png',
              data: new Uint8Array([1, 2, 3]),
            },
          ],
          appVersion: '0.1.0',
          exportedAt: 1000,
        }),
      ).rejects.toThrow(/Blob SHA-256 mismatch/);
    } finally {
      await dispose();
    }
  });
});
