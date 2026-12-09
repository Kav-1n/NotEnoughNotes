import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
// region B3e
import { fcRuns } from '@/test/sync/arbitraries';
// endregion B3e
import {
  createHlc,
  createNotebookHistory,
  createOriginRegistry,
  DEFAULT_GESTURES,
  DEFAULT_PAGE_SIZE,
  FolderCycleError,
  GESTURE_ACTION_KEYS,
  GESTURE_RANGES,
  type GestureActionKey,
  IntegratedFragmentError,
  isItemCausallyDeleted,
  isPurgeValid,
  isTrashed,
  isVoidMarker,
  type LibraryChange,
  libraryOf,
  LOAD_ORIGIN,
  LOCAL_ORIGIN,
  MAX_BOOKMARK_LABEL_LENGTH,
  type ModelContext,
  type NotebookChange,
  notebookDocId,
  notebookOf,
  // region B9b
  orderBetween,
  // endregion B9b
  // region B3e
  compareHlc,
  CURRENT_SCHEMA,
  ElementLimitError,
  MAX_ELEMENT_BYTES,
  MAX_ELEMENT_NAME_LENGTH,
  MAX_ELEMENT_STROKES,
  MAX_LIBRARY_ELEMENT_BYTES,
  MAX_LIBRARY_ELEMENTS,
  observeDocHlcFields,
  ReadOnlyDocError,
  // endregion B3e
  type PageChange,
  pageDocId,
  pageOf,
  PREFS_KEYS,
  type PrefsChange,
  prefsOf,
  REMOTE_ORIGIN,
  resolveFolderCycles,
  sweepDeletedItems,
  SYSTEM_ORIGIN,
  TRASH_RETENTION_MS,
} from './index';

installUnhandledRejectionGuard();

function makeContext(opts?: {
  deviceId?: string;
  initialMs?: number;
  readOnlyIds?: ReadonlySet<string>;
}): { ctx: ModelContext; clock: ReturnType<typeof createFakeClock> } {
  const clock = createFakeClock(opts?.initialMs ?? 1_700_000_000_000, 0);
  const hlc = createHlc({ clock });
  const ctx: ModelContext = {
    origins: createOriginRegistry(),
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: opts?.deviceId ?? 'dev-1',
    isReadOnly: (id) => opts?.readOnlyIds?.has(id) ?? false,
  };
  return { ctx, clock };
}

describe('model/library (libraryOf)', () => {
  it('performs CRUD on folders, notebooks, tags, touchModified, trash/restore/purge, and emits diffs', () => {
    const doc = new Y.Doc({ guid: 'lib' });
    const { ctx, clock } = makeContext({ deviceId: 'ipad-1', initialMs: 10_000 });
    const lib = libraryOf(doc, ctx);

    const changes: LibraryChange[] = [];
    const unsub = lib.observe((c) => changes.push(c));

    expect(lib.meta()).toBeNull();
    const meta = lib.ensureMeta();
    expect(meta.schema).toBe(1);

    lib.folders.create({ id: 'f1', name: 'Semester 1', color: '#9373D1' });
    lib.folders.create({ id: 'f2', name: 'Physics', parent: 'f1' });
    expect(lib.folders.list().map((f) => f.id)).toEqual(['f1', 'f2']);

    // Preventing cycles on local move/update
    expect(lib.folders.canMove('f1', 'f1')).toBe(false);
    expect(lib.folders.canMove('f1', 'f2')).toBe(false);
    expect(() => lib.folders.move('f1', 'f2')).toThrow(FolderCycleError);
    expect(() => lib.folders.update('f1', { parent: 'f2' })).toThrow(FolderCycleError);

    // Tags CRUD + cascade cleanup from notebooks on tag delete
    const t1 = lib.tags.create({ id: 'tag-exam', name: 'Exam', color: '#BCA5F2' });
    expect(lib.tags.get(t1.id)?.name).toBe('Exam');
    lib.tags.update(t1.id, { name: 'Midterm' });
    expect(lib.tags.list()[0]?.name).toBe('Midterm');

    // Notebook creation (including bare string existingId overload for B11 orphan re-link)
    const nb1 = lib.notebooks.create({
      id: 'nb-1',
      title: 'Electrostatics',
      folder: 'f2',
      tags: [t1.id],
      starred: true,
      pageCount: 3,
    });
    expect(nb1.tags).toEqual(['tag-exam']);
    expect(nb1.starred).toBe(true);

    const relinked = lib.create('nb-orphan');
    expect(relinked.id).toBe('nb-orphan');
    expect(relinked.title).toBe('Untitled');

    // Monotonic touchModified per deviceId without no-op Yjs transactions
    let txCount = 0;
    doc.on('updateV2', () => {
      txCount += 1;
    });
    lib.touchModified('nb-1', 20_000);
    expect(lib.notebooks.get('nb-1')?.lastModifiedMs).toBe(20_000);
    const afterFirstTouch = txCount;
    lib.touchModified('nb-1', 19_000); // older timestamp -> ignored, 0 transactions!
    lib.touchModified('nb-1', 20_000); // equal timestamp -> ignored, 0 transactions!
    expect(txCount).toBe(afterFirstTouch);

    // Touch-only-changed-fields on update
    lib.notebooks.update('nb-1', { title: 'Electrostatics' });
    expect(txCount).toBe(afterFirstTouch);

    // Tag delete strips tag from notebook
    lib.tags.delete(t1.id);
    expect(lib.notebooks.get('nb-1')?.tags).toEqual([]);

    // Trash / restore / markPurged / clearVoidMarker
    clock.advance(100);
    lib.trash('nb-1');
    expect(lib.notebooks.list().map((n) => n.id)).toEqual(['nb-orphan']);
    expect(lib.listTrash().map((x) => x.id)).toEqual(['nb-1']);

    lib.markPurged('nb-1');
    const purgedNb = lib.notebooks.get('nb-1');
    expect(isPurgeValid(purgedNb)).toBe(true);
    expect(lib.listTrash()).toEqual([]);

    // Concurrent restore turns purge marker into void marker
    lib.restore('nb-1');
    const restoredNb = lib.notebooks.get('nb-1');
    expect(isVoidMarker(restoredNb)).toBe(true);
    expect(isTrashed(restoredNb)).toBe(false);

    lib.clearVoidMarker('nb-1');
    expect(isVoidMarker(lib.notebooks.get('nb-1'))).toBe(false);

    // Folder cascade trash & restore
    lib.folders.trash('f1', { cascade: true });
    expect(isTrashed(lib.folders.get('f1'))).toBe(true);
    expect(isTrashed(lib.folders.get('f2'))).toBe(true);
    lib.folders.restore('f1', { cascade: true });
    expect(isTrashed(lib.folders.get('f1'))).toBe(false);
    expect(isTrashed(lib.folders.get('f2'))).toBe(false);

    // findRecoveredFrom skips trashed/purged copies and returns live recovery copy
    const recCopy = lib.notebooks.create({
      id: 'nb-rec',
      title: 'Electrostatics (Recovered)',
      recoveredFrom: 'old-nb-99',
    });
    expect(lib.findRecoveredFrom('old-nb-99')?.id).toBe(recCopy.id);

    expect(changes.length).toBeGreaterThan(0);
    unsub();
    doc.destroy();
  });

  it('deterministically breaks concurrent folder cycles on read and repairs them on next local write', () => {
    // Replica A moves fA under fB while Replica B concurrently moves fB under fA!
    const base = new Y.Doc({ guid: 'lib' });
    base.clientID = 1;
    const { ctx: baseCtx } = makeContext({ deviceId: 'dev-0' });
    const baseLib = libraryOf(base, baseCtx);
    baseLib.folders.create({ id: 'fA', name: 'Folder A' });
    baseLib.folders.create({ id: 'fB', name: 'Folder B' });
    const snap = Y.encodeStateAsUpdateV2(base);
    base.destroy();

    const doc1 = new Y.Doc({ guid: 'lib' });
    doc1.clientID = 10;
    Y.applyUpdateV2(doc1, snap, LOAD_ORIGIN);
    const { ctx: ctx1 } = makeContext({ deviceId: 'dev-1' });
    libraryOf(doc1, ctx1).folders.move('fA', 'fB');

    const doc2 = new Y.Doc({ guid: 'lib' });
    doc2.clientID = 20;
    Y.applyUpdateV2(doc2, snap, LOAD_ORIGIN);
    const { ctx: ctx2 } = makeContext({ deviceId: 'dev-2' });
    libraryOf(doc2, ctx2).folders.move('fB', 'fA');

    // Exchange updates -> raw cycle fA <-> fB!
    const u1 = Y.encodeStateAsUpdateV2(doc1);
    const u2 = Y.encodeStateAsUpdateV2(doc2);
    Y.applyUpdateV2(doc1, u2, REMOTE_ORIGIN);
    Y.applyUpdateV2(doc2, u1, REMOTE_ORIGIN);

    const lib1 = libraryOf(doc1, ctx1);
    const lib2 = libraryOf(doc2, ctx2);

    // Lexicographically greatest ID in cycle ('fB' > 'fA') has effective parent broken to null on both replicas!
    expect(lib1.folders.get('fA')?.parent).toBe('fB');
    expect(lib1.folders.get('fB')?.parent).toBeNull();
    expect(lib2.folders.get('fA')?.parent).toBe('fB');
    expect(lib2.folders.get('fB')?.parent).toBeNull();

    // Next local folder write repairs the underlying Y.Map parent of 'fB' to null
    lib1.folders.update('fA', { name: 'Folder A Renamed' });
    const rawFb = doc1.getMap<unknown>('folders').get('fB') as Y.Map<unknown>;
    expect(rawFb.get('parent')).toBeNull();

    doc1.destroy();
    doc2.destroy();
  });
});

