/**
 * Local type shim for `rbush` 4.0.1 (MIT, ships no types), covering only the members the engine uses (B1b item 15).
 * No `@types/rbush` package is added; `spatial/rbush.types.test.ts` checks the shim against the runtime.
 */
declare module 'rbush' {
  export interface BBox {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }

  export default class RBush<T extends BBox = BBox> {
    constructor(maxEntries?: number);
    insert(item: T): this;
    load(items: readonly T[]): this;
    remove(item: T, equals?: (a: T, b: T) => boolean): this;
    search(bbox: BBox): T[];
    collides(bbox: BBox): boolean;
    all(): T[];
    clear(): this;
  }
}
