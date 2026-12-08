import { describe, expect, it, vi } from 'vitest';
import type { Engine, ItemEnv, TileView } from '@/engine';
import type { ItemRecord } from '@/model';
import type { Task } from '@/lib/scheduler';
import { createFakeClock } from '@/test/data';
import { createFakeBridge } from '@/platform/testing';
import { createFakeCodec } from './__fixtures__/images';
import { createImageKind } from './itemKind';
import { createImagesRuntime } from './runtime';
import { createImagesState, imagesStateOf, bindImages, imagesControllerOfRaw } from './state';

type ImageRecord = Extract<ItemRecord, { kind: 'image' }>;

function item(over: Partial<ImageRecord> = {}): ImageRecord {
  return {
    id: 'i1',
    kind: 'image',
    frame: { x: 10, y: 20, w: 200, h: 100, rot: 0 },
    z: 'a',
    blob: 'sha',
    crop: null,
    px: { w: 800, h: 400 },
    mime: 'image/jpeg',
    createdAt: { wall: 0, logical: 0, node: 'n' },
    edits: [],
    ...over,
  } as unknown as ImageRecord;
}

function setup(
  opts: { blob?: Blob | null; requestBlob?: (sha: string) => void | Promise<void> } = {},
) {
  const clock = createFakeClock();
  const blobs = new Map<string, Blob>();
  if (opts.blob !== null) blobs.set('sha', opts.blob ?? new Blob(['abcdef']));
  const queue: Task[] = [];
  const bridge = createFakeBridge();
  const runtime = createImagesRuntime({
    items: {} as never,
    extensions: {} as never,
    store: {} as never,
    docStore: {} as never,
    model: {} as never,
    blobStore: { get: (s: string) => Promise.resolve(blobs.get(s) ?? null) } as never,
    scheduler: {
      inContact: false,
      enqueue: (task: Task) => {
        queue.push(task);
        return Promise.resolve();
      },
    } as never,
    clock,
    bridge,
    codec: createFakeCodec({ size: () => ({ width: 800, height: 400 }) }),
    ...(opts.requestBlob === undefined ? {} : { requestBlob: opts.requestBlob }),
  });
  const kind = createImageKind(runtime, { get: (s) => Promise.resolve(blobs.get(s) ?? null) });
  const calls: { op: string; args: unknown[] }[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_t, prop: string) =>
        (...args: unknown[]) => {
          calls.push({ op: prop, args });
        },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  const engine = {} as Engine;
  const env = { engine, tone: () => 'light' } as unknown as ItemEnv;
  const tile = {} as TileView;
  const flush = async (): Promise<void> => {
    for (const task of queue.splice(0)) task.run({ timeRemaining: () => 10 });
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  };
  const render = (rec: ImageRecord) => kind.render?.(ctx, rec, tile, env);
  return { runtime, kind, calls, env, engine, clock, flush, render, bridge, blobs };
}