describe('D3: unknown item kinds and unknown fields survive reads, updates, and re-saves', () => {
  it('preserves unknown fields on notebooks and unknown item kinds + fields on pages', () => {
    const pageDoc = new Y.Doc({ guid: 'pg:p1' });
    const { ctx } = makeContext({ deviceId: 'dev-1' });
    const page = pageOf(pageDoc, ctx);
    page.ensureMeta({ notebookId: 'nb-1' });

    const created = page.createItem({
      id: 'item-equation',
      kind: 'future-latex-widget',
      frame: { x: 10, y: 20, w: 200, h: 80, rot: 0 },
      extra: {
        latexSource: '\\int_0^\\infty e^{-x^2} dx',
        futureNested: { version: 3, flags: ['inline'] },
      },
    });

    expect(created.kind).toBe('future-latex-widget');
    expect(created.unknownFields).toEqual({
      latexSource: '\\int_0^\\infty e^{-x^2} dx',
      futureNested: { version: 3, flags: ['inline'] },
    });

    // Updating known fields (`frame`) leaves unknown fields and `kind` completely intact!
    const updated = page.updateItem('item-equation', {
      frame: { x: 30, y: 40, w: 200, h: 80, rot: 0 },
    });
    expect(updated?.frame.x).toBe(30);
    expect(updated?.unknownFields).toEqual({
      latexSource: '\\int_0^\\infty e^{-x^2} dx',
      futureNested: { version: 3, flags: ['inline'] },
    });

    // Round-trip through Yjs binary V2 state into a fresh Y.Doc
    const encoded = Y.encodeStateAsUpdateV2(pageDoc);
    const reloadedDoc = new Y.Doc({ guid: 'pg:p1' });
    Y.applyUpdateV2(reloadedDoc, encoded, LOAD_ORIGIN);
    const reloadedPage = pageOf(reloadedDoc, ctx);
    expect(reloadedPage.item('item-equation')?.unknownFields).toEqual({
      latexSource: '\\int_0^\\infty e^{-x^2} dx',
      futureNested: { version: 3, flags: ['inline'] },
    });

    pageDoc.destroy();
    reloadedDoc.destroy();
  });
});

describe('model/notebook & model/page (causal item tombstones, UndoManager stamp, sweep)', () => {
  it('manages notebook pages, assets (unrefAt lifecycle), and recordings', () => {
    const nbDoc = new Y.Doc({ guid: 'nb:n1' });
    const { ctx, clock } = makeContext({ deviceId: 'dev-1', initialMs: 50_000 });
    const nb = notebookOf(nbDoc, ctx);

    const events: NotebookChange[] = [];
    const unsub = nb.observe((e) => events.push(e));

    const meta = nb.ensureMeta({ notebookId: 'n1' });
    expect(meta.defaults.size).toEqual(DEFAULT_PAGE_SIZE);

    const p1 = nb.pages.create({ id: 'p1', paper: 'cream' });
    const p2 = nb.pages.create({
      id: 'p2',
      pdf: { blob: 'a'.repeat(64), pageIndex: 0, rotation: 90 },
      bookmarked: true,
    });
    expect(nb.pages.list().map((p) => p.id)).toEqual([p1.id, p2.id]);
    expect(nb.pages.get('p2')?.pdf).toEqual({
      blob: 'a'.repeat(64),
      pageIndex: 0,
      rotation: 90,
    });

    nb.pages.trash('p1');
    expect(nb.pages.list().map((p) => p.id)).toEqual(['p2']);
    expect(nb.pages.listTrash().map((p) => p.id)).toEqual(['p1']);
    nb.pages.restore('p1');
    expect(nb.pages.list().map((p) => p.id)).toEqual(['p1', 'p2']);

    // Assets & unrefAt
    const sha = 'b'.repeat(64);
    nb.registerAsset({ sha256: sha, kind: 'image', mime: 'image/png', bytes: 1024 });
    expect(nb.asset(sha)?.unrefAt).toBeUndefined();

    nb.markUnref(sha, 60_000);
    expect(nb.asset(sha)?.unrefAt).toBe(60_000);
    // Re-marking does not overwrite original unrefAt!
    nb.markUnref(sha, 99_000);
    expect(nb.asset(sha)?.unrefAt).toBe(60_000);

    // Re-registering clears unrefAt
    nb.registerAsset({ sha256: sha, kind: 'image', mime: 'image/png', bytes: 1024 });
    expect(nb.asset(sha)?.unrefAt).toBeUndefined();

    // Recordings
    const rec = nb.createRecording({ id: 'rec-1', title: 'Lecture 1' });
    nb.appendSegment(rec.id, {
      blob: 'c'.repeat(64),
      startMs: 0,
      durationMs: 5_000,
      mime: 'audio/mp4',
      peaks: new Uint8Array([10, 20, 30]),
    });
    expect(nb.recordings.get(rec.id)?.segments).toHaveLength(1);
    expect(nb.recordings.get(rec.id)?.segments[0]?.peaks).toEqual(new Uint8Array([10, 20, 30]));

    clock.advance(10);
    nb.recordings.trash(rec.id);
    expect(nb.recordings.listTrash().map((r) => r.id)).toEqual([rec.id]);
    nb.recordings.markPurged(rec.id);
    expect(isPurgeValid(nb.recordings.get(rec.id))).toBe(true);

    expect(events.length).toBeGreaterThan(0);
    unsub();
    nbDoc.destroy();
  });

  it('resolves concurrent item edit vs delete causally (edit wins, XmlFragment survives, observe emits added/removed)', () => {
    const base = new Y.Doc({ guid: 'pg:p1' });
    base.clientID = 1;
    const { ctx: ctxBase } = makeContext({ deviceId: 'dev-0', initialMs: 1_000 });
    const pBase = pageOf(base, ctxBase);
    pBase.ensureMeta({ notebookId: 'nb-1' });
    pBase.createItem({
      id: 'txt-1',
      kind: 'text',
      frame: { x: 0, y: 0, w: 200, h: 100, rot: 0 },
    });
    const baseFrag = pBase.textFragment('txt-1');
    const xmlText = new Y.XmlText('Hello lecture');
    base.transact(() => {
      baseFrag?.insert(0, [xmlText]);
    }, LOCAL_ORIGIN);
    const snap = Y.encodeStateAsUpdateV2(base);
    base.destroy();

    // Replica A deletes `txt-1` having only seen `dev-0`'s creation HLC
    const repA = new Y.Doc({ guid: 'pg:p1' });
    repA.clientID = 11;
    Y.applyUpdateV2(repA, snap, LOAD_ORIGIN);
    const { ctx: ctxA, clock: clockA } = makeContext({ deviceId: 'dev-A', initialMs: 2_000 });
    const pageA = pageOf(repA, ctxA);

    const changesA: PageChange[] = [];
    pageA.observe((ch) => changesA.push(ch));

    pageA.deleteItem('txt-1');
    expect(pageA.item('txt-1')).toBeNull();
    expect(pageA.isDeleted('txt-1')).toBe(true);
    expect(changesA.some((c) => c.items.removed.includes('txt-1'))).toBe(true);

    // Replica B concurrently moves `txt-1` (stamping `edits['dev-B']` in a separate `'system'` tx!)
    const repB = new Y.Doc({ guid: 'pg:p1' });
    repB.clientID = 22;
    Y.applyUpdateV2(repB, snap, LOAD_ORIGIN);
    const { ctx: ctxB } = makeContext({ deviceId: 'dev-B', initialMs: 1_500 });
    const pageB = pageOf(repB, ctxB);

    const originsOnB: unknown[] = [];
    repB.on('afterTransaction', (tr: Y.Transaction) => {
      originsOnB.push(tr.origin);
    });
    pageB.updateItem('txt-1', { frame: { x: 50, y: 60, w: 200, h: 100, rot: 0 } });
    // Verify separate `'system'` stamp transaction ran!
    expect(originsOnB).toContain(LOCAL_ORIGIN);
    expect(originsOnB).toContain(SYSTEM_ORIGIN);

    // Sync B -> A and A -> B: concurrent edit wins over delete on BOTH replicas, and XmlFragment text is intact!
    const uA = Y.encodeStateAsUpdateV2(repA);
    const uB = Y.encodeStateAsUpdateV2(repB);
    Y.applyUpdateV2(repA, uB, REMOTE_ORIGIN);
    Y.applyUpdateV2(repB, uA, REMOTE_ORIGIN);

    expect(pageA.isDeleted('txt-1')).toBe(false);
    expect(pageB.isDeleted('txt-1')).toBe(false);
    expect(pageA.item('txt-1')?.frame.x).toBe(50);
    expect(pageB.item('txt-1')?.frame.x).toBe(50);
    const restoredTextNode = pageA.textFragment('txt-1')?.get(0);
    expect(restoredTextNode instanceof Y.XmlText ? restoredTextNode.toDelta() : []).toEqual([
      { insert: 'Hello lecture' },
    ]);
    // Replica A's observer saw `txt-1` resurrected as `added`!
    expect(changesA.some((c) => c.items.added.includes('txt-1'))).toBe(true);

    // Now delete again on A AFTER observing B's edit -> `seen['dev-B'] >= edits['dev-B']` -> causally deleted!
    clockA.advance(500);
    pageA.deleteItem('txt-1');
    expect(pageA.isDeleted('txt-1')).toBe(true);

    // `sweepDeletedItems` keeps tombstones <= 30 days old, and removes > 30 days old
    expect(sweepDeletedItems(repA, clockA.now() + TRASH_RETENTION_MS)).toEqual([]);
    expect(sweepDeletedItems(repA, clockA.now() + TRASH_RETENTION_MS + 1)).toEqual(['txt-1']);
    expect(repA.getMap('items').has('txt-1')).toBe(false);

    repA.destroy();
    repB.destroy();
  });

  it('stamps edits[deviceId] on undo and redo of frame/style/crop so undone geometry beats concurrent delete', () => {
    const doc = new Y.Doc({ guid: 'pg:p1' });
    const { ctx, clock } = makeContext({ deviceId: 'dev-undo', initialMs: 5_000 });
    const page = pageOf(doc, ctx);
    const um = new Y.UndoManager([doc.getMap('strokes'), doc.getMap('items')], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });

    page.createItem({
      id: 'img-1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 100, h: 100, rot: 0 },
      blob: 'd'.repeat(64),
      px: { w: 400, h: 400 },
      mime: 'image/png',
    });
    um.stopCapturing();

    clock.advance(100);
    page.updateItem('img-1', { crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } });
    um.stopCapturing();
    const editAfterUpdate = page.item('img-1')?.edits['dev-undo'];
    expect(editAfterUpdate).toBeDefined();

    // Undo crop change -> stamps a newer HLC in `'system'` tx without clearing redoStack!
    clock.advance(100);
    um.undo();
    expect(um.redoStack.length).toBe(1);
    const editAfterUndo = page.item('img-1')?.edits['dev-undo'];
    expect(
      editAfterUndo !== undefined &&
        editAfterUpdate !== undefined &&
        editAfterUndo.ms > editAfterUpdate.ms,
    ).toBe(true);

    // Redo crop change -> stamps an even newer HLC!
    clock.advance(100);
    um.redo();
    const editAfterRedo = page.item('img-1')?.edits['dev-undo'];
    expect(
      editAfterRedo !== undefined &&
        editAfterUndo !== undefined &&
        editAfterRedo.ms > editAfterUndo.ms,
    ).toBe(true);

    // Verify helper `isItemCausallyDeleted` directly on edge cases
    expect(isItemCausallyDeleted(undefined, {})).toBe(false);

    um.destroy();
    doc.destroy();
  });
});

