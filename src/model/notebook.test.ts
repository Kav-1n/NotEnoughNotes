import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock } from '@/test/data';
import {
  AUDIO_ORIGIN,
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  type DocProvider,
  type ModelContext,
  notebookOf,
  pageOf,
} from './index';

function makeRig(readOnly = false) {
  const clock = createFakeClock(1_700_000_000_000);
  const ids = createIdFactory();
  const hlc = createHlc({ clock });
  const origins = createOriginRegistry();
  const ctx: ModelContext = {
    origins,
    hlc,
    clock,
    ids,
    deviceId: 'dev-b8',
    isReadOnly: () => readOnly,
  };
  return { clock, ids, hlc, origins, ctx };
}

// region B8
describe('NotebookRecordingsApi.rename (B8 A10, D6)', () => {
  it('renames a live or trashed recording, trims whitespace, falls back to "Recording", and skips no-op writes', () => {
    const { ctx } = makeRig();
    const doc = new Y.Doc({ guid: 'nb:nb00000000000001', gc: true });
    const nb = notebookOf(doc, ctx);
    nb.ensureMeta({ notebookId: 'nb00000000000001' });

    const rec = nb.recordings.create({ id: 'rec_000000000001', title: 'Lecture 1' }, AUDIO_ORIGIN);
    expect(rec.title).toBe('Lecture 1');

    let txCount = 0;
    const originsSeen: string[] = [];
    const unsub = nb.observe((change) => {
      txCount += 1;
      originsSeen.push(change.origin);
    });

    const updated = nb.recordings.rename(rec.id, '  Thermodynamics Week 3  ');
    expect(updated?.title).toBe('Thermodynamics Week 3');
    expect(nb.recordings.get(rec.id)?.title).toBe('Thermodynamics Week 3');
    expect(txCount).toBe(1);
    expect(originsSeen).toEqual(['audio']);

    // Identical title after trim produces zero Yjs updates
    const same = nb.recordings.rename(rec.id, 'Thermodynamics Week 3');
    expect(same?.title).toBe('Thermodynamics Week 3');
    expect(txCount).toBe(1);

    // Blank / whitespace-only title uses caller-provided fallback (or retains existing title when omitted, n1)
    const keptExisting = nb.recordings.rename(rec.id, '   ');
    expect(keptExisting?.title).toBe('Thermodynamics Week 3');
    const fallback = nb.recordings.rename(rec.id, '   ', AUDIO_ORIGIN, 'Recording 1');
    expect(fallback?.title).toBe('Recording 1');
    expect(nb.recordings.get(rec.id)?.title).toBe('Recording 1');

    // Missing recording returns null without throwing
    expect(nb.recordings.rename('missing_id_00001', 'Nope')).toBeNull();

    // Purged recording returns null and is not mutated
    nb.recordings.trash(rec.id, AUDIO_ORIGIN);
    nb.recordings.markPurged(rec.id, AUDIO_ORIGIN);
    expect(nb.recordings.rename(rec.id, 'After Purge')).toBeNull();

    unsub();
    doc.destroy();
  });

  it('uses AUDIO_ORIGIN by default so canvas NotebookHistory undo/redo never reverts recording mutations (D6)', () => {
    const { ctx, origins } = makeRig();
    const nbDoc = new Y.Doc({ guid: 'nb:nb00000000000002', gc: true });
    const pgDoc = new Y.Doc({ guid: 'pg:pg00000000000001', gc: true });

    const docsMap = new Map<string, Y.Doc>([
      ['nb:nb00000000000002', nbDoc],
      ['pg:pg00000000000001', pgDoc],
    ]);
    const provider: DocProvider = {
      open: (id) => Promise.resolve(docsMap.get(id) ?? new Y.Doc({ guid: id })),
      retain: () => undefined,
      release: () => undefined,
      isReadOnly: () => false,
    };

    const history = createNotebookHistory({ docs: provider, origins });
    history.attach('nb:nb00000000000002', nbDoc);
    history.attach('pg:pg00000000000001', pgDoc);

    const nb = notebookOf(nbDoc, ctx);
    nb.ensureMeta({ notebookId: 'nb00000000000002' }, 'system');
    const page = pageOf(pgDoc, ctx);
    page.ensureMeta({ pageId: 'pg00000000000001', notebookId: 'nb00000000000002' }, 'system');

    // User draws stroke 1 (local, undoable)
    history.run('stroke', { pageId: 'pg00000000000001' }, () => {
      page.setStroke('s1', new Uint8Array([1, 2, 3]), 'local');
    });

    // Audio mutations occur with AUDIO_ORIGIN
    const rec = nb.recordings.create({ id: 'rec_000000000002', title: 'Initial' }, AUDIO_ORIGIN);
    nb.registerAsset(
      { sha256: 'a'.repeat(64), kind: 'audio', mime: 'audio/webm', bytes: 1024 },
      AUDIO_ORIGIN,
    );
    nb.recordings.appendSegment(
      rec.id,
      { blob: 'a'.repeat(64), startMs: 0, durationMs: 2_000, mime: 'audio/webm' },
      AUDIO_ORIGIN,
    );
    nb.recordings.rename(rec.id, 'Renamed Lecture');

    // Undo reverts stroke s1 ONLY; recording, segment, asset, and renamed title remain intact!
    expect(history.canUndo).toBe(true);
    history.undo();
    expect(page.strokeIds()).toEqual([]);
    expect(history.canUndo).toBe(false);

    const afterUndo = nb.recordings.get(rec.id);
    expect(afterUndo?.title).toBe('Renamed Lecture');
    expect(afterUndo?.segments).toHaveLength(1);
    expect(nb.asset('a'.repeat(64))).not.toBeNull();

    // Trash with AUDIO_ORIGIN is also excluded from canvas undo
    nb.recordings.trash(rec.id, AUDIO_ORIGIN);
    expect(history.canUndo).toBe(false);

    history.destroy();
    pgDoc.destroy();
    nbDoc.destroy();
  });

  it('rejects rename on read-only newer-schema notebook docs (D4)', () => {
    const { ctx: rwCtx } = makeRig(false);
    const doc = new Y.Doc({ guid: 'nb:nb00000000000003', gc: true });
    const rwNb = notebookOf(doc, rwCtx);
    const rec = rwNb.recordings.create({ id: 'rec_000000000003', title: 'Readonly' }, AUDIO_ORIGIN);

    const { ctx: roCtx } = makeRig(true);
    const roNb = notebookOf(doc, roCtx);
    expect(() => roNb.recordings.rename(rec.id, 'Blocked')).toThrow();
    expect(rwNb.recordings.get(rec.id)?.title).toBe('Readonly');

    doc.destroy();
  });
});
// endregion B8