describe('image item kind: render', () => {
  it('is pending while the bitmap loads, then draws only the cropped sub-rectangle', async () => {
    const s = setup();
    const rec = item({ crop: { x: 0.25, y: 0.5, w: 0.5, h: 0.25 } });
    expect(s.render(rec)).toBe('pending');
    await s.flush();
    expect(s.render(rec)).toBe('done');
    const draw = s.calls.find((c) => c.op === 'drawImage');
    expect(draw?.args.slice(1)).toEqual([200, 200, 400, 100, -100, -50, 200, 100]);
  });

  it('draws a placeholder for a missing blob and the message only after the flash window', async () => {
    const s = setup({ blob: null });
    const rec = item();
    s.render(rec);
    await s.flush();
    expect(s.render(rec)).toBe('pending');
    expect(s.calls.some((c) => c.op === 'fillText')).toBe(false);
    s.clock.advance(300);
    expect(s.render(rec)).toBe('done');
    expect(s.calls.find((c) => c.op === 'fillText')?.args[0]).toBe('Available when online');
  });

  it('shows Downloading… while a request is in flight', async () => {
    const s = setup({ blob: null, requestBlob: () => new Promise<void>(() => undefined) });
    const rec = item();
    s.render(rec);
    await s.flush();
    s.clock.advance(300);
    s.render(rec);
    expect(s.calls.find((c) => c.op === 'fillText')?.args[0]).toBe('Downloading…');
  });

  it('draws a plain placeholder when decoding failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const s = setup({ blob: new Blob(['x']) });
    const failing = createImagesRuntime({
      items: {} as never,
      extensions: {} as never,
      store: {} as never,
      docStore: {} as never,
      model: {} as never,
      blobStore: { get: () => Promise.resolve(new Blob(['x'])) },
      scheduler: {
        inContact: false,
        enqueue: (task: Task) => (task.run({ timeRemaining: () => 1 }), Promise.resolve()),
      },
      clock: createFakeClock(),
      bridge: createFakeBridge(),
      codec: createFakeCodec({ failDecode: () => true }),
    } as never);
    const kind = createImageKind(failing, { get: () => Promise.resolve(null) });
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, p: string) => () => calls.push(p), set: () => true });
    const env = { engine: {}, tone: () => 'dark' } as unknown as ItemEnv;
    kind.render?.(ctx as never, item(), {} as TileView, env);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    expect(kind.render?.(ctx as never, item(), {} as TileView, env)).toBe('done');
    expect(calls).toContain('fillRect');
    expect(calls).not.toContain('fillText');
    expect(s).toBeDefined();
  });

  it('skips the tile render of the image being cropped', () => {
    const s = setup();
    s.runtime.hosts.set(s.engine, { croppingItemId: () => 'i1', handleTap: () => false });
    expect(s.render(item())).toBe('done');
    expect(s.calls).toHaveLength(0);
  });

  it('onTap defers to the host and is false without one', () => {
    const s = setup();
    expect(s.kind.onTap?.(item(), { x: 1, y: 1 }, {} as never, s.env)).toBe(false);
    const handleTap = vi.fn(() => true);
    s.runtime.hosts.set(s.engine, { croppingItemId: () => null, handleTap });
    expect(s.kind.onTap?.(item(), { x: 1, y: 2 }, {} as never, s.env)).toBe(true);
    expect(handleTap).toHaveBeenCalledWith('i1', { x: 1, y: 2 });
  });
});

describe('image item kind: geometry and export', () => {
  it('bounds, hit test and transform delegate to the frame math', () => {
    const s = setup();
    const rec = item();
    expect(s.kind.bounds(rec)).toMatchObject({ x: 10, y: 20, w: 200, h: 100 });
    expect(s.kind.hitTest(rec, { x: 100, y: 60 }, 0)).toBe(true);
    expect(s.kind.hitTest(rec, { x: 400, y: 60 }, 0)).toBe(false);
    const patch = s.kind.transform(rec, [1, 0, 0, 1, 5, 5]);
    expect(patch.frame).toMatchObject({ x: 15, y: 25 });
  });

  it('exportPart carries the hash, mime, frame and crop', async () => {
    const s = setup();
    const crop = { x: 0, y: 0, w: 0.5, h: 0.5 };
    const part = await s.kind.exportPart(item({ crop, mime: 'image/png' }), {} as never);
    expect(part).toMatchObject({ kind: 'image', sha256: 'sha', mime: 'image/png', crop });
    const jpeg = await s.kind.exportPart(item({ mime: 'image/webp' }), {} as never);
    expect(jpeg).toMatchObject({ mime: 'image/jpeg' });
  });
});

