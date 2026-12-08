import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { canMoveFolder, type FolderRecord, type NotebookEntry } from '@/model';
import { COVERS, readCover } from './covers';
import {
  breadcrumbs,
  compareNotebooks,
  folderRows,
  projectFolders,
  type LibrarySort,
} from './projection';

const hlc = { ms: 1, counter: 0, device: 'd' } as unknown as NotebookEntry['createdAt'];

function folder(id: string, parent: string | null, order = id): FolderRecord {
  return { id, name: id, parent, order, createdAt: hlc };
}

function notebook(id: string, over: Partial<NotebookEntry> = {}): NotebookEntry {
  return {
    id,
    title: id,
    folder: null,
    order: id,
    cover: null,
    starred: false,
    tags: [],
    createdAt: { ...hlc, ms: 1000 },
    pageCount: 1,
    modified: {},
    lastModifiedMs: null,
    ...over,
  };
}

describe('LIB-1 folder projection', () => {
  it('breadcrumbs follow ≥ 5 nested levels from the root', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i, all) =>
      folder(id, i === 0 ? null : (all[i - 1] ?? null)),
    );
    const tree = projectFolders(rows);
    expect(breadcrumbs(tree, 'f').map((entry) => entry.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(folderRows(tree).map((row) => row.level)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(folderRows(tree, new Set(['c'])).map((row) => row.folder.id)).toEqual(['a', 'b', 'c']);
  });

  it('property: arbitrary (including cyclic or dangling) parent graphs project to finite trees', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.constantFrom(...ids, 'missing'), { nil: null }), {
          minLength: 1,
          maxLength: ids.length,
        }),
        (parents) => {
          const folders = parents.map((parent, i) => folder(ids[i] ?? 'x', parent));
          const tree = projectFolders(folders);
          const rows = folderRows(tree);
          // Every folder appears exactly once and every breadcrumb trail terminates.
          expect(new Set(rows.map((row) => row.folder.id)).size).toBe(folders.length);
          for (const entry of folders) {
            const trail = breadcrumbs(tree, entry.id);
            expect(trail.length).toBeLessThanOrEqual(folders.length);
            expect(trail[trail.length - 1]?.id).toBe(entry.id);
          }
        },
      ),
    );
  });

  it('property: two replicas holding the same folders project identical trees (LIB-1 convergence)', () => {
    fc.assert(
      fc.property(fc.array(fc.nat(5), { minLength: 1, maxLength: 6 }), (parents) => {
        const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
        const folders = parents.map((p, i) =>
          folder(ids[i] ?? 'x', p === i ? null : (ids[p] ?? null)),
        );
        const forward = folderRows(projectFolders(folders)).map((row) => [
          row.folder.id,
          row.level,
        ]);
        const reversed = folderRows(projectFolders([...folders].reverse())).map((row) => [
          row.folder.id,
          row.level,
        ]);
        expect(reversed).toEqual(forward);
      }),
    );
  });

  it('canMoveFolder rejects moving a folder into itself or a descendant', () => {
    const folders = [folder('a', null), folder('b', 'a'), folder('c', 'b')];
    expect(canMoveFolder(folders, 'a', 'a')).toBe(false);
    expect(canMoveFolder(folders, 'a', 'c')).toBe(false);
    expect(canMoveFolder(folders, 'c', 'a')).toBe(true);
    expect(canMoveFolder(folders, 'c', null)).toBe(true);
  });
});

describe('LIB-2 deterministic sort', () => {
  const sorts: LibrarySort[] = (['edited', 'created', 'title'] as const).flatMap((by) =>
    (['asc', 'desc'] as const).map((dir) => ({ by, dir })),
  );

  it('Last edited falls back to created and Title uses natural, case-insensitive order', () => {
    const a = notebook('a', { title: 'Note 10', lastModifiedMs: 5 });
    const b = notebook('b', { title: 'note 2', createdAt: { ...hlc, ms: 9 } });
    expect(compareNotebooks(a, b, { by: 'title', dir: 'asc' })).toBeGreaterThan(0);
    expect(compareNotebooks(a, b, { by: 'edited', dir: 'desc' })).toBeGreaterThan(0);
    expect(compareNotebooks(a, b, { by: 'created', dir: 'asc' })).toBeGreaterThan(0);
  });

  it('property: compareNotebooks is a strict weak ordering in every mode', () => {
    const entry = fc.record({
      id: fc.constantFrom('a', 'b', 'c', 'd'),
      title: fc.constantFrom('x', 'X', 'y2', 'y10', ''),
      ms: fc.nat(3),
      modified: fc.option(fc.nat(3), { nil: null }),
    });
    fc.assert(
      fc.property(fc.array(entry, { minLength: 1, maxLength: 8 }), (raw) => {
        const list = raw.map((r, i) =>
          notebook(r.id + String(i), {
            title: r.title,
            order: r.id,
            createdAt: { ...hlc, ms: r.ms },
            lastModifiedMs: r.modified,
          }),
        );
        for (const sort of sorts) {
          for (const x of list) {
            expect(compareNotebooks(x, x, sort)).toBe(0);
            for (const y of list) {
              expect(Math.sign(compareNotebooks(x, y, sort))).toBe(
                -Math.sign(compareNotebooks(y, x, sort)) || 0,
              );
              for (const z of list) {
                if (compareNotebooks(x, y, sort) < 0 && compareNotebooks(y, z, sort) < 0) {
                  expect(compareNotebooks(x, z, sort)).toBeLessThan(0);
                }
              }
            }
          }
        }
      }),
    );
  });
});

describe('R7 covers', () => {
  it('maps each palette id and reads unknown values as page1', () => {
    for (const id of Object.keys(COVERS)) {
      expect(readCover({ kind: 'palette', id })).toEqual({ kind: 'palette', id });
    }
    for (const value of [
      null,
      'x',
      { kind: 'palette', id: 'nope' },
      { kind: 'palette' },
      { kind: 'other' },
      7,
    ]) {
      expect(readCover(value)).toEqual({ kind: 'page1' });
    }
  });
});