describe('model/prefs (prefsOf)', () => {
  it('enforces exact GESTURE_RANGES boundaries and exports GESTURE_ACTION_KEYS', () => {
    const doc = new Y.Doc({ guid: 'prefs' });
    const { ctx } = makeContext({ deviceId: 'dev-bounds' });
    const prefs = prefsOf(doc, ctx);

    const expectedActionKeys: readonly GestureActionKey[] = [
      'touch.tap2',
      'touch.tap3',
      'touch.doubleTap2',
      'touch.doubleTap3',
      'touch.hold2',
      'touch.hold3',
      'touch.longPress1',
      'touch.tap4',
    ];
    expect(GESTURE_ACTION_KEYS).toEqual(expectedActionKeys);
    expect(GESTURE_RANGES).toEqual({
      'hold.delayMs': { min: 400, max: 1200 },
      'snap.delayMs': { min: 300, max: 1000 },
    });

    const holdRange = GESTURE_RANGES['hold.delayMs'];
    prefs.setGesture('hold.delayMs', holdRange.min - 1); // 399 -> rejected, falls back to default
    expect(prefs.get('gestures')['hold.delayMs']).toBe(DEFAULT_GESTURES['hold.delayMs']);
    prefs.setGesture('hold.delayMs', holdRange.min); // 400 -> accepted
    expect(prefs.get('gestures')['hold.delayMs']).toBe(400);
    prefs.setGesture('hold.delayMs', holdRange.max); // 1200 -> accepted
    expect(prefs.get('gestures')['hold.delayMs']).toBe(1200);
    prefs.setGesture('hold.delayMs', holdRange.max + 1); // 1201 -> rejected, falls back to default
    expect(prefs.get('gestures')['hold.delayMs']).toBe(DEFAULT_GESTURES['hold.delayMs']);

    const snapRange = GESTURE_RANGES['snap.delayMs'];
    prefs.setGesture('snap.delayMs', snapRange.min - 1); // 299 -> rejected, falls back to default
    expect(prefs.get('gestures')['snap.delayMs']).toBe(DEFAULT_GESTURES['snap.delayMs']);
    prefs.setGesture('snap.delayMs', snapRange.min); // 300 -> accepted
    expect(prefs.get('gestures')['snap.delayMs']).toBe(300);
    prefs.setGesture('snap.delayMs', snapRange.max); // 1000 -> accepted
    expect(prefs.get('gestures')['snap.delayMs']).toBe(1000);
    prefs.setGesture('snap.delayMs', snapRange.max + 1); // 1001 -> rejected, falls back to default
    expect(prefs.get('gestures')['snap.delayMs']).toBe(DEFAULT_GESTURES['snap.delayMs']);

    doc.destroy();
  });

  it('returns validated defaults without writing, merges concurrent map edits, and deletes keys on reset', () => {
    const doc = new Y.Doc({ guid: 'prefs' });
    const { ctx } = makeContext({ deviceId: 'dev-1' });
    const prefs = prefsOf(doc, ctx);

    const events: PrefsChange[] = [];
    const unsub = prefs.observe((e) => events.push(e));

    // Reading defaults writes 0 transactions!
    let writes = 0;
    doc.on('updateV2', () => {
      writes += 1;
    });
    expect(prefs.get('gestures')).toEqual(DEFAULT_GESTURES);
    expect(prefs.get('palette')).toEqual([]);
    expect(prefs.get('presets')).toEqual([]);
    expect(prefs.get('toolbar')).toBeNull();
    expect(writes).toBe(0);

    // Per-entry setters validate and store cleanly
    prefs.setGesture('touch.tap2', 'tool.eraser');
    prefs.setGesture('hold.delayMs', 750);
    expect(prefs.get('gestures')['touch.tap2']).toBe('tool.eraser');
    expect(prefs.get('gestures')['hold.delayMs']).toBe(750);

    // Invalid hex color rejected cleanly without throwing
    prefs.setPaletteColor('sw-bad', { hex: 'not-a-color' });
    expect(prefs.get('palette')).toEqual([]);
    prefs.setPaletteColor('sw-1', { hex: '#9373D1' });
    expect(prefs.get('palette')).toEqual([{ id: 'sw-1', hex: '#9373D1', order: 'a0' }]);

    prefs.setPreset('pen-1', { tool: 'pen', size: 2.5 });
    expect(prefs.get('presets')).toHaveLength(1);
    prefs.deletePreset('pen-1');
    expect(prefs.get('presets')).toEqual([]);

    prefs.set('toolbar', { dock: 'top' });
    expect(prefs.get('toolbar')).toEqual({ dock: 'top' });

    // `reset` deletes stored keys rather than writing default literals
    prefs.reset('gestures');
    expect(doc.getMap('gestures').size).toBe(0);
    expect(prefs.get('gestures')).toEqual(DEFAULT_GESTURES);

    prefs.reset('palette');
    expect(doc.getMap('palette').size).toBe(0);
    prefs.reset('toolbar');
    expect(doc.getMap('prefs').has('toolbar')).toBe(false);

    expect(events.length).toBeGreaterThan(0);
    unsub();
    doc.destroy();
  });

  it('supports textDefaults round-trip, reset, missing null read, and 2-doc concurrent convergence', () => {
    expect(PREFS_KEYS).toContain('textDefaults');

    const docA = new Y.Doc({ guid: 'prefs' });
    docA.clientID = 101;
    const docB = new Y.Doc({ guid: 'prefs' });
    docB.clientID = 202;

    const prefsA = prefsOf(docA, makeContext({ deviceId: 'dev-a' }).ctx);
    const prefsB = prefsOf(docB, makeContext({ deviceId: 'dev-b' }).ctx);

    // Missing value reads as null without mutating doc
    expect(prefsA.get('textDefaults')).toBeNull();
    expect(docA.getMap('prefs').has('textDefaults')).toBe(false);

    const observedKeys: string[][] = [];
    const unsub = prefsA.observe((ch) => observedKeys.push([...ch.keys]));

    // Round-trip + reset
    const sampleDefaults = { fontFamily: 'Inter', fontSize: 16, color: '#222129', align: 'left' };
    prefsA.set('textDefaults', sampleDefaults);
    expect(prefsA.get('textDefaults')).toEqual(sampleDefaults);
    expect(observedKeys).toContainEqual(['textDefaults']);

    prefsA.reset('textDefaults');
    expect(docA.getMap('prefs').has('textDefaults')).toBe(false);
    expect(prefsA.get('textDefaults')).toBeNull();

    // Concurrent writes on 2 docs converge to one deterministic LWW JSON value
    prefsA.set('textDefaults', { fontFamily: 'Serif', fontSize: 18 });
    prefsB.set('textDefaults', { fontFamily: 'Mono', fontSize: 14 });

    const upA = Y.encodeStateAsUpdateV2(docA);
    const upB = Y.encodeStateAsUpdateV2(docB);
    Y.applyUpdateV2(docA, upB, REMOTE_ORIGIN);
    Y.applyUpdateV2(docB, upA, REMOTE_ORIGIN);

    expect(prefsA.get('textDefaults')).toEqual(prefsB.get('textDefaults'));
    expect(prefsA.get('textDefaults')).not.toBeNull();

    unsub();
    docA.destroy();
    docB.destroy();
  });

  it('integrates preliminary CreateTextItemInput.content, supports clone(), rejects integrated fragments with IntegratedFragmentError, and undoes cleanly', () => {
    const docId = pageDocId('p-content');
    const doc = new Y.Doc({ guid: docId });
    const { ctx } = makeContext({ deviceId: 'dev-text' });
    const page = pageOf(doc, ctx);

    const readParagraphText = (frag: Y.XmlFragment | null): string => {
      if (frag === null || frag.length === 0) return '';
      const first = frag.get(0);
      if (first instanceof Y.XmlElement) {
        return first
          .toArray()
          .map((n) => {
            if (!(n instanceof Y.XmlText)) return '';
            const deltas = n.toDelta() as { insert?: unknown }[];
            return deltas.map((d) => (typeof d.insert === 'string' ? d.insert : '')).join('');
          })
          .join('');
      }
      return '';
    };

    const persistedUpdates: Uint8Array[] = [];
    doc.on('updateV2', (u: Uint8Array) => {
      persistedUpdates.push(u);
    });

    const history = createNotebookHistory({
      docs: {
        open: () => Promise.resolve(doc),
        retain: () => undefined,
        release: () => undefined,
        isReadOnly: () => false,
      },
      origins: ctx.origins,
    });
    history.attach(docId, doc);

    // 1. Preliminary Y.XmlFragment built in memory integrates and round-trips
    const prelim = new Y.XmlFragment();
    const para = new Y.XmlElement('paragraph');
    const textNode = new Y.XmlText();
    textNode.insert(0, 'Converted handwriting');
    para.insert(0, [textNode]);
    prelim.insert(0, [para]);
    expect(prelim.doc).toBeNull();

    history.run('create-text-with-content', null, () => {
      page.createItem({
        id: 'txt-prelim',
        kind: 'text',
        frame: { x: 10, y: 20, w: 200, h: 60, rot: 0 },
        content: prelim,
      });
    });

    const integratedFrag = page.textFragment('txt-prelim');
    expect(integratedFrag).toBe(prelim);
    expect(integratedFrag?.doc).toBe(doc);
    expect(readParagraphText(integratedFrag)).toBe('Converted handwriting');

    // Survives reload from persisted ops
    const reloadedDoc = new Y.Doc({ guid: docId });
    for (const u of persistedUpdates) {
      Y.applyUpdateV2(reloadedDoc, u, LOAD_ORIGIN);
    }
    const reloadedPage = pageOf(reloadedDoc, makeContext({ deviceId: 'dev-reload' }).ctx);
    expect(readParagraphText(reloadedPage.textFragment('txt-prelim'))).toBe(
      'Converted handwriting',
    );
    reloadedDoc.destroy();

    // 2. `clone()` of an integrated fragment works
    if (integratedFrag === null) {
      throw new Error('Expected integratedFrag to be non-null');
    }
    const clonedFrag = integratedFrag.clone();
    expect(clonedFrag.doc).toBeNull();
    history.run('clone-text-item', null, () => {
      page.createItem({
        id: 'txt-cloned',
        kind: 'text',
        frame: { x: 30, y: 90, w: 200, h: 60, rot: 0 },
        content: clonedFrag,
      });
    });
    expect(readParagraphText(page.textFragment('txt-cloned'))).toBe('Converted handwriting');

    // 3. Passing an already-integrated fragment throws `IntegratedFragmentError` and writes nothing!
    const updatesBeforeThrow = persistedUpdates.length;
    expect(() =>
      page.createItem({
        id: 'txt-illegal',
        kind: 'text',
        frame: { x: 0, y: 0, w: 100, h: 40, rot: 0 },
        content: integratedFrag,
      }),
    ).toThrow(IntegratedFragmentError);
    expect(persistedUpdates.length).toBe(updatesBeforeThrow);
    expect(page.item('txt-illegal')).toBeNull();

    // 4. Undo of create removes the content with the item
    history.undo(); // undoes `txt-cloned`
    expect(page.item('txt-cloned')).toBeNull();
    expect(page.textFragment('txt-cloned')).toBeNull();

    history.undo(); // undoes `txt-prelim`
    expect(page.item('txt-prelim')).toBeNull();
    expect(page.textFragment('txt-prelim')).toBeNull();

    history.destroy();
    doc.destroy();
  });

  it('supports PageEntry.bookmarkLabel create/patch round-trip, null/empty delete, 120/121 code-unit limit, D3 non-string preservation, independence from bookmarked, and 2-doc convergence', () => {
    const docId = notebookDocId('nb-bookmarks');
    const docA = new Y.Doc({ guid: docId });
    docA.clientID = 301;
    const docB = new Y.Doc({ guid: docId });
    docB.clientID = 302;

    const nbA = notebookOf(docA, makeContext({ deviceId: 'dev-bm-a' }).ctx);
    const nbB = notebookOf(docB, makeContext({ deviceId: 'dev-bm-b' }).ctx);
    nbA.ensureMeta({ notebookId: 'nb-bookmarks' });

    let updatesA = 0;
    docA.on('updateV2', () => {
      updatesA += 1;
    });

    // 1. Create and patch round-trip + independent of `bookmarked`
    const created = nbA.pages.create({
      id: 'pg-bm-1',
      bookmarked: true,
      bookmarkLabel: 'Lecture 4: Eigenvalues',
    });
    expect(created.bookmarked).toBe(true);
    expect(created.bookmarkLabel).toBe('Lecture 4: Eigenvalues');

    // Un-bookmarking keeps `bookmarkLabel`; re-bookmarking restores it
    const unbookmarked = nbA.pages.update('pg-bm-1', { bookmarked: false });
    expect(unbookmarked?.bookmarked).toBe(false);
    expect(unbookmarked?.bookmarkLabel).toBe('Lecture 4: Eigenvalues');
    const rebookmarked = nbA.pages.update('pg-bm-1', { bookmarked: true });
    expect(rebookmarked?.bookmarked).toBe(true);
    expect(rebookmarked?.bookmarkLabel).toBe('Lecture 4: Eigenvalues');

    // Changing `template` does not overwrite `bookmarkLabel`
    nbA.pages.update('pg-bm-1', { template: { kind: 'grid' } });
    expect(nbA.pages.get('pg-bm-1')?.bookmarkLabel).toBe('Lecture 4: Eigenvalues');

    // 2. `null` and `''` delete the field
    const clearedNull = nbA.pages.update('pg-bm-1', { bookmarkLabel: null });
    expect(clearedNull?.bookmarkLabel).toBeUndefined();
    expect('bookmarkLabel' in (clearedNull ?? {})).toBe(false);
    const rawPageMap = docA.getMap<unknown>('pages').get('pg-bm-1') as Y.Map<unknown>;
    expect(rawPageMap.has('bookmarkLabel')).toBe(false);

    nbA.pages.update('pg-bm-1', { bookmarkLabel: 'Midterm Review' });
    expect(nbA.pages.get('pg-bm-1')?.bookmarkLabel).toBe('Midterm Review');
    const clearedEmpty = nbA.pages.update('pg-bm-1', { bookmarkLabel: '' });
    expect(clearedEmpty?.bookmarkLabel).toBeUndefined();
    expect(rawPageMap.has('bookmarkLabel')).toBe(false);

    // `create` with `''` also omits/deletes the field
    const createdEmpty = nbA.pages.create({ id: 'pg-bm-empty', bookmarkLabel: '' });
    expect(createdEmpty.bookmarkLabel).toBeUndefined();
    expect(
      (docA.getMap<unknown>('pages').get('pg-bm-empty') as Y.Map<unknown>).has('bookmarkLabel'),
    ).toBe(false);

    // 3. 120 UTF-16 code units succeeds; 121 throws RangeError and writes nothing
    const exact120 = 'a'.repeat(MAX_BOOKMARK_LABEL_LENGTH);
    const tooLong121 = 'b'.repeat(MAX_BOOKMARK_LABEL_LENGTH + 1);
    expect(exact120.length).toBe(120);
    expect(tooLong121.length).toBe(121);

    const p120 = nbA.pages.create({ id: 'pg-bm-120', bookmarkLabel: exact120 });
    expect(p120.bookmarkLabel).toBe(exact120);

    const countBeforeCreateThrow = updatesA;
    expect(() => nbA.pages.create({ id: 'pg-bm-121', bookmarkLabel: tooLong121 })).toThrow(
      RangeError,
    );
    expect(updatesA).toBe(countBeforeCreateThrow);
    expect(nbA.pages.get('pg-bm-121')).toBeNull();

    const countBeforePatchThrow = updatesA;
    expect(() =>
      nbA.pages.update('pg-bm-120', { bookmarked: true, bookmarkLabel: tooLong121 }),
    ).toThrow(RangeError);
    expect(updatesA).toBe(countBeforePatchThrow);
    expect(nbA.pages.get('pg-bm-120')?.bookmarkLabel).toBe(exact120);
    expect(nbA.pages.get('pg-bm-120')?.bookmarked).toBe(false);

    // 4. Non-string stored value reads as `undefined` and stays untouched on read (D3)
    docA.transact(() => {
      rawPageMap.set('bookmarkLabel', { futureStruct: 42 });
    }, REMOTE_ORIGIN);
    const countBeforeRead = updatesA;
    const readBad = nbA.pages.get('pg-bm-1');
    expect(readBad?.bookmarkLabel).toBeUndefined();
    expect(updatesA).toBe(countBeforeRead);
    expect(rawPageMap.get('bookmarkLabel')).toEqual({ futureStruct: 42 });

    // 5. Two docs writing different labels concurrently converge to one value
    Y.applyUpdateV2(docB, Y.encodeStateAsUpdateV2(docA), REMOTE_ORIGIN);
    nbA.pages.update('pg-bm-1', { bookmarkLabel: 'Label from Device A' });
    nbB.pages.update('pg-bm-1', { bookmarkLabel: 'Label from Device B' });

    const upA = Y.encodeStateAsUpdateV2(docA);
    const upB = Y.encodeStateAsUpdateV2(docB);
    Y.applyUpdateV2(docA, upB, REMOTE_ORIGIN);
    Y.applyUpdateV2(docB, upA, REMOTE_ORIGIN);

    expect(nbA.pages.get('pg-bm-1')?.bookmarkLabel).toBe(nbB.pages.get('pg-bm-1')?.bookmarkLabel);
    expect(['Label from Device A', 'Label from Device B']).toContain(
      nbA.pages.get('pg-bm-1')?.bookmarkLabel,
    );

    docA.destroy();
    docB.destroy();
  });
});

