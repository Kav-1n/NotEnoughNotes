import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { decodeStroke, encodeStroke, INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import { compareHlc, MAX_LIBRARY_ELEMENTS, notebookDocId, notebookOf } from '@/model';
import { createFakeBridge, type FakeBridge } from '@/platform/testing';
import { createFakeClock, createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServices, type TestServicesHandle } from '@/test/services';
import { importNenBackup } from './importer';
import { writeNenBackup } from './writer';

/**
 * B3e (E6) `.nenbackup` Elements round-trip & merge tests:
 * (a) Round-trip of 3 elements (including tied order keys and an unknown-tool stroke) into a fresh profile.
 * (b) Import into a populated library sharing an id: live record wins, no duplicate, new elements appended.
 * (c) Over-cap import (> 200 elements): succeeds cap-free like sync, all notebooks still import, no writeFailed.
 * (d) After import, a local `elements.create` gets a `createdAt` strictly greater than every imported one.
 */

const handles: TestServicesHandle[] = [];

afterEach(async () => {
  while (handles.length > 0) {
    await handles.pop()?.dispose();
  }
});

interface Rig {
  readonly services: TestServices;
  readonly bridge: FakeBridge;
}

async function createRig(initialMs = 1_700_000_000_000): Promise<Rig> {
  const bridge = createFakeBridge();
  const clock = createFakeClock(initialMs, 0);
  const handle = await createTestServices({
    indexedDB: createIsolatedIdb().indexedDB,
    appVersion: '1.4.0-test',
    bridge,
    clock,
  });
  handles.push(handle);
  return { services: handle.services, bridge };
}

function makePenStrokeBytes(seed = 1): Uint8Array {
  const s: StrokeData = {
    tool: TOOL.ballpoint,
    style: {
      color: '#191820ff',
      width: 2,
      stabiliser: 20,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: 1_700_000_000_000 + seed, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([10 + seed, 40 + seed]),
      y: new Float64Array([10, 30]),
      t: new Float64Array([0, 16]),
    },
  };
  return encodeStroke(s);
}

async function seedRealNotebook(rig: Rig, title: string): Promise<string> {
  const nb = rig.services.library.accessor.notebooks.create({ title });
  const nbDoc = await rig.services.docStore.open(notebookDocId(nb.id));
  try {
    const acc = notebookOf(nbDoc, rig.services.model);
    acc.ensureMeta({ notebookId: nb.id });
    acc.pages.create({});
  } finally {
    rig.services.docStore.release(notebookDocId(nb.id));
  }
  return nb.id;
}

async function exportBackupBlob(rig: Rig): Promise<Blob> {
  await writeNenBackup({
    docStore: rig.services.docStore,
    blobStore: rig.services.blobStore,
    model: rig.services.model,
    bridge: rig.bridge,
    appVersion: '1.4.0-test',
  });
  const saved = rig.bridge.savedFiles.at(-1);
  if (saved === undefined) {
    throw new Error('Expected writeNenBackup to save a file.');
  }
  return saved.blob;
}

describe('B3e (E6) — .nenbackup Elements merge', () => {
  it('(a) round-trips 3 elements including tied order keys and an unknown-tool stroke into a fresh profile', async () => {
    const src = await createRig(1_700_000_000_000);
    await seedRealNotebook(src, 'Notes A');

    const validBytes = makePenStrokeBytes(1);
    // Codec v1 header with future/unknown tool byte 99 (D3)
    const unknownToolBytes = new Uint8Array(validBytes);
    unknownToolBytes[1] = 99;

    src.services.library.accessor.elements.create({
      id: 'el-a',
      name: 'Alpha',
      order: 'a1',
      bounds: { w: 50, h: 40 },
      strokes: [validBytes],
    });
    src.services.library.accessor.elements.create({
      id: 'el-b',
      name: 'Beta (tied)',
      order: 'a1',
      bounds: { w: 60, h: 30 },
      strokes: [makePenStrokeBytes(2), unknownToolBytes],
    });
    src.services.library.accessor.elements.create({
      id: 'el-c',
      name: 'Gamma',
      order: 'a2',
      bounds: { w: 80, h: 20 },
      strokes: [makePenStrokeBytes(3)],
    });
    await src.services.docStore.flush();
    const expected = src.services.library.accessor.elements.list();

    const blob = await exportBackupBlob(src);

    const dest = await createRig(1_699_000_000_000);
    const res = await importNenBackup(
      {
        store: dest.services.store,
        docStore: dest.services.docStore,
        blobStore: dest.services.blobStore,
        model: dest.services.model,
      },
      blob,
    );

    expect(res.imported).toBe(1);
    expect(res.elements).toBe(3);
    expect(res.elementsSkipped).toBe(0);

    const actual = dest.services.library.accessor.elements.list();
    expect(actual).toEqual(expected);
    // Verify unknown-tool stroke survived byte-for-byte
    const beta = actual.find((e) => e.id === 'el-b');
    expect(beta?.strokes[1]).toEqual(unknownToolBytes);
  });

  it('(b) preserves live record on id collision, avoids duplicates, and appends new elements after live last order', async () => {
    const src = await createRig(1_700_000_000_000);
    await seedRealNotebook(src, 'Backup NB');
    src.services.library.accessor.elements.create({
      id: 'shared-el',
      name: 'Backup Version',
      order: 'a0',
      bounds: { w: 40, h: 40 },
      strokes: [makePenStrokeBytes(1)],
    });
    src.services.library.accessor.elements.create({
      id: 'new-el-1',
      name: 'New 1',
      order: 'a1',
      bounds: { w: 40, h: 40 },
      strokes: [makePenStrokeBytes(2)],
    });
    await src.services.docStore.flush();
    const blob = await exportBackupBlob(src);

    const dest = await createRig(1_700_000_000_000);
    const liveShared = dest.services.library.accessor.elements.create({
      id: 'shared-el',
      name: 'Live Version',
      order: 'a5',
      bounds: { w: 99, h: 99 },
      strokes: [makePenStrokeBytes(9)],
    });
    await dest.services.docStore.flush();

    const res = await importNenBackup(
      {
        store: dest.services.store,
        docStore: dest.services.docStore,
        blobStore: dest.services.blobStore,
        model: dest.services.model,
      },
      blob,
    );

    expect(res.elements).toBe(1);
    expect(res.elementsSkipped).toBe(1);

    const list = dest.services.library.accessor.elements.list();
    expect(list.map((e) => e.id)).toEqual(['shared-el', 'new-el-1']);
    expect(list[0]).toEqual(liveShared);
    expect((list[1]?.order ?? '') > liveShared.order).toBe(true);
  });

  it('(c) imports over-cap (> 200) elements cap-free like sync without writeFailed, and imports all notebooks', async () => {
    const src = await createRig(1_700_000_000_000);
    await seedRealNotebook(src, 'Over-cap NB');
    const bytes = makePenStrokeBytes(1);
    for (let i = 0; i < 150; i++) {
      src.services.library.accessor.elements.create({
        id: `src-el-${String(i)}`,
        name: `S${String(i)}`,
        bounds: { w: 20, h: 20 },
        strokes: [bytes],
      });
    }
    await src.services.docStore.flush();
    const blob = await exportBackupBlob(src);

    const dest = await createRig(1_700_000_000_000);
    for (let i = 0; i < 60; i++) {
      dest.services.library.accessor.elements.create({
        id: `live-el-${String(i)}`,
        name: `L${String(i)}`,
        bounds: { w: 20, h: 20 },
        strokes: [bytes],
      });
    }
    await dest.services.docStore.flush();

    const res = await importNenBackup(
      {
        store: dest.services.store,
        docStore: dest.services.docStore,
        blobStore: dest.services.blobStore,
        model: dest.services.model,
      },
      blob,
    );

    expect(res.imported).toBe(1);
    expect(res.elements).toBe(150);
    expect(dest.services.library.accessor.elements.list()).toHaveLength(210);
    expect(dest.services.library.accessor.elements.list().length).toBeGreaterThan(
      MAX_LIBRARY_ELEMENTS,
    );
  });

  it('(d) advances local HLC past every imported element createdAt', async () => {
    // Source clock is 10 minutes ahead of destination clock
    const src = await createRig(1_700_000_600_000);
    src.services.library.accessor.notebooks.create({ title: 'Future NB' });
    const importedSource = src.services.library.accessor.elements.create({
      id: 'future-el',
      name: 'Future',
      bounds: { w: 30, h: 30 },
      strokes: [makePenStrokeBytes(1)],
    });
    await src.services.docStore.flush();
    const blob = await exportBackupBlob(src);

    const dest = await createRig(1_700_000_000_000);
    await importNenBackup(
      {
        store: dest.services.store,
        docStore: dest.services.docStore,
        blobStore: dest.services.blobStore,
        model: dest.services.model,
      },
      blob,
    );

    const localCreated = dest.services.library.accessor.elements.create({
      name: 'Local After Import',
      bounds: { w: 30, h: 30 },
      strokes: [makePenStrokeBytes(2)],
    });
    expect(compareHlc(localCreated.createdAt, importedSource.createdAt)).toBeGreaterThan(0);
  });

  it('(e) preserves C6a filled and dotted flag bits (codec v1 bits 7 and 8) through .nenbackup export and import', async () => {
    const src = await createRig(1_700_000_000_000);
    await seedRealNotebook(src, 'C6a NB');

    const c6aStroke: StrokeData = {
      tool: TOOL.ballpoint,
      style: {
        color: '#191820ff',
        width: 2,
        stabiliser: 20,
        dashed: false,
        nibAngle: 'auto',
        filled: true,
        dotted: true,
      },
      algorithmVersion: INK_ALGORITHM_VERSION,
      createdAt: { ms: 1_700_000_000_001, counter: 0 },
      pressureMode: 'none',
      samples: {
        x: new Float64Array([10, 50, 50, 10]),
        y: new Float64Array([10, 10, 50, 50]),
        t: new Float64Array([0, 16, 32, 48]),
      },
    };
    const encoded = encodeStroke(c6aStroke);
    src.services.library.accessor.elements.create({
      id: 'el-c6a',
      name: 'Filled Dotted',
      order: 'a0',
      bounds: { w: 40, h: 40 },
      strokes: [encoded],
    });
    await src.services.docStore.flush();

    const blob = await exportBackupBlob(src);
    const dest = await createRig(1_700_000_000_000);
    const res = await importNenBackup(
      {
        store: dest.services.store,
        docStore: dest.services.docStore,
        blobStore: dest.services.blobStore,
        model: dest.services.model,
      },
      blob,
    );
    expect(res.elements).toBe(1);

    const restored = dest.services.library.accessor.elements.get('el-c6a');
    const restoredBytes = restored?.strokes[0];
    expect(restoredBytes).toEqual(encoded);
    if (!restoredBytes) return;
    const flags = (restoredBytes[2] ?? 0) | ((restoredBytes[3] ?? 0) << 8);
    expect(flags & (1 << 7)).not.toBe(0);
    expect(flags & (1 << 8)).not.toBe(0);
    const decoded = decodeStroke(restoredBytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.stroke.style.filled).toBe(true);
      expect(decoded.stroke.style.dotted).toBe(true);
    }
  });
});