describe('image item kind: prepareClone (B6-fix ruling 4)', () => {
  const register = () => vi.fn();

  it('keeps an already registered size when the blob is missing on this device', async () => {
    const s = setup({ blob: null });
    s.runtime.assetLookups.add((sha) => (sha === 'sha' ? 245000 : null));
    const registerAsset = register();
    await s.kind.prepareClone?.(item(), { notebookId: 'nb', registerAsset, payload: undefined });
    expect(registerAsset).toHaveBeenCalledWith(
      expect.objectContaining({ sha256: 'sha', bytes: 245000 }),
    );
  });

  it('never lowers a registered size with a smaller local blob', async () => {
    const s = setup({ blob: new Blob(['abc']) });
    s.runtime.assetLookups.add(() => 245000);
    const registerAsset = register();
    await s.kind.prepareClone?.(item(), { notebookId: 'nb', registerAsset, payload: undefined });
    expect(registerAsset).toHaveBeenCalledWith(expect.objectContaining({ bytes: 245000 }));
  });

  it('raises the size when the local blob is larger', async () => {
    const s = setup({ blob: new Blob(['x'.repeat(500)]) });
    s.runtime.assetLookups.add(() => 100);
    const registerAsset = register();
    await s.kind.prepareClone?.(item(), { notebookId: 'nb', registerAsset, payload: undefined });
    expect(registerAsset).toHaveBeenCalledWith(expect.objectContaining({ bytes: 500 }));
  });

  it('into another notebook, a missing blob carries the captured size', async () => {
    const s = setup({ blob: null });
    const registerAsset = register();
    await s.kind.prepareClone?.(item(), {
      notebookId: 'other',
      registerAsset,
      payload: { bytes: 245000 },
    });
    expect(registerAsset).toHaveBeenCalledWith(expect.objectContaining({ bytes: 245000 }));
  });

  it('capture reports the registered size; without one there is no payload', () => {
    const s = setup();
    expect(s.kind.capture?.(item(), {} as never)).toBeUndefined();
    s.runtime.assetLookups.add((sha) => (sha === 'sha' ? 77 : null));
    expect(s.kind.capture?.(item(), {} as never)).toEqual({ bytes: 77 });
  });

  it('forwards unknownFields as extra and never passes z (the paste assigns it)', async () => {
    const s = setup();
    const input = await s.kind.prepareClone?.(item({ unknownFields: { future: 1 }, alt: 'cat' }), {
      notebookId: 'nb',
      registerAsset: register(),
      payload: undefined,
    });
    expect(input).toMatchObject({ kind: 'image', blob: 'sha', alt: 'cat', extra: { future: 1 } });
    expect(input).not.toHaveProperty('z');
    const plain = await s.kind.prepareClone?.(item(), {
      notebookId: 'nb',
      registerAsset: register(),
      payload: undefined,
    });
    expect(plain).not.toHaveProperty('extra');
    expect(plain).not.toHaveProperty('alt');
  });
});

describe('images runtime', () => {
  it('missingMessage names the device that has not uploaded yet, else asks for a connection', () => {
    const s = setup();
    expect(s.runtime.missingMessage({ reason: 'notUploadedYet', device: 'Kav iPad' })).toBe(
      'Not uploaded yet from Kav iPad',
    );
    expect(s.runtime.missingMessage({ reason: 'notUploadedYet', device: null })).toBe(
      'Available when online',
    );
    expect(s.runtime.missingMessage({ reason: 'offline', device: null })).toBe(
      'Available when online',
    );
    expect(s.runtime.missingMessage(null)).toBe('Available when online');
  });

  it('retries missing blobs when the device comes online and notifies on change', async () => {
    const request = vi.fn(() => new Promise<void>(() => undefined));
    const s = setup({ blob: null, requestBlob: request });
    const seen: string[] = [];
    const off = s.runtime.onChange((sha) => seen.push(sha));
    s.runtime.cache.lookup('sha');
    await s.flush();
    expect(seen).toContain('sha');
    s.bridge.emitOnline(false);
    s.bridge.emitOnline(true);
    off();
    s.runtime.destroy();
  });
});

describe('images state', () => {
  it('notifies once per change, ignores no-ops, and binds per engine', () => {
    const onChange = vi.fn();
    const state = createImagesState(onChange);
    const cb = vi.fn();
    const off = state.subscribe(cb);
    state.set({ revision: 1 });
    state.set({ revision: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    state.set({ revision: 2 });
    expect(cb).toHaveBeenCalledTimes(1);
    const engine = {} as Engine;
    const unbind = bindImages(engine, state, { tag: 'c' });
    expect(imagesStateOf(engine)).toBe(state);
    expect(imagesControllerOfRaw<{ tag: string }>(engine)).toEqual({ tag: 'c' });
    unbind();
    expect(imagesStateOf(engine)).toBeNull();
    expect(imagesControllerOfRaw(engine)).toBeNull();
  });
});
