import { describe, expect, it, vi } from 'vitest';
import {
  createCanvasPool,
  MAX_CANVAS_SIDE_PX,
  POOL_CAP_BYTES,
  type PoolCanvasElement,
} from './pool';

interface FakeCanvas extends PoolCanvasElement {
  readonly serial: number;
}

function fakeCanvasFactory() {
  let serial = 0;
  const made: FakeCanvas[] = [];
  const create = (): FakeCanvas => {
    const c: FakeCanvas = {
      serial: serial++,
      width: 300,
      height: 150,
      getContext: () => ({}) as CanvasRenderingContext2D,
    };
    made.push(c);
    return c;
  };
  return { create, made };
}

describe('createCanvasPool', () => {
  it('defaults to the 250 MB cap and 4096 px sides', () => {
    const pool = createCanvasPool({ createCanvas: fakeCanvasFactory().create });
    expect(pool.capBytes).toBe(POOL_CAP_BYTES);
    expect(POOL_CAP_BYTES).toBe(250 * 1024 * 1024);
    expect(pool.acquire('big', MAX_CANVAS_SIDE_PX + 1, 10)).toBeNull();
    expect(pool.acquire('ok', MAX_CANVAS_SIDE_PX, 10)?.widthPx).toBe(MAX_CANVAS_SIDE_PX);
  });

  it('accounts w × h × 4 and evicts least recently used first', () => {
    const { create } = fakeCanvasFactory();
    const pool = createCanvasPool({ createCanvas: create, capBytes: 3 * 10 * 10 * 4 });
    const evicted: string[] = [];
    pool.onEvict((k) => evicted.push(k));
    const a = pool.acquire('a', 10, 10);
    pool.acquire('b', 10, 10);
    pool.acquire('c', 10, 10);
    expect(pool.bytes).toBe(1200);
    expect(pool.count).toBe(3);
    pool.touch('a');
    pool.acquire('d', 10, 10);
    expect(evicted).toEqual(['b']);
    expect(pool.get('a')).toBe(a);
    expect(pool.get('b')).toBeUndefined();
    expect(pool.bytes).toBe(1200);
  });

  it('returns the same entry for the same size and refuses a request over the cap', () => {
    const pool = createCanvasPool({ createCanvas: fakeCanvasFactory().create, capBytes: 400 });
    const a = pool.acquire('a', 10, 10);
    expect(pool.acquire('a', 10, 10)).toBe(a);
    expect(pool.acquire('huge', 20, 20)).toBeNull();
    expect(pool.get('a')).toBe(a);
  });

  it('shrinks released canvases to 0 × 0 and reuses them', () => {
    const { create, made } = fakeCanvasFactory();
    const pool = createCanvasPool({ createCanvas: create });
    const a = pool.acquire('a', 64, 32);
    expect(a?.canvas.width).toBe(64);
    pool.release('a');
    expect(made[0]?.width).toBe(0);
    expect(made[0]?.height).toBe(0);
    expect(pool.bytes).toBe(0);
    const b = pool.acquire('b', 16, 16);
    expect(b?.canvas).toBe(made[0]);
    expect(made).toHaveLength(1);
  });

  it('closes adopted bitmaps on eviction and releaseAll leaves nothing', () => {
    const pool = createCanvasPool({ createCanvas: fakeCanvasFactory().create, capBytes: 800 });
    const close = vi.fn();
    const bitmap = { width: 10, height: 10, close } as unknown as ImageBitmap;
    expect(pool.adoptBitmap('bmp', bitmap)).toBe(true);
    pool.acquire('a', 10, 10);
    pool.acquire('b', 10, 10);
    expect(close).toHaveBeenCalledTimes(1);
    pool.releaseAll();
    expect(pool.bytes).toBe(0);
    expect(pool.count).toBe(0);
  });

  it('destroy releases every entry, empties the free list and drops the evict listeners', () => {
    const { create, made } = fakeCanvasFactory();
    const pool = createCanvasPool({ createCanvas: create, capBytes: 2 * 10 * 10 * 4 });
    const evicted: string[] = [];
    pool.onEvict((k) => evicted.push(k));
    const close = vi.fn();
    pool.acquire('a', 10, 10);
    pool.release('a');
    pool.acquire('b', 10, 10);
    expect(made).toHaveLength(1);
    expect(pool.adoptBitmap('bmp', { width: 10, height: 10, close })).toBe(true);
    pool.destroy();
    expect(pool.bytes).toBe(0);
    expect(pool.count).toBe(0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(made.map((c) => [c.width, c.height])).toEqual([[0, 0]]);
    // Nothing is kept for reuse: the next canvas is a new one.
    pool.acquire('c', 10, 10);
    expect(made).toHaveLength(2);
    // No listener survives: an LRU eviction after destroy calls nobody.
    pool.acquire('d', 10, 10);
    pool.acquire('e', 10, 10);
    expect(pool.get('c')).toBeUndefined();
    expect(evicted).toEqual([]);
  });

  it('returns null and frees the canvas when no 2d context is available', () => {
    const c: PoolCanvasElement = { width: 0, height: 0, getContext: () => null };
    const pool = createCanvasPool({ createCanvas: () => c });
    expect(pool.acquire('a', 10, 10)).toBeNull();
    expect(c.width).toBe(0);
    expect(pool.bytes).toBe(0);
  });
});
