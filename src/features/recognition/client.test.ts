import { describe, expect, it } from 'vitest';
import type { Unsubscribe } from '@/lib/emitter';
import {
  createRecognitionClient,
  MODEL_DOWNLOAD_BYTES,
  type RecognitionClientDeps,
  type RecognitionRuntimeLoader,
} from './client';
import { MODEL_MANIFEST } from './manifest';
import type { RecognitionRuntime, RecognitionRuntimeDeps } from './runtime';
import type {
  IdleBlockerHost,
  InstalledModel,
  ModelKeyStore,
  RecognitionProgress,
  RecognitionState,
} from './types';

const INSTALLED: InstalledModel = {
  id: MODEL_MANIFEST.id,
  revision: MODEL_MANIFEST.revision,
  bytes: MODEL_MANIFEST.bytes,
  installedAt: 1,
};
const OFF: RecognitionState = { kind: 'off', missing: false };
const READY: RecognitionState = { kind: 'ready', model: INSTALLED };
const LINE = { strokes: [new Uint8Array([1, 2, 3])] };

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function fakeRuntime(initial: RecognitionState) {
  const listeners = new Set<() => void>();
  const calls: string[] = [];
  const box: { state: RecognitionState; progress: RecognitionProgress } = {
    state: initial,
    progress: { done: 1, total: 4 },
  };
  const set = (next: RecognitionState): void => {
    box.state = next;
    for (const listener of [...listeners]) listener();
  };
  const runtime: RecognitionRuntime = {
    state: () => box.state,
    progress: () => box.progress,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    download: () => {
      calls.push('download');
      set({ kind: 'downloading', done: 0, total: MODEL_MANIFEST.bytes });
      return Promise.resolve();
    },
    cancel: () => {
      calls.push('cancel');
    },
    remove: () => {
      calls.push('remove');
      set(OFF);
      return Promise.resolve();
    },
    segment: (strokes) => {
      calls.push(`segment:${String(strokes.length)}`);
      return Promise.resolve([]);
    },
    recognizeLine: (_line, priority) => {
      calls.push(`recognize:${priority ?? 'default'}`);
      return Promise.resolve('text');
    },
    dispose: () => {
      calls.push('dispose');
    },
  };
  return { runtime, calls, set };
}

function createRig(options: { key?: InstalledModel | null; online?: boolean } = {}) {
  const key = { value: options.key ?? null };
  const keyListeners = new Set<() => void>();
  const device: ModelKeyStore = {
    get: () => key.value,
    set: (_key, value) => {
      key.value = value;
      return Promise.resolve();
    },
    subscribe: (_key, listener) => {
      keyListeners.add(listener);
      return () => {
        keyListeners.delete(listener);
      };
    },
  };
  const quiet: { resolve: () => void; signal: AbortSignal | undefined }[] = [];
  const scheduler = {
    inContact: false,
    quiet: (_ms?: number, signal?: AbortSignal): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        quiet.push({ resolve, signal });
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      }),
    subscribe: (): Unsubscribe => () => undefined,
  };
  const blockers = new Map<string, Parameters<IdleBlockerHost['registerBlocker']>[0]>();
  const idle: IdleBlockerHost = {
    registerBlocker: (blocker) => {
      blockers.set(blocker.id, blocker);
      return () => {
        blockers.delete(blocker.id);
      };
    },
  };
  const network = { online: options.online ?? true };
  // The client reads only these deps; the rest go to the (fake) runtime untouched.
  const deps = {
    device,
    scheduler,
    online: () => network.online,
    idle,
  } as unknown as RecognitionClientDeps;
  const fake = fakeRuntime(options.key === undefined || options.key === null ? OFF : READY);
  const loads: { count: number; fail: boolean; gate: Promise<void> | null } = {
    count: 0,
    fail: false,
    gate: null,
  };
  const created: RecognitionRuntimeDeps[] = [];
  const load: RecognitionRuntimeLoader = async () => {
    loads.count += 1;
    if (loads.gate !== null) await loads.gate;
    if (loads.fail) throw new Error('ChunkLoadError');
    return {
      createRecognitionRuntime: (runtimeDeps) => {
        created.push(runtimeDeps);
        return fake.runtime;
      },
    };
  };
  const client = createRecognitionClient(deps, load);
  const notified = { count: 0 };
  client.subscribe(() => {
    notified.count += 1;
  });
  return {
    client,
    deps,
    fake,
    loads,
    created,
    quiet,
    blockers,
    network,
    notified,
    /** Another tab wrote the key. */
    external(value: InstalledModel | null): void {
      key.value = value;
      for (const listener of [...keyListeners]) listener();
    },
    busy: (id: string): boolean => blockers.get(id)?.isBusy() ?? false,
  };
}