describe('model convergence & fuzz properties (fast-check)', () => {
  it('property: 3 replicas converge on folders, moves, cycles, trash/purge/restore, and modified under random delivery & duplication', () => {
    type Op =
      | {
          readonly kind: 'createFolder';
          readonly replica: 0 | 1 | 2;
          readonly id: string;
          readonly parent: string | null;
        }
      | {
          readonly kind: 'moveFolder';
          readonly replica: 0 | 1 | 2;
          readonly id: string;
          readonly parent: string | null;
        }
      | {
          readonly kind: 'createNb';
          readonly replica: 0 | 1 | 2;
          readonly id: string;
          readonly folder: string | null;
        }
      | {
          readonly kind: 'touchMod';
          readonly replica: 0 | 1 | 2;
          readonly id: string;
          readonly ms: number;
        }
      | { readonly kind: 'trashNb'; readonly replica: 0 | 1 | 2; readonly id: string }
      | { readonly kind: 'restoreNb'; readonly replica: 0 | 1 | 2; readonly id: string }
      | { readonly kind: 'purgeNb'; readonly replica: 0 | 1 | 2; readonly id: string };

    const folderIds = ['f1', 'f2', 'f3', 'f4'];
    const nbIds = ['n1', 'n2', 'n3'];
    const repArb = fc.constantFrom<0 | 1 | 2>(0, 1, 2);

    const opArb: fc.Arbitrary<Op> = fc.oneof(
      fc.record({
        kind: fc.constant('createFolder' as const),
        replica: repArb,
        id: fc.constantFrom(...folderIds),
        parent: fc.constantFrom(null, ...folderIds),
      }),
      fc.record({
        kind: fc.constant('moveFolder' as const),
        replica: repArb,
        id: fc.constantFrom(...folderIds),
        parent: fc.constantFrom(null, ...folderIds),
      }),
      fc.record({
        kind: fc.constant('createNb' as const),
        replica: repArb,
        id: fc.constantFrom(...nbIds),
        folder: fc.constantFrom(null, ...folderIds),
      }),
      fc.record({
        kind: fc.constant('touchMod' as const),
        replica: repArb,
        id: fc.constantFrom(...nbIds),
        ms: fc.integer({ min: 1_000, max: 500_000 }),
      }),
      fc.record({
        kind: fc.constant('trashNb' as const),
        replica: repArb,
        id: fc.constantFrom(...nbIds),
      }),
      fc.record({
        kind: fc.constant('restoreNb' as const),
        replica: repArb,
        id: fc.constantFrom(...nbIds),
      }),
      fc.record({
        kind: fc.constant('purgeNb' as const),
        replica: repArb,
        id: fc.constantFrom(...nbIds),
      }),
    );

    fc.assert(
      fc.property(
        fc.array(opArb, { minLength: 3, maxLength: 35 }),
        fc.array(fc.nat({ max: 100 }), { minLength: 5, maxLength: 20 }),
        (ops, shuffleSeeds) => {
          const docs = [0, 1, 2].map((i) => {
            const d = new Y.Doc({ guid: 'lib' });
            d.clientID = 100 + i;
            return d;
          });
          const libs = docs.map((d, i) =>
            libraryOf(
              d,
              makeContext({ deviceId: `dev-${String(i)}`, initialMs: 10_000 + i * 10 }).ctx,
            ),
          );

          const capturedUpdates: { from: number; bytes: Uint8Array }[] = [];
          docs.forEach((d, idx) => {
            d.on('updateV2', (u: Uint8Array, origin: unknown) => {
              if (origin !== REMOTE_ORIGIN) {
                capturedUpdates.push({ from: idx, bytes: u });
              }
            });
          });

          for (const op of ops) {
            const lib = libs[op.replica];
            if (lib === undefined) continue;
            try {
              switch (op.kind) {
                case 'createFolder':
                  lib.folders.create({ id: op.id, name: op.id, parent: op.parent });
                  break;
                case 'moveFolder':
                  lib.folders.move(op.id, op.parent);
                  break;
                case 'createNb':
                  lib.notebooks.create({ id: op.id, title: op.id, folder: op.folder });
                  break;
                case 'touchMod':
                  lib.touchModified(op.id, op.ms);
                  break;
                case 'trashNb':
                  lib.notebooks.trash(op.id);
                  break;
                case 'restoreNb':
                  lib.notebooks.restore(op.id);
                  break;
                case 'purgeNb':
                  lib.notebooks.markPurged(op.id);
                  break;
              }
            } catch (err: unknown) {
              // Local cycle error or markPurged-before-trash is expected and valid
              if (!(err instanceof FolderCycleError) && !(err instanceof Error)) {
                throw err;
              }
            }
          }

          // Deliver all updates to every replica in pseudo-random order AND with duplicate deliveries!
          for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < capturedUpdates.length; i++) {
              const pick =
                (i + (shuffleSeeds[i % shuffleSeeds.length] ?? 0) + pass * 7) %
                capturedUpdates.length;
              const pkt = capturedUpdates[pick];
              if (pkt !== undefined) {
                for (const d of docs) {
                  Y.applyUpdateV2(d, pkt.bytes, REMOTE_ORIGIN);
                }
              }
            }
            for (const pkt of capturedUpdates) {
              for (const d of docs) {
                Y.applyUpdateV2(d, pkt.bytes, REMOTE_ORIGIN);
              }
            }
          }

          const [l0, l1, l2] = libs;
          if (l0 !== undefined && l1 !== undefined && l2 !== undefined) {
            const f0 = l0.folders.list({ includeTrashed: true, includePurged: true });
            const f1 = l1.folders.list({ includeTrashed: true, includePurged: true });
            const f2 = l2.folders.list({ includeTrashed: true, includePurged: true });
            expect(f0).toEqual(f1);
            expect(f1).toEqual(f2);

            // Verify zero cycles remain in the resolved folder tree!
            const parentMap = new Map(f0.map((f) => [f.id, f.parent]));
            expect(resolveFolderCycles(parentMap).brokenToRoot.size).toBe(0);

            const n0 = l0.notebooks.list({ includeTrashed: true, includePurged: true });
            const n1 = l1.notebooks.list({ includeTrashed: true, includePurged: true });
            const n2 = l2.notebooks.list({ includeTrashed: true, includePurged: true });
            expect(n0).toEqual(n1);
            expect(n1).toEqual(n2);
          }

          for (const d of docs) {
            d.destroy();
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('property: accessors never throw when reading arbitrary untrusted values in Y.Maps', () => {
    const arbJson = fc.anything({ maxDepth: 2 });

    fc.assert(
      fc.property(fc.dictionary(fc.string({ minLength: 1, maxLength: 8 }), arbJson), (junk) => {
        const { ctx } = makeContext();

        const libDoc = new Y.Doc({ guid: 'lib' });
        const nbDoc = new Y.Doc({ guid: 'nb:n1' });
        const pgDoc = new Y.Doc({ guid: 'pg:p1' });
        const prDoc = new Y.Doc({ guid: 'prefs' });

        for (const [k, v] of Object.entries(junk)) {
          libDoc.getMap('meta').set(k, v);
          libDoc.getMap('notebooks').set(k, v);
          libDoc.getMap('folders').set(k, v);
          libDoc.getMap('tags').set(k, v);

          nbDoc.getMap('meta').set(k, v);
          nbDoc.getMap('pages').set(k, v);
          nbDoc.getMap('assets').set(k, v);
          nbDoc.getMap('recordings').set(k, v);

          pgDoc.getMap('meta').set(k, v);
          pgDoc.getMap('strokes').set(k, v);
          pgDoc.getMap('items').set(k, v);

          prDoc.getMap('prefs').set(k, v);
          prDoc.getMap('presets').set(k, v);
          prDoc.getMap('gestures').set(k, v);
          prDoc.getMap('palette').set(k, v);
        }

        const lib = libraryOf(libDoc, ctx);
        expect(() => lib.meta()).not.toThrow();
        expect(() =>
          lib.notebooks.list({ includeTrashed: true, includePurged: true }),
        ).not.toThrow();
        expect(() => lib.folders.list({ includeTrashed: true, includePurged: true })).not.toThrow();
        expect(() => lib.tags.list()).not.toThrow();
        expect(() => lib.listTrash()).not.toThrow();

        const nb = notebookOf(nbDoc, ctx);
        expect(() => nb.meta()).not.toThrow();
        expect(() => nb.pages.list({ includeTrashed: true, includePurged: true })).not.toThrow();
        expect(() => nb.assets()).not.toThrow();
        expect(() =>
          nb.recordings.list({ includeTrashed: true, includePurged: true }),
        ).not.toThrow();

        const pg = pageOf(pgDoc, ctx);
        expect(() => pg.meta()).not.toThrow();
        expect(() => pg.strokeIds()).not.toThrow();
        expect(() => pg.items()).not.toThrow();

        const pr = prefsOf(prDoc, ctx);
        expect(() => pr.get('gestures')).not.toThrow();
        expect(() => pr.get('palette')).not.toThrow();
        expect(() => pr.get('presets')).not.toThrow();
        expect(() => pr.get('toolbar')).not.toThrow();

        libDoc.destroy();
        nbDoc.destroy();
        pgDoc.destroy();
        prDoc.destroy();
      }),
      { numRuns: 50 },
    );
  });

  it('truncates oversized remotely stored PageEntry.bookmarkLabel to MAX_BOOKMARK_LABEL_LENGTH on read without rewriting (Nit 11)', () => {
    const nbDoc = new Y.Doc({ guid: 'nb:bml-cap' });
    const { ctx } = makeContext({ deviceId: 'dev-cap' });
    const nb = notebookOf(nbDoc, ctx);
    nb.ensureMeta({ notebookId: 'bml-cap' });
    nb.pages.create({ id: 'p-long' });

    const oversized = 'B'.repeat(MAX_BOOKMARK_LABEL_LENGTH + 35);
    nbDoc.transact(() => {
      const pageMap = nbDoc.getMap('pages').get('p-long');
      if (pageMap instanceof Y.Map) {
        (pageMap as Y.Map<unknown>).set('bookmarkLabel', oversized);
      }
    }, REMOTE_ORIGIN);

    const readSingle = nb.pages.get('p-long');
    expect(readSingle?.bookmarkLabel).toHaveLength(MAX_BOOKMARK_LABEL_LENGTH);
    expect(readSingle?.bookmarkLabel).toBe('B'.repeat(MAX_BOOKMARK_LABEL_LENGTH));
    expect(nb.pages.list()[0]?.bookmarkLabel).toBe('B'.repeat(MAX_BOOKMARK_LABEL_LENGTH));

    // Underlying stored Y.Map value stays untouched (D3).
    const rawPageMap = nbDoc.getMap('pages').get('p-long') as Y.Map<unknown>;
    expect(rawPageMap.get('bookmarkLabel')).toBe(oversized);

    nbDoc.destroy();
  });
});

// region B9b
describe('src/model/library — smartViews (B9b)', () => {
  it('supports CRUD, fractional-indexing order, tie-breaking, and observation including nested tags', () => {
    const doc = new Y.Doc({ guid: 'lib' });
    const { ctx } = makeContext({ deviceId: 'dev-sv' });
    const lib = libraryOf(doc, ctx);

    const changes: LibraryChange[] = [];
    const unsub = lib.observe((c) => changes.push(c));

    // Reading an empty doc creates no update
    const beforeState = Y.encodeStateVector(doc);
    expect(lib.smartViews.list()).toEqual([]);
    expect(lib.smartViews.get('missing')).toBeNull();
    expect(Y.encodeStateVector(doc)).toEqual(beforeState);

    const sv1 = lib.smartViews.create({
      id: 'sv-b',
      name: 'Exam Prep',
      tags: ['t2', 't1'],
      tagMode: 'all',
      starred: true,
      dateField: 'edited',
      datePreset: 'last7d',
    });
    expect(sv1.id).toBe('sv-b');
    expect(sv1.name).toBe('Exam Prep');
    expect(sv1.tags).toEqual(['t1', 't2']);
    expect(sv1.tagMode).toBe('all');
    expect(sv1.starred).toBe(true);
    expect(sv1.dateField).toBe('edited');
    expect(sv1.datePreset).toBe('last7d');
    expect(sv1.dateFrom).toBeNull();
    expect(sv1.dateTo).toBeNull();

    const sv2 = lib.smartViews.create({
      id: 'sv-a',
      name: 'Recent Biology',
      order: sv1.order, // intentional tie to test compareOrderAndId
      tags: ['bio'],
    });

    expect(lib.smartViews.list().map((s) => s.id)).toEqual(['sv-a', 'sv-b']);

    // Move sv-b before sv-a
    const beforeA = orderBetween(null, sv2.order);
    const moved = lib.smartViews.move('sv-b', beforeA);
    expect(moved?.order).toBe(beforeA);
    expect(lib.smartViews.list().map((s) => s.id)).toEqual(['sv-b', 'sv-a']);

    // Update tags (updates nested Y.Map in place using delta)
    const updated = lib.smartViews.update('sv-b', {
      tagsAdded: ['t3'],
      tagsRemoved: ['t1'],
      datePreset: 'custom',
      dateFrom: '2026-03-01',
      dateTo: '2026-03-15',
    });
    expect(updated?.tags).toEqual(['t2', 't3']);
    expect(updated?.dateFrom).toBe('2026-03-01');
    expect(updated?.dateTo).toBe('2026-03-15');

    // Delete sv-a
    lib.smartViews.delete('sv-a');
    expect(lib.smartViews.get('sv-a')).toBeNull();
    expect(lib.smartViews.list().map((s) => s.id)).toEqual(['sv-b']);

    expect(changes.some((c) => c.smartViews.added.includes('sv-b'))).toBe(true);
    expect(changes.some((c) => c.smartViews.updated.includes('sv-b'))).toBe(true);
    expect(changes.some((c) => c.smartViews.removed.includes('sv-a'))).toBe(true);

    unsub();
    doc.destroy();
  });

  it('merges concurrent per-field edits across Yjs peers, preserves unknown keys (D3), and never deletes notebooks/folders/tags', () => {
    const docA = new Y.Doc({ guid: 'lib' });
    const docB = new Y.Doc({ guid: 'lib' });
    const { ctx: ctxA } = makeContext({ deviceId: 'dev-a' });
    const { ctx: ctxB } = makeContext({ deviceId: 'dev-b' });
    const libA = libraryOf(docA, ctxA);
    const libB = libraryOf(docB, ctxB);

    const folder = libA.folders.create({ id: 'fld-1', name: 'School' });
    const tag1 = libA.tags.create({ id: 'tag-1', name: 'calculus' });
    const tag2 = libA.tags.create({ id: 'tag-2', name: 'physics' });
    const nb = libA.notebooks.create({ id: 'nb-1', title: 'Calc Notes', folder: folder.id });
    libA.notebooks.addTag(nb.id, tag1.id);

    const sv = libA.smartViews.create({
      id: 'sv-1',
      name: 'Original Name',
      tags: [tag1.id],
      starred: null,
    });

    // Sync initial state to B
    Y.applyUpdateV2(docB, Y.encodeStateAsUpdateV2(docA), REMOTE_ORIGIN);

    // Unknown future key stored on Device B
    docB.transact(() => {
      const m = docB.getMap('smartViews').get(sv.id) as Y.Map<unknown>;
      m.set('futureField', 'keep-me');
      m.set('dateFrom', '2026-02-30'); // invalid calendar date
    }, REMOTE_ORIGIN);

    // Concurrent edits: A renames, B updates tags and datePreset
    libA.smartViews.update(sv.id, { name: 'Renamed on A' });
    libB.smartViews.update(sv.id, {
      tagsAdded: [tag2.id],
      dateField: 'created',
      datePreset: 'last30d',
    });

    // Bidirectional merge
    const upA = Y.encodeStateAsUpdateV2(docA);
    const upB = Y.encodeStateAsUpdateV2(docB);
    Y.applyUpdateV2(docA, upB, REMOTE_ORIGIN);
    Y.applyUpdateV2(docB, upA, REMOTE_ORIGIN);

    const mergedA = libA.smartViews.get(sv.id);
    const mergedB = libB.smartViews.get(sv.id);
    expect(mergedA?.name).toBe('Renamed on A');
    expect(mergedA?.tags).toEqual([tag1.id, tag2.id]);
    expect(mergedA?.dateField).toBe('created');
    expect(mergedA?.datePreset).toBe('last30d');
    expect(mergedA?.dateFrom).toBeNull();
    expect(mergedB).toEqual(mergedA);

    // Unknown field survives update and move (D3)
    libA.smartViews.move(sv.id, orderBetween(sv.order, null));
    const rawMap = docA.getMap('smartViews').get(sv.id) as Y.Map<unknown>;
    expect(rawMap.get('futureField')).toBe('keep-me');

    // Deleting Smart View leaves notebooks, folders, tags untouched (LIB-5)
    libA.smartViews.delete(sv.id);
    expect(libA.smartViews.get(sv.id)).toBeNull();
    expect(libA.notebooks.get(nb.id)).not.toBeNull();
    expect(libA.folders.get(folder.id)).not.toBeNull();
    expect(libA.tags.get(tag1.id)).not.toBeNull();

    docA.destroy();
    docB.destroy();
  });

  it('preserves concurrent rename and tag addition when peer saves stale-snapshot delta (B9b-fix R1)', () => {
    const docA = new Y.Doc({ guid: 'lib' });
    const docB = new Y.Doc({ guid: 'lib' });
    const { ctx: ctxA } = makeContext({ deviceId: 'dev-a' });
    const { ctx: ctxB } = makeContext({ deviceId: 'dev-b' });
    const libA = libraryOf(docA, ctxA);
    const libB = libraryOf(docB, ctxB);

    const sv = libA.smartViews.create({
      id: 'sv-probe',
      name: 'Initial',
      tags: ['t1', 't2'],
      starred: null,
    });
    Y.applyUpdateV2(docB, Y.encodeStateAsUpdateV2(docA), REMOTE_ORIGIN);

    // Device A renames to 'Renamed' and adds 't9'
    libA.smartViews.update(sv.id, { name: 'Renamed', tagsAdded: ['t9'] });

    // Device B saves from its stale snapshot with only starred changed and 't1' removed
    libB.smartViews.update(sv.id, { starred: true, tagsRemoved: ['t1'] });

    const upA = Y.encodeStateAsUpdateV2(docA);
    const upB = Y.encodeStateAsUpdateV2(docB);
    Y.applyUpdateV2(docA, upB, REMOTE_ORIGIN);
    Y.applyUpdateV2(docB, upA, REMOTE_ORIGIN);

    const resA = libA.smartViews.get(sv.id);
    const resB = libB.smartViews.get(sv.id);
    expect(resA?.name).toBe('Renamed');
    expect(resA?.starred).toBe(true);
    expect(resA?.tags).toEqual(['t2', 't9']);
    expect(resB).toEqual(resA);

    docA.destroy();
    docB.destroy();
  });
});
// endregion B9b

// region B3e
describe('LibraryElementsApi (B3e, INK-10)', () => {
  const sampleStroke = (tag = 1): Uint8Array => new Uint8Array([1, 2, 3, tag]);

  it('supports CRUD, name sanitization, ordering, diffs, and keeps CURRENT_SCHEMA.lib === 1', () => {
    expect(CURRENT_SCHEMA.lib).toBe(1);
    const doc = new Y.Doc({ guid: 'lib' });
    const { ctx } = makeContext({ deviceId: 'dev-el' });
    const lib = libraryOf(doc, ctx);

    // Read paths never mutate lib
    let txCount = 0;
    doc.on('afterTransaction', () => {
      txCount += 1;
    });
    expect(lib.elements.list()).toEqual([]);
    expect(lib.elements.get('missing')).toBeNull();
    expect(txCount).toBe(0);

    const changes: LibraryChange[] = [];
    const unsub = lib.observe((c) => {
      changes.push(c);
    });

    const longName = `  ${'A'.repeat(100)}  `;
    const e1 = lib.elements.create({
      name: longName,
      bounds: { w: 120, h: 60 },
      strokes: [sampleStroke(1)],
    });
    expect(e1.name).toBe('A'.repeat(MAX_ELEMENT_NAME_LENGTH));
    expect(e1.bounds).toEqual({ w: 120, h: 60 });
    expect(e1.strokes).toHaveLength(1);
    expect(e1.strokes[0]).toEqual(sampleStroke(1));
    expect(changes.at(-1)?.elements).toEqual({ added: [e1.id], updated: [], removed: [] });

    const e2 = lib.elements.create({
      name: '   ',
      bounds: { w: 40, h: 30 },
      strokes: [sampleStroke(2)],
    });
    expect(e2.name).toBe('Element');
    expect(lib.elements.list().map((e) => e.id)).toEqual([e1.id, e2.id]);

    // Update name
    const renamed = lib.elements.update(e2.id, { name: 'Star' });
    expect(renamed?.name).toBe('Star');
    expect(changes.at(-1)?.elements).toEqual({ added: [], updated: [e2.id], removed: [] });

    // Move e2 before e1
    const earlierOrder = orderBetween(null, e1.order);
    const moved = lib.elements.move(e2.id, earlierOrder);
    expect(moved?.order).toBe(earlierOrder);
    expect(lib.elements.list().map((e) => e.id)).toEqual([e2.id, e1.id]);

    // Delete e1
    lib.elements.delete(e1.id);
    expect(lib.elements.get(e1.id)).toBeNull();
    expect(lib.elements.list().map((e) => e.id)).toEqual([e2.id]);
    expect(changes.at(-1)?.elements).toEqual({ added: [], updated: [], removed: [e1.id] });

    // Deleting missing id is a no-op
    const before = changes.length;
    lib.elements.delete('missing');
    expect(changes.length).toBe(before);

    // Updating missing id returns null
    expect(lib.elements.update('missing', { name: 'Nope' })).toBeNull();

    unsub();
    doc.destroy();
  });

  it('observes element createdAt HLC via observeDocHlcFields (non-vacuous, Issue 8)', () => {
    const docA = new Y.Doc({ guid: 'lib' });
    const { ctx: ctxA, clock: clockA } = makeContext({
      deviceId: 'dev-a',
      initialMs: 1_700_000_000_000,
    });
    const libA = libraryOf(docA, ctxA);
    // Write meta first at t=0, then advance A's clock by 60s before creating the element
    libA.ensureMeta();
    clockA.advance(60_000);
    const created = libA.elements.create({
      name: 'Diagram',
      bounds: { w: 50, h: 50 },
      strokes: [sampleStroke(7)],
    });

    const docB = new Y.Doc({ guid: 'lib' });
    const { ctx: ctxB } = makeContext({ deviceId: 'dev-b', initialMs: 1_699_999_990_000 });
    Y.applyUpdateV2(docB, Y.encodeStateAsUpdateV2(docA), REMOTE_ORIGIN);
    observeDocHlcFields(docB, ctxB.hlc);

    const nextTs = ctxB.hlc.now();
    expect(compareHlc(nextTs, created.createdAt)).toBeGreaterThan(0);

    docA.destroy();
    docB.destroy();
  });

  it('clamps element name to 80 UTF-16 code units without splitting surrogate pairs (Issue 6)', () => {
    const doc = new Y.Doc({ guid: 'lib' });
    const { ctx } = makeContext({ deviceId: 'dev-surrogate' });
    const lib = libraryOf(doc, ctx);

    // 'a' (1 unit) + 40 emojis (80 units) = 81 units; naive slice(0, 80) leaves lone high surrogate 0xD83D at index 79
    const input = `a${'😀'.repeat(40)}`;
    const created = lib.elements.create({
      name: input,
      bounds: { w: 20, h: 20 },
      strokes: [sampleStroke(1)],
    });
    expect(created.name.length).toBeLessThanOrEqual(MAX_ELEMENT_NAME_LENGTH);
    const lastCode = created.name.charCodeAt(created.name.length - 1);
    expect(lastCode < 0xd800 || lastCode > 0xdbff).toBe(true);
    expect(created.name).toBe(`a${'😀'.repeat(39)}`);

    doc.destroy();
  });

  it('enforces local creation caps without mutating lib, while synced over-cap data stays readable (E2)', () => {
    const doc = new Y.Doc({ guid: 'lib' });
    const { ctx } = makeContext({ deviceId: 'dev-cap' });
    const lib = libraryOf(doc, ctx);

    // Empty strokes / invalid bounds throw RangeError
    expect(() =>
      lib.elements.create({ name: 'Empty', bounds: { w: 10, h: 10 }, strokes: [] }),
    ).toThrow(RangeError);
    expect(() =>
      lib.elements.create({ name: 'Bad', bounds: { w: 0, h: 10 }, strokes: [sampleStroke()] }),
    ).toThrow(RangeError);

    // Per-element stroke count cap (> 500)
    const tooManyStrokes = Array.from({ length: MAX_ELEMENT_STROKES + 1 }, () => sampleStroke());
    let err: unknown;
    try {
      lib.elements.create({ name: 'Big', bounds: { w: 10, h: 10 }, strokes: tooManyStrokes });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RangeError);
    expect(err).toBeInstanceOf(ElementLimitError);
    expect((err as ElementLimitError).kind).toBe('tooLarge');
    expect(lib.elements.list()).toHaveLength(0);

    // Per-element byte cap (> 256 KiB)
    const bigStroke = new Uint8Array(MAX_ELEMENT_BYTES + 1);
    try {
      lib.elements.create({ name: 'Heavy', bounds: { w: 10, h: 10 }, strokes: [bigStroke] });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ElementLimitError);
    expect((err as ElementLimitError).kind).toBe('tooLarge');
    expect(lib.elements.list()).toHaveLength(0);

    // Library-wide element count cap (200)
    for (let i = 0; i < MAX_LIBRARY_ELEMENTS; i++) {
      lib.elements.create({
        name: `E${String(i)}`,
        bounds: { w: 10, h: 10 },
        strokes: [sampleStroke()],
      });
    }
    expect(lib.elements.list()).toHaveLength(MAX_LIBRARY_ELEMENTS);
    try {
      lib.elements.create({
        name: 'Overflow',
        bounds: { w: 10, h: 10 },
        strokes: [sampleStroke()],
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ElementLimitError);
    expect((err as ElementLimitError).kind).toBe('limitReached');
    expect(lib.elements.list()).toHaveLength(MAX_LIBRARY_ELEMENTS);

    // Synced data over a cap stays readable and is never deleted
    const remoteDoc = new Y.Doc({ guid: 'lib' });
    const { ctx: remoteCtx } = makeContext({ deviceId: 'dev-remote' });
    const remoteLib = libraryOf(remoteDoc, remoteCtx);
    remoteLib.elements.create({
      name: 'Synced201',
      bounds: { w: 10, h: 10 },
      strokes: [sampleStroke(9)],
    });
    Y.applyUpdateV2(doc, Y.encodeStateAsUpdateV2(remoteDoc), REMOTE_ORIGIN);
    expect(lib.elements.list()).toHaveLength(MAX_LIBRARY_ELEMENTS + 1);

    doc.destroy();
    remoteDoc.destroy();

    // Library-wide total byte cap (4 MiB)
    const byteDoc = new Y.Doc({ guid: 'lib' });
    const { ctx: byteCtx } = makeContext({ deviceId: 'dev-bytes' });
    const byteLib = libraryOf(byteDoc, byteCtx);
    const chunk = new Uint8Array(MAX_ELEMENT_BYTES); // 256 KiB each; 16 = 4 MiB
    const chunksNeeded = Math.floor(MAX_LIBRARY_ELEMENT_BYTES / MAX_ELEMENT_BYTES);
    for (let i = 0; i < chunksNeeded; i++) {
      byteLib.elements.create({
        name: `C${String(i)}`,
        bounds: { w: 10, h: 10 },
        strokes: [chunk],
      });
    }
    try {
      byteLib.elements.create({
        name: 'Over4MiB',
        bounds: { w: 10, h: 10 },
        strokes: [sampleStroke()],
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ElementLimitError);
    expect((err as ElementLimitError).kind).toBe('limitReached');
    byteDoc.destroy();
  });

  it('preserves unknown map keys on update/move and handles corrupt fields safely (D3) and enforces readOnly (D4)', () => {
    const doc = new Y.Doc({ guid: 'lib' });
    const readOnlyIds = new Set<string>();
    const { ctx } = makeContext({ deviceId: 'dev-d3', readOnlyIds });
    const lib = libraryOf(doc, ctx);

    const el = lib.elements.create({
      name: 'Orig',
      bounds: { w: 80, h: 40 },
      strokes: [sampleStroke(3)],
    });

    // Inject unknown field on element Y.Map
    const rawMap = doc.getMap<unknown>('elements').get(el.id) as Y.Map<unknown>;
    doc.transact(() => {
      rawMap.set('futureField', { nested: 42 });
    }, REMOTE_ORIGIN);

    lib.elements.update(el.id, { name: 'Updated' });
    lib.elements.move(el.id, orderBetween(null, el.order));
    expect(rawMap.get('futureField')).toEqual({ nested: 42 });
    expect(lib.elements.get(el.id)?.strokes).toEqual([sampleStroke(3)]);

    // Corrupt entry reads safely without throwing
    doc.transact(() => {
      const bad = new Y.Map<unknown>();
      bad.set('name', 12345);
      bad.set('order', '!!!invalid');
      bad.set('bounds', { w: -5, h: Number.NaN });
      const arr = new Y.Array<unknown>();
      arr.push(['not-bytes', sampleStroke(4)]);
      bad.set('strokes', arr);
      doc.getMap<unknown>('elements').set('corrupt-el', bad);
    }, REMOTE_ORIGIN);
    const readBad = lib.elements.get('corrupt-el');
    expect(readBad?.name).toBe('Element');
    expect(readBad?.order).toBe('a0');
    expect(readBad?.bounds).toEqual({ w: 1, h: 1 });
    expect(readBad?.strokes).toEqual([sampleStroke(4)]);

    // Read-only mode blocks mutations (D4)
    readOnlyIds.add('lib');
    expect(() =>
      lib.elements.create({ name: 'Blocked', bounds: { w: 10, h: 10 }, strokes: [sampleStroke()] }),
    ).toThrow(ReadOnlyDocError);
    expect(() => lib.elements.update(el.id, { name: 'Blocked' })).toThrow(ReadOnlyDocError);
    expect(() => lib.elements.move(el.id, 'a1')).toThrow(ReadOnlyDocError);
    expect(() => {
      lib.elements.delete(el.id);
    }).toThrow(ReadOnlyDocError);

    doc.destroy();
  });

  it(
    'converges two lib peers under concurrent element create/rename/reorder/delete (property, E7)',
    { timeout: 30_000 },
    () => {
      type Op =
        | { readonly peer: 0 | 1; readonly kind: 'create'; readonly name: string }
        | {
            readonly peer: 0 | 1;
            readonly kind: 'rename';
            readonly idx: number;
            readonly name: string;
          }
        | {
            readonly peer: 0 | 1;
            readonly kind: 'move';
            readonly idx: number;
            readonly toFront: boolean;
          }
        | { readonly peer: 0 | 1; readonly kind: 'delete'; readonly idx: number };

      const opArb: fc.Arbitrary<Op> = fc.oneof(
        fc.record({
          peer: fc.constantFrom<0 | 1>(0, 1),
          kind: fc.constant<'create'>('create'),
          name: fc.string({ minLength: 0, maxLength: 12 }),
        }),
        fc.record({
          peer: fc.constantFrom<0 | 1>(0, 1),
          kind: fc.constant<'rename'>('rename'),
          idx: fc.integer({ min: 0, max: 5 }),
          name: fc.string({ minLength: 0, maxLength: 12 }),
        }),
        fc.record({
          peer: fc.constantFrom<0 | 1>(0, 1),
          kind: fc.constant<'move'>('move'),
          idx: fc.integer({ min: 0, max: 5 }),
          toFront: fc.boolean(),
        }),
        fc.record({
          peer: fc.constantFrom<0 | 1>(0, 1),
          kind: fc.constant<'delete'>('delete'),
          idx: fc.integer({ min: 0, max: 5 }),
        }),
      );

      const numRuns = fcRuns(100);
      fc.assert(
        fc.property(
          fc.array(opArb, { minLength: 1, maxLength: 20 }),
          fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 30 }),
          fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 30 }),
          (ops, orderA, orderB) => {
            const docA = new Y.Doc({ guid: 'lib' });
            const docB = new Y.Doc({ guid: 'lib' });
            const { ctx: ctxA } = makeContext({ deviceId: 'dev-a' });
            const { ctx: ctxB } = makeContext({ deviceId: 'dev-b' });
            const libA = libraryOf(docA, ctxA);
            const libB = libraryOf(docB, ctxB);

            const updatesA: Uint8Array[] = [];
            const updatesB: Uint8Array[] = [];
            docA.on('updateV2', (u: Uint8Array, origin: unknown) => {
              if (origin !== REMOTE_ORIGIN) updatesA.push(u);
            });
            docB.on('updateV2', (u: Uint8Array, origin: unknown) => {
              if (origin !== REMOTE_ORIGIN) updatesB.push(u);
            });

            // Seed one shared element so concurrent updates/deletes hit the same id too
            libA.elements.create({
              id: 'shared-1',
              name: 'Shared',
              bounds: { w: 20, h: 20 },
              strokes: [sampleStroke(1)],
            });
            Y.applyUpdateV2(docB, Y.encodeStateAsUpdateV2(docA), REMOTE_ORIGIN);
            updatesA.length = 0;

            for (const op of ops) {
              const lib = op.peer === 0 ? libA : libB;
              const list = lib.elements.list();
              if (op.kind === 'create') {
                lib.elements.create({
                  name: op.name,
                  bounds: { w: 30, h: 20 },
                  strokes: [sampleStroke(op.peer + 2)],
                });
              } else if (list.length > 0) {
                const target = list[op.idx % list.length];
                const first = list[0];
                const last = list[list.length - 1];
                if (target === undefined || first === undefined || last === undefined) {
                  continue;
                }
                if (op.kind === 'rename') {
                  lib.elements.update(target.id, { name: op.name });
                } else if (op.kind === 'move') {
                  const nextOrder = op.toFront
                    ? orderBetween(null, first.order)
                    : orderBetween(last.order, null);
                  lib.elements.move(target.id, nextOrder);
                } else {
                  lib.elements.delete(target.id);
                }
              }
            }

            // Deliver a random permutation with duplicates, plus every update at least once (Nit 9)
            if (updatesA.length > 0) {
              for (const k of orderA) {
                const u = updatesA[k % updatesA.length];
                if (u) Y.applyUpdateV2(docB, u, REMOTE_ORIGIN);
              }
              for (const u of updatesA) Y.applyUpdateV2(docB, u, REMOTE_ORIGIN);
            }
            if (updatesB.length > 0) {
              for (const k of orderB) {
                const u = updatesB[k % updatesB.length];
                if (u) Y.applyUpdateV2(docA, u, REMOTE_ORIGIN);
              }
              for (const u of updatesB) Y.applyUpdateV2(docA, u, REMOTE_ORIGIN);
            }

            expect(libA.elements.list()).toEqual(libB.elements.list());

            docA.destroy();
            docB.destroy();
          },
        ),
        { numRuns },
      );
    },
  );
});
// endregion B3e

// region B4
describe('NotebookAccessor.setDefaults (B4 ruling 4)', () => {
  it('merges patch over readDefaults, validates inputs, enforces read-only, passes origin, and notifies observers once', () => {
    const doc = new Y.Doc({ guid: 'nb:defaults-test' });
    const { ctx } = makeContext({ deviceId: 'dev-defaults' });
    const nb = notebookOf(doc, ctx);
    nb.ensureMeta({ notebookId: 'defaults-test' }, LOCAL_ORIGIN);

    const txOrigins: unknown[] = [];
    doc.on('afterTransaction', (tx) => {
      txOrigins.push(tx.origin);
    });
    let observerCalls = 0;
    nb.observe(() => {
      observerCalls += 1;
    });

    const updated = nb.setDefaults({ template: { kind: 'grid' }, paper: 'ivory' }, 'system');
    expect(updated).toEqual({
      size: DEFAULT_PAGE_SIZE,
      template: { kind: 'grid' },
      paper: 'ivory',
    });
    expect(nb.meta()?.defaults).toEqual(updated);
    expect(observerCalls).toBe(1);
    expect(txOrigins).toEqual(['system']);

    // Partial size update preserves template and paper
    const resized = nb.setDefaults({ size: { w: 400, h: 600 } }, LOCAL_ORIGIN);
    expect(resized).toEqual({
      size: { w: 400, h: 600 },
      template: { kind: 'grid' },
      paper: 'ivory',
    });

    // Validation errors
    expect(() => nb.setDefaults({ size: { w: 0, h: 600 } })).toThrow(RangeError);
    expect(() => nb.setDefaults({ size: { w: Number.NaN, h: 600 } })).toThrow(RangeError);
    expect(() => nb.setDefaults({ paper: '   ' })).toThrow(RangeError);

    // Read-only refusal
    const { ctx: roCtx } = makeContext({
      deviceId: 'dev-ro',
      readOnlyIds: new Set(['nb:defaults-test']),
    });
    const roNb = notebookOf(doc, roCtx);
    expect(() => roNb.setDefaults({ paper: 'white' })).toThrow(/read-only/i);

    doc.destroy();
  });
});
// endregion B4
