import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createIdFactory } from '@/lib/ids';
import { createFakeClock, installUnhandledRejectionGuard } from '@/test/data';
import {
  createHlc,
  createOriginRegistry,
  deepCloneYValue,
  isPurgeValid,
  isTrashed,
  isTrashExpired,
  isVoidMarker,
  libraryOf,
  type ModelContext,
  notebookOf,
  pageOf,
  PREFS_KEYS,
  prefsOf,
  runMigrations,
} from './index';
import { deepEqualValue, setMapFieldIfChanged } from './yHelpers';

installUnhandledRejectionGuard();

function makeCtx(): { ctx: ModelContext; clock: ReturnType<typeof createFakeClock> } {
  const clock = createFakeClock(200_000, 0);
  const hlc = createHlc({ clock });
  const ctx: ModelContext = {
    origins: createOriginRegistry(),
    hlc,
    clock,
    ids: createIdFactory(),
    deviceId: 'cov-dev',
    isReadOnly: () => false,
  };
  return { ctx, clock };
}

describe('model edge cases and full API surface coverage', () => {
  it('handles null/undefined trash predicates, missing migration steps, and deepEqualValue / deepCloneYValue branches', () => {
    expect(isPurgeValid(null)).toBe(false);
    expect(isPurgeValid(undefined)).toBe(false);
    expect(isVoidMarker(null)).toBe(false);
    expect(isTrashed(null)).toBe(false);
    expect(isTrashExpired(null, 1_000)).toBe(false);
    expect(isTrashExpired({ deletedAt: { ms: 10, counter: 0 } }, Number.NaN)).toBe(false);

    // Missing migration step throws clearly
    const doc = new Y.Doc({ guid: 'lib' });
    doc.getMap('meta').set('schema', 1);
    expect(() =>
      runMigrations(doc, 'lib', {
        lib: { targetSchema: 3, steps: { 1: () => undefined } },
      }),
    ).toThrow(/Missing migration step/);
    doc.destroy();

    // deepEqualValue across Uint8Array, Array, and PlainObject
    expect(deepEqualValue(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(deepEqualValue(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(deepEqualValue(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
    expect(deepEqualValue([1, { a: 2 }], [1, { a: 2 }])).toBe(true);
    expect(deepEqualValue([1], [1, 2])).toBe(false);
    expect(deepEqualValue([1, 2], [1, 3])).toBe(false);
    expect(deepEqualValue({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(deepEqualValue({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false);
    expect(deepEqualValue({ a: 1, b: 2 }, { a: 1, b: 9 })).toBe(false);

    // setMapFieldIfChanged on attached vs unattached Y.Map
    const detached = new Y.Map<unknown>();
    expect(setMapFieldIfChanged(detached, 'missing', undefined)).toBe(false);
    expect(setMapFieldIfChanged(detached, 'k', 'v')).toBe(true);

    const host = new Y.Doc();
    const attached = host.getMap<unknown>('m');
    expect(setMapFieldIfChanged(attached, 'absent', undefined)).toBe(false);
    expect(setMapFieldIfChanged(attached, 'k', 'v1')).toBe(true);
    expect(setMapFieldIfChanged(attached, 'k', 'v1')).toBe(false);
    expect(setMapFieldIfChanged(attached, 'k', undefined)).toBe(true);

    // deepCloneYValue on Y.XmlFragment + Y.XmlElement + Y.XmlText + Y.Array + plain containers
    const srcFrag = new Y.XmlFragment();
    const dstFragHolder = host.getMap<unknown>('xml');
    dstFragHolder.set('frag', srcFrag);
    const para = new Y.XmlElement('paragraph');
    para.setAttribute('align', 'center');
    const txt = new Y.XmlText('Rich note');
    para.insert(0, [txt]);
    srcFrag.insert(0, [para]);

    const yArr = new Y.Array<unknown>();
    dstFragHolder.set('arr', yArr);
    yArr.push([{ nested: [1, new Uint8Array([9])] }]);

    const clonedFrag = deepCloneYValue(srcFrag);
    const clonedArr = deepCloneYValue(yArr);
    expect(clonedFrag).toBeInstanceOf(Y.XmlFragment);
    expect(clonedArr).toBeInstanceOf(Y.Array);
    dstFragHolder.set('clonedFrag', clonedFrag);
    dstFragHolder.set('clonedArr', clonedArr);
    const firstChild = (clonedFrag as Y.XmlFragment).get(0);
    expect(firstChild instanceof Y.XmlElement ? firstChild.getAttribute('align') : null).toBe(
      'center',
    );
    host.destroy();
  });

  it('exercises remaining libraryOf, notebookOf, pageOf, and prefsOf methods and branches', () => {
    const { ctx, clock } = makeCtx();

    // 1. libraryOf full method coverage
    const libDoc = new Y.Doc({ guid: 'lib' });
    const lib = libraryOf(libDoc, ctx);
    lib.folders.create({ id: 'f-root', name: 'Root' });
    lib.folders.create({ id: 'f-sub', name: 'Sub' });
    lib.folders.move('f-sub', 'f-root');
    lib.folders.update('f-sub', { order: 'b0', color: '#112233' });
    lib.folders.update('f-sub', { color: undefined });
    expect(lib.folders.update('non-existent', { name: 'x' })).toBeNull();
    expect(lib.folders.move('non-existent', null)).toBeNull();

    lib.trash({ kind: 'folder', id: 'f-sub' });
    lib.markPurged({ kind: 'folder', id: 'f-sub' });
    expect(isPurgeValid(lib.folders.get('f-sub'))).toBe(true);
    lib.restore({ kind: 'folder', id: 'f-sub' });
    expect(isVoidMarker(lib.folders.get('f-sub'))).toBe(true);
    lib.clearVoidMarker({ kind: 'folder', id: 'f-sub' });
    expect(isVoidMarker(lib.folders.get('f-sub'))).toBe(false);

    const tagA = lib.tags.create({ id: 'tA', name: 'A' });
    const tagB = lib.tags.create({ id: 'tB', name: 'B' });
    lib.tags.move(tagA.id, 'z0');
    expect(lib.tags.update('missing-tag', { name: 'x' })).toBeNull();

    lib.notebooks.create({ id: 'n-full', title: 'Initial', folder: 'f-root' });
    lib.notebooks.update('n-full', {
      folder: null,
      order: 'c0',
      cover: { kind: 'solid', color: '#9373D1' },
      starred: true,
      pageCount: 12,
      recoveredFrom: 'old-n',
    });
    lib.notebooks.move('n-full', 'f-root');
    lib.notebooks.addTag('n-full', tagA.id);
    lib.notebooks.setTags('n-full', [tagB.id]);
    expect(lib.notebooks.list({ folderId: 'f-root', tagId: tagB.id })).toHaveLength(1);
    expect(lib.notebooks.list({ folderId: 'other-folder' })).toHaveLength(0);
    expect(lib.notebooks.list({ tagId: 'other-tag' })).toHaveLength(0);
    lib.notebooks.removeTag('n-full', tagB.id);
    expect(lib.notebooks.get('n-full')?.tags).toEqual([]);
    libDoc.destroy();

    // 2. notebookOf full method coverage
    const nbDoc = new Y.Doc({ guid: 'nb:nb1' });
    const nb = notebookOf(nbDoc, ctx);
    nb.ensureMeta({ notebookId: 'nb1' });
    nb.pages.create({ id: 'pg-a', bookmarked: false });
    nb.pages.update('pg-a', {
      order: 'b1',
      size: { w: 600, h: 800 },
      template: { kind: 'grid' },
      paper: 'dark',
      pdf: { blob: '1'.repeat(64), pageIndex: 2, rotation: 180 },
      bookmarked: true,
    });
    nb.pages.move('pg-a', 'c1');
    nb.pages.update('pg-a', { pdf: undefined });
    expect(nb.pages.get('pg-a')?.pdf).toBeUndefined();
    expect(nb.pages.update('missing-pg', { paper: 'white' })).toBeNull();

    nb.pages.trash('pg-a');
    nb.pages.markPurged('pg-a');
    expect(isPurgeValid(nb.pages.get('pg-a'))).toBe(true);
    nb.pages.restore('pg-a');
    expect(isVoidMarker(nb.pages.get('pg-a'))).toBe(true);
    nb.pages.clearVoidMarker('pg-a');
    expect(isVoidMarker(nb.pages.get('pg-a'))).toBe(false);

    // Plain-object asset fallback + clearUnref + deleteAsset
    nbDoc.getMap('assets').set('plain-sha', { kind: 'pdf', mime: 'application/pdf', bytes: 50 });
    expect(nb.asset('plain-sha')?.bytes).toBe(50);
    nb.markUnref('plain-sha', 12345);
    expect(nb.asset('plain-sha')?.unrefAt).toBe(12345);
    nb.clearUnref('plain-sha');
    expect(nb.asset('plain-sha')?.unrefAt).toBeUndefined();
    nb.deleteAsset('plain-sha');
    expect(nb.asset('plain-sha')).toBeNull();

    const rec = nb.recordings.create({ id: 'r1', title: 'R1' });
    clock.advance(10);
    nb.recordings.trash(rec.id);
    nb.recordings.markPurged(rec.id);
    nb.recordings.restore(rec.id);
    expect(isVoidMarker(nb.recordings.get(rec.id))).toBe(true);
    nb.recordings.clearVoidMarker(rec.id);
    expect(isVoidMarker(nb.recordings.get(rec.id))).toBe(false);
    nbDoc.destroy();

    // 3. pageOf full method coverage
    const pgDoc = new Y.Doc({ guid: 'pg:p1' });
    const pg = pageOf(pgDoc, ctx);
    const pgChanges: unknown[] = [];
    const unsubPg = pg.observe((c) => {
      pgChanges.push(c);
    });
    pg.ensureMeta({ notebookId: 'nb1' });
    pg.setStroke('s1', new Uint8Array([1, 2, 3]));
    pg.setStroke('s1', new Uint8Array([1, 2, 3])); // identical bytes -> no-op
    pg.setStroke('s1', new Uint8Array([1, 2, 4])); // modified bytes
    pg.deleteStroke('s1');
    pg.deleteStroke('s1'); // already deleted -> no-op

    pg.createItem({
      id: 'img1',
      kind: 'image',
      frame: { x: 0, y: 0, w: 50, h: 50, rot: 0 },
      blob: '2'.repeat(64),
      px: { w: 100, h: 100 },
      mime: 'image/png',
      alt: 'diagram',
    });
    pg.updateItem('img1', {
      z: 'd0',
      px: { w: 200, h: 200 },
      mime: 'image/jpeg',
      alt: undefined,
      style: { bold: true },
      autoWidth: true,
      extra: { customTag: 'ok' },
    });
    pg.markEdited('img1');
    expect(pg.updateItem('missing-item', { z: 'a0' })).toBeNull();
    expect(pgChanges.length).toBeGreaterThan(0);
    unsubPg();
    pgDoc.destroy();

    // 4. prefsOf bulk `set()`, `deletePaletteColor`, and `reset()` across all PREFS_KEYS
    const prDoc = new Y.Doc({ guid: 'prefs' });
    const pr = prefsOf(prDoc, ctx);
    pr.set('gestures', { 'touch.tap2': 'tool.lasso', 'snap.enabled': false });
    pr.set('gestures', 'not-an-object'); // ignored safely
    expect(pr.get('gestures')['snap.enabled']).toBe(false);

    pr.set('presets', {
      p1: { tool: 'pen', order: 'a0' },
      p2: { tool: 'highlighter', order: 'a1' },
    });
    pr.set('presets', { p2: { tool: 'highlighter', order: 'a1' } }); // prunes p1!
    pr.set('presets', null);
    expect(pr.get('presets').map((p) => p.id)).toEqual(['p2']);

    pr.set('palette', {
      c1: { hex: '#112233', order: 'a0' },
      c2: { hex: '#445566', order: 'a1' },
    });
    pr.set('palette', { c2: { hex: '#445566', order: 'a1' } }); // prunes c1!
    pr.set('palette', null);
    expect(pr.get('palette').map((c) => c.id)).toEqual(['c2']);
    pr.deletePaletteColor('c2');
    expect(pr.get('palette')).toEqual([]);

    pr.set('pencil', { squeeze: 'palette' });
    pr.set('defaults', { paper: 'ivory' });
    for (const key of PREFS_KEYS) {
      pr.reset(key);
    }
    expect(pr.get('pencil')).toBeNull();
    expect(pr.get('defaults')).toBeNull();
    prDoc.destroy();
  });
});