describe('recognition client', () => {
  it('keeps the download total in step with the manifest', () => {
    expect(MODEL_DOWNLOAD_BYTES).toBe(MODEL_MANIFEST.bytes);
    expect(createRig().client.downloadBytes).toBe(MODEL_MANIFEST.bytes);
  });

  it('without a model is off and loads nothing until asked', async () => {
    const rig = createRig();
    await tick();
    expect(rig.client.state()).toEqual(OFF);
    expect(rig.quiet).toHaveLength(0);
    await expect(rig.client.recognizeLine(LINE)).resolves.toBeNull();
    rig.client.cancel();
    expect(rig.client.progress()).toEqual({ done: 0, total: 0 });
    expect(rig.loads.count).toBe(0);
  });

  it('with a model reads ready at once and loads the runtime at the first quiet moment', async () => {
    const rig = createRig({ key: INSTALLED });
    expect(rig.client.state()).toEqual(READY);
    expect(rig.quiet).toHaveLength(1);
    await tick();
    expect(rig.loads.count).toBe(0);

    rig.quiet[0]?.resolve();
    await tick();
    expect(rig.loads.count).toBe(1);
    expect(rig.created).toEqual([rig.deps]);
    expect(rig.client.state()).toBe(rig.fake.runtime.state());
    expect(rig.client.progress()).toEqual({ done: 1, total: 4 });
    expect(rig.notified.count).toBe(1);

    rig.fake.set({ kind: 'off', missing: true });
    expect(rig.client.state()).toEqual({ kind: 'off', missing: true });
    expect(rig.notified.count).toBe(2);
  });

  it('requests nothing offline, not even the runtime chunk', async () => {
    const rig = createRig({ online: false });
    await rig.client.download();
    expect(rig.client.state()).toEqual({ kind: 'error', reason: 'offline' });
    expect(rig.notified.count).toBe(1);
    expect(rig.loads.count).toBe(0);
  });

  it('downloads through the runtime and holds the b10.download blocker meanwhile', async () => {
    const rig = createRig();
    const changes = { count: 0 };
    rig.blockers.get('b10.download')?.subscribe(() => {
      changes.count += 1;
    });
    expect(rig.busy('b10.download')).toBe(false);
    await rig.client.download();
    expect(rig.fake.calls).toEqual(['download']);
    expect(rig.client.state()).toMatchObject({ kind: 'downloading' });
    expect(rig.busy('b10.download')).toBe(true);
    rig.client.cancel();
    expect(rig.fake.calls).toEqual(['download', 'cancel']);

    rig.fake.set(READY);
    expect(rig.busy('b10.download')).toBe(false);
    expect(changes.count).toBeGreaterThanOrEqual(2);
  });

  it('reads error failed when the runtime chunk fails to load, rejects a removal it cannot run, and loads it again on the next try', async () => {
    const rig = createRig();
    rig.loads.fail = true;
    await rig.client.download();
    expect(rig.client.state()).toEqual({ kind: 'error', reason: 'failed' });
    await expect(rig.client.segment([])).resolves.toBeNull();
    await expect(rig.client.remove()).rejects.toThrow();

    rig.loads.fail = false;
    await rig.client.download();
    expect(rig.loads.count).toBe(4);
    expect(rig.fake.calls).toEqual(['download']);
  });

  it('forwards recognition, segmentation and removal to the runtime', async () => {
    const rig = createRig({ key: INSTALLED });
    await expect(rig.client.recognizeLine(LINE, 'idle')).resolves.toBe('text');
    await expect(rig.client.segment([{ id: 's', bytes: new Uint8Array(1) }])).resolves.toEqual([]);
    await rig.client.remove();
    expect(rig.fake.calls).toEqual(['recognize:idle', 'segment:1', 'remove']);
    expect(rig.loads.count).toBe(1);
    await expect(rig.client.recognizeLine(LINE)).resolves.toBeNull();
  });

  it('follows a key another tab writes before the runtime loads', async () => {
    const rig = createRig();
    rig.external(INSTALLED);
    expect(rig.client.state()).toEqual(READY);
    expect(rig.notified.count).toBe(1);
    expect(rig.quiet).toHaveLength(1);
    rig.external(null);
    expect(rig.client.state()).toEqual(OFF);

    rig.quiet[0]?.resolve();
    await tick();
    expect(rig.loads.count).toBe(1);
    // Once loaded, the runtime follows the key itself.
    rig.external(INSTALLED);
    expect(rig.quiet).toHaveLength(1);
  });

  it('holds the b10.convert blocker until the tracked work settles', async () => {
    const rig = createRig();
    const changes = { count: 0 };
    rig.blockers.get('b10.convert')?.subscribe(() => {
      changes.count += 1;
    });
    let finish: (value: string) => void = () => undefined;
    const work = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const tracked = rig.client.trackConvert(work);
    expect(tracked).toBe(work);
    expect(rig.busy('b10.convert')).toBe(true);
    finish('done');
    await expect(tracked).resolves.toBe('done');
    await tick();
    expect(rig.busy('b10.convert')).toBe(false);

    const failing = rig.client.trackConvert(Promise.reject(new Error('convert failed')));
    expect(rig.busy('b10.convert')).toBe(true);
    await expect(failing).rejects.toThrow('convert failed');
    await tick();
    expect(rig.busy('b10.convert')).toBe(false);
    expect(changes.count).toBe(4);
  });

  it('dispose aborts the quiet wait, unregisters its blockers and disposes the runtime', async () => {
    const waiting = createRig({ key: INSTALLED });
    waiting.client.dispose();
    expect(waiting.quiet[0]?.signal?.aborted).toBe(true);
    expect([...waiting.blockers.keys()]).toEqual([]);
    await tick();
    expect(waiting.loads.count).toBe(0);

    const loaded = createRig();
    await loaded.client.download();
    loaded.client.dispose();
    loaded.client.dispose();
    expect(loaded.fake.calls).toEqual(['download', 'dispose']);
    await loaded.client.download();
    await loaded.client.remove();
    await expect(loaded.client.recognizeLine(LINE)).resolves.toBeNull();
    await expect(loaded.client.segment([])).resolves.toBeNull();
    expect(loaded.loads.count).toBe(1);
  });

  it('creates no runtime when the chunk arrives after dispose', async () => {
    const rig = createRig();
    let open: () => void = () => undefined;
    rig.loads.gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const download = rig.client.download();
    rig.client.dispose();
    open();
    await download;
    expect(rig.created).toEqual([]);
    expect(rig.fake.calls).toEqual([]);
  });
});
