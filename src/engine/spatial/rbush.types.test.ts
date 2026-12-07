import RBush, { type BBox } from 'rbush';
import { describe, expect, expectTypeOf, it } from 'vitest';

interface Entry extends BBox {
  readonly id: string;
}

function entry(id: string, x: number, y: number, s = 10): Entry {
  return { id, minX: x, minY: y, maxX: x + s, maxY: y + s };
}

describe('rbush.d.ts shim', () => {
  it('matches the runtime members the engine uses', () => {
    const tree = new RBush<Entry>(9);
    const a = entry('a', 0, 0);
    const b = entry('b', 100, 100);
    expect(tree.insert(a)).toBe(tree);
    expect(tree.load([b, entry('c', 200, 200)])).toBe(tree);
    expect(tree.all()).toHaveLength(3);
    expect(
      tree
        .search({ minX: 5, minY: 5, maxX: 105, maxY: 105 })
        .map((e) => e.id)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(tree.collides({ minX: 50, minY: 50, maxX: 60, maxY: 60 })).toBe(false);
    expect(tree.collides({ minX: 0, minY: 0, maxX: 1, maxY: 1 })).toBe(true);
    expect(tree.remove(entry('b', 100, 100), (x, y) => x.id === y.id)).toBe(tree);
    expect(
      tree
        .all()
        .map((e) => e.id)
        .sort(),
    ).toEqual(['a', 'c']);
    tree.remove(a);
    expect(tree.all().map((e) => e.id)).toEqual(['c']);
    expect(tree.clear()).toBe(tree);
    expect(tree.all()).toEqual([]);
  });

  it('is typed for the members used', () => {
    expectTypeOf<RBush<Entry>['search']>().returns.toEqualTypeOf<Entry[]>();
    expectTypeOf<RBush<Entry>['all']>().returns.toEqualTypeOf<Entry[]>();
    expectTypeOf<RBush<Entry>['collides']>().returns.toEqualTypeOf<boolean>();
    expectTypeOf<RBush<Entry>['insert']>().parameter(0).toEqualTypeOf<Entry>();
    expectTypeOf<RBush<Entry>['insert']>().returns.toEqualTypeOf<RBush<Entry>>();
    expectTypeOf<BBox>().toEqualTypeOf<{
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
    }>();
  });
});
