import { afterEach, describe, expect, it } from 'vitest';
import { decodeStroke, encodeStroke } from '@/ink';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createFakeClock } from '@/test/data';
import { makeStroke } from '@/test/ink/fixtures';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { IDLE_FAILURE_LIMIT, MODELS_CACHE } from './constants';
import type { WorkerLike } from './connection';
import type { HwrMessage } from './idle';
import type { CacheLike } from './models';
import {
  MODEL_MISSING_ERROR,
  unpackRecords,
  type RecognitionRequestMap,
  type SegmentedLine,
  type StrokeBytes,
} from './protocol';
import {
  createRecognitionRuntime,
  REMOVE_INCOMPLETE,
  type HolderLike,
  type RecognitionRuntime,
} from './runtime';
import { hwrKey, readMarker, readPageLines, writeMarker } from './store';
import type {
  InstalledModel,
  LineInput,
  ModelKeyStore,
  ModelManifest,
  RecognitionProgress,
  RecognitionState,
} from './types';

const BASE = 'https://app.example/base/';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

/** Two one-part files (the fake worker neither fetches nor hashes them). */
const MANIFEST: ModelManifest = {
  id: 'm',
  revision: 'r1',
  license: 'MIT',
  ortVersion: '1.31.1',
  bytes: 300,
  files: [
    {
      name: 'encoder.onnx',
      role: 'encoder',
      bytes: 200,
      sha256: SHA_A,
      parts: [{ url: 'models/m/r1/encoder.onnx', bytes: 200, sha256: SHA_A }],
    },
    {
      name: 'ort.wasm',
      role: 'ort-wasm',
      bytes: 100,
      sha256: SHA_B,
      parts: [{ url: 'ort/1.31.1/ort.wasm', bytes: 100, sha256: SHA_B }],
    },
  ],
};
const PART_URLS = [`${BASE}models/m/r1/encoder.onnx`, `${BASE}ort/1.31.1/ort.wasm`];
const MODEL_ID = 'm@r1';
const INSTALLED: InstalledModel = { id: 'm', revision: 'r1', bytes: 300, installedAt: 1 };
const IDLE_MS = 1_000;
const OFF: RecognitionState = { kind: 'off', missing: false };
const MISSING: RecognitionState = { kind: 'off', missing: true };

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const handles: TestServicesHandle[] = [];
const runtimes: RecognitionRuntime[] = [];

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) runtime.dispose();
  for (const handle of handles.splice(0)) await handle.dispose();
});

async function services(): Promise<TestServicesHandle> {
  const handle = await createTestServices();
  handles.push(handle);
  return handle;
}

async function drive(handle: TestServicesHandle, promise: Promise<unknown>): Promise<void> {
  const state: { done: boolean } = { done: false };
  const done = (): void => {
    state.done = true;
  };
  void promise.then(done, done);
  for (let i = 0; i < 400 && !state.done; i++) {
    await tick();
    handle.frames.step();
  }
  await promise;
}

/** A three-sample stroke whose first x names it in the fake recogniser's text. */
function strokeAt(x: number): Uint8Array {
  return encodeStroke(makeStroke({ x: [x, x + 6, x + 10], y: [0, 12, 4] }));
}

function line(...xs: readonly number[]): LineInput {
  return { strokes: xs.map(strokeAt) };
}

async function editPage(
  handle: TestServicesHandle,
  pageId: string,
  add: Readonly<Record<string, number>>,
): Promise<void> {
  const { docStore, model } = handle.services;
  const doc = await docStore.open(pageDocId(pageId));
  const page = pageOf(doc, model);
  for (const [id, x] of Object.entries(add)) page.setStroke(id, strokeAt(x));
  docStore.release(pageDocId(pageId));
}

/** A notebook whose pages hold strokes (stroke id → first x; `<line>-<n>` ids share a line). */
async function addNotebook(
  handle: TestServicesHandle,
  pages: Readonly<Record<string, Readonly<Record<string, number>>>>,
): Promise<string> {
  const { docStore, model, library } = handle.services;
  const entry = library.accessor.notebooks.create({ title: 'Biology' });
  const doc = await docStore.open(notebookDocId(entry.id));
  const notebook = notebookOf(doc, model);
  notebook.ensureMeta({ notebookId: entry.id });
  for (const id of Object.keys(pages)) notebook.pages.create({ id });
  docStore.release(notebookDocId(entry.id));
  for (const [id, strokes] of Object.entries(pages)) await editPage(handle, id, strokes);
  await drive(handle, docStore.flush());
  return entry.id;
}

async function writeLine(handle: TestServicesHandle, pageId: string, hash: string): Promise<void> {
  await handle.services.store.tx(['derived'], 'readwrite', (t) =>
    t.objectStore('derived').put(
      {
        v: 1,
        model: MODEL_ID,
        text: 'written',
        bounds: { x: 0, y: 0, w: 10, h: 10 },
        strokeIds: [],
      },
      hwrKey(pageId, hash),
    ),
  );
}

async function texts(handle: TestServicesHandle, pageId: string): Promise<Map<string, string>> {
  const lines = await readPageLines(handle.services.store, pageId);
  return new Map([...lines].map(([hash, entry]) => [hash, entry.text]));
}

/** Lines by id prefix (`a-1`, `a-2` → line `a`); the hash names the line and its strokes. */
function segmentByPrefix(strokes: readonly StrokeBytes[]): SegmentedLine[] {
  const groups = new Map<string, string[]>();
  for (const { id } of strokes) {
    const key = id.split('-')[0] ?? id;
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, ids]) => {
      const strokeIds = [...ids].sort();
      return {
        strokeIds,
        bounds: { x: 0, y: 0, w: 10, h: 10 },
        hash: `${key}:${strokeIds.join(',')}`,
      };
    });
}

/** The fake recogniser's text: the first x of every stroke. */
function textOf(records: readonly Uint8Array[]): string {
  return records
    .map((bytes) => {
      const decoded = decodeStroke(bytes);
      return decoded.ok ? String(decoded.stroke.samples.x[0]) : '?';
    })
    .join(' ');
}

/** A `Cache` holding URLs only. */
class FakeCache implements CacheLike {
  readonly entries = new Set<string>();
  /** `delete()` rejects (a cache that serves its entries but refuses to delete them). */
  failDelete = false;

  match(url: string): Promise<Response | undefined> {
    return Promise.resolve(this.entries.has(url) ? new Response('bytes') : undefined);
  }

  put(url: string): Promise<void> {
    this.entries.add(url);
    return Promise.resolve();
  }

  delete(url: string): Promise<boolean> {
    if (this.failDelete) return Promise.reject(new Error('UnknownError'));
    return Promise.resolve(this.entries.delete(url));
  }

  keys(): Promise<readonly { readonly url: string }[]> {
    return Promise.resolve([...this.entries].map((url) => ({ url })));
  }
}

interface Envelope {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

/** A worker double; `FakeHost` scripts its replies, which arrive on a later task like a worker's. */
class FakeWorker implements WorkerLike {
  readonly sent: Envelope[] = [];
  terminated = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();
  private readonly onPost: (worker: FakeWorker, envelope: Envelope) => void;

  constructor(onPost: (worker: FakeWorker, envelope: Envelope) => void) {
    this.onPost = onPost;
  }

  postMessage(message: unknown): void {
    const envelope = message as Envelope;
    this.sent.push(envelope);
    this.onPost(this, envelope);
  }

  send(data: object): void {
    setTimeout(() => {
      if (this.terminated) return;
      for (const listener of this.listeners.get('message') ?? []) {
        listener({ data } as unknown as Event);
      }
    }, 0);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
}

type DownloadMode = 'ok' | 'failed' | 'offline' | 'hang';

/**
 * The worker side: `download` reports progress and caches every part URL (or fails, or waits for `cancel`),
 * `segment` groups by id prefix, `recognize` answers `textOf`. `hold` keeps replies until `releaseNext()`.
 */
function createHost(cache: FakeCache) {
  const workers: FakeWorker[] = [];
  const recognized: string[] = [];
  const held: (() => void)[] = [];
  const config: { download: DownloadMode; hold: boolean; recognizeError: string | null } = {
    download: 'ok',
    hold: false,
    recognizeError: null,
  };
  const hanging: { worker: FakeWorker; id: string }[] = [];

  function answer(reply: () => void): void {
    if (config.hold) held.push(reply);
    else reply();
  }

  function onPost(worker: FakeWorker, { id, type, payload }: Envelope): void {
    if (type === 'download') {
      worker.send({ type: 'progress', done: 100, total: 300 });
      if (config.download === 'hang') {
        hanging.push({ worker, id });
      } else if (config.download === 'ok') {
        worker.send({ type: 'progress', done: 300, total: 300 });
        for (const url of PART_URLS) cache.entries.add(url);
        worker.send({ id, ok: true, result: null });
      } else {
        worker.send({ id, ok: false, error: `download:${config.download}` });
      }
    } else if (type === 'cancel') {
      for (const entry of hanging.splice(0)) {
        entry.worker.send({ id: entry.id, ok: false, error: 'download:cancelled' });
      }
    } else if (type === 'segment') {
      const { ids, records } = payload as RecognitionRequestMap['segment'];
      const bytes = unpackRecords(records);
      const strokes = ids.map((strokeId, index) => ({
        id: strokeId,
        bytes: bytes[index] ?? new Uint8Array(),
      }));
      answer(() => {
        worker.send({ id, ok: true, result: segmentByPrefix(strokes) });
      });
    } else if (type === 'recognize') {
      const { records } = payload as RecognitionRequestMap['recognize'];
      const text = textOf(unpackRecords(records));
      recognized.push(text);
      const error = config.recognizeError;
      answer(() => {
        worker.send(error === null ? { id, ok: true, result: text } : { id, ok: false, error });
      });
    }
  }

  return {
    workers,
    recognized,
    held,
    config,
    create: (): WorkerLike => {
      const worker = new FakeWorker(onPost);
      workers.push(worker);
      return worker;
    },
    releaseNext: (): void => {
      held.shift()?.();
    },
  };
}

function types(worker: FakeWorker | undefined): string[] {
  return worker?.sent.map((envelope) => envelope.type) ?? [];
}

function fakeDevice(initial: InstalledModel | null) {
  const state: { value: InstalledModel | null; failSet: boolean; setError: Error } = {
    value: initial,
    failSet: false,
    setError: new Error('disk full'),
  };
  const listeners = new Set<() => void>();
  const writes: (InstalledModel | null)[] = [];
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const device: ModelKeyStore = {
    get: () => state.value,
    set: (key, value) => {
      expect(key).toBe('recognition.model');
      if (state.failSet) return Promise.reject(state.setError);
      // Like the device store: memory and subscribers first, then the write.
      state.value = value;
      writes.push(value);
      notify();
      return Promise.resolve();
    },
    subscribe: (_key, listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    device,
    state,
    writes,
    /** Another tab wrote the key (the device broadcast's re-read). */
    external(value: InstalledModel | null): void {
      state.value = value;
      notify();
    },
  };
}

interface RigOptions {
  readonly key?: InstalledModel | null;
  readonly cached?: boolean;
  readonly online?: boolean;
  readonly holder?: boolean;
  readonly noCaches?: boolean;
}

function createRig(handle: TestServicesHandle, options: RigOptions = {}) {
  const clock = createFakeClock();
  const cache = new FakeCache();
  if (options.cached === true) for (const url of PART_URLS) cache.entries.add(url);
  const caches = { opens: 0, fail: false };
  const device = fakeDevice(options.key ?? null);
  const contactListeners = new Set<() => void>();
  const scheduler = {
    inContact: false,
    quiet: (): Promise<void> => Promise.resolve(),
    subscribe: (listener: () => void) => {
      contactListeners.add(listener);
      return () => {
        contactListeners.delete(listener);
      };
    },
  };
  const holder = {
    value: options.holder ?? false,
    clears: 0,
    onClear: (): Promise<void> => Promise.resolve(),
  };
  const holderListeners = new Set<() => void>();
  const search: HolderLike = {
    isHolder: () => holder.value,
    subscribeHolder: (listener) => {
      holderListeners.add(listener);
      return () => {
        holderListeners.delete(listener);
      };
    },
    clearHandwriting: async () => {
      holder.clears += 1;
      await holder.onClear();
    },
  };
  const host = createHost(cache);
  const posted: HwrMessage[] = [];
  const network = { online: options.online ?? true };
  const s = handle.services;
  const runtime = createRecognitionRuntime({
    device: device.device,
    scheduler,
    clock,
    createWorker: host.create,
    baseUrl: BASE,
    online: () => network.online,
    caches:
      options.noCaches === true
        ? null
        : {
            open: (name) => {
              expect(name).toBe(MODELS_CACHE);
              caches.opens += 1;
              return caches.fail
                ? Promise.reject(new Error('SecurityError'))
                : Promise.resolve(cache);
            },
          },
    store: s.store,
    docStore: s.docStore,
    model: s.model,
    library: s.library,
    session: s.session,
    search,
    derived: {
      postMessage: (message) => {
        posted.push(message);
      },
    },
    manifest: MANIFEST,
    idleMs: IDLE_MS,
    quietMs: 0,
  });
  runtimes.push(runtime);
  const states: RecognitionState[] = [];
  const progress: RecognitionProgress[] = [];
  runtime.subscribe(() => {
    if (states.at(-1) !== runtime.state()) states.push(runtime.state());
    if (progress.at(-1) !== runtime.progress()) progress.push(runtime.progress());
  });
  const until = async (
    condition: () => boolean | Promise<boolean>,
    rounds = 600,
  ): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      if (await condition()) return;
      await tick();
      handle.frames.step();
    }
    throw new Error('until: condition not met');
  };
  const settle = async (rounds = 30): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
      await tick();
      handle.frames.step();
    }
  };
  return {
    clock,
    cache,
    caches,
    device,
    host,
    posted,
    network,
    runtime,
    states,
    progress,
    holder,
    until,
    settle,
    setHolder(value: boolean): void {
      holder.value = value;
      for (const listener of [...holderListeners]) listener();
    },
    setContact(value: boolean): void {
      scheduler.inContact = value;
      for (const listener of [...contactListeners]) listener();
    },
  };
}

const downloadedDone = (state: RecognitionState): number =>
  state.kind === 'downloading' ? state.done : -1;

describe('recognition runtime: the model state', () => {
  it('without a device key is off and starts nothing', async () => {
    const handle = await services();
    const rig = createRig(handle, { cached: true });
    await rig.settle(5);
    expect(rig.runtime.state()).toEqual(OFF);
    expect(rig.caches.opens).toBe(0);
    expect(rig.host.workers).toHaveLength(0);
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBeNull();
    expect(rig.host.workers).toHaveLength(0);
  });

  it('reads ready at once with a device key, and recognises once the cache check confirms the files', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    const optimistic = rig.runtime.state();
    expect(optimistic).toEqual({ kind: 'ready', model: INSTALLED });
    await expect(rig.runtime.recognizeLine(line(100, 110))).resolves.toBe('100 110');
    // The same snapshot object while nothing changed.
    expect(rig.runtime.state()).toBe(optimistic);
    expect(rig.caches.opens).toBe(1);
    expect(types(rig.host.workers[0])).toEqual(['recognize']);
    const sent = rig.host.workers[0]?.sent[0]?.payload as RecognitionRequestMap['recognize'];
    expect(sent.baseUrl).toBe(BASE);
    expect(unpackRecords(sent.records)).toEqual(line(100, 110).strokes);
  });

  it('reads off { missing } when the key names files the cache no longer holds, or another revision', async () => {
    const handle = await services();
    const gone = createRig(handle, { key: INSTALLED });
    await gone.until(() => gone.runtime.state().kind === 'off');
    expect(gone.runtime.state()).toEqual(MISSING);
    await expect(gone.runtime.recognizeLine(line(100))).resolves.toBeNull();
    expect(gone.host.workers).toHaveLength(0);

    const older = createRig(handle, { key: { ...INSTALLED, revision: 'r0' }, cached: true });
    await older.until(() => older.runtime.state().kind === 'off');
    expect(older.runtime.state()).toEqual(MISSING);
    expect(older.caches.opens).toBe(0);

    const noCaches = createRig(handle, { key: INSTALLED, noCaches: true });
    await noCaches.until(() => noCaches.runtime.state().kind === 'off');
    expect(noCaches.runtime.state()).toEqual(MISSING);
  });

  it('downloads with byte progress, writes the device key and turns ready', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.clock.advance(5_000);
    const first = rig.runtime.download();
    // One download at a time.
    expect(rig.runtime.download()).toBe(first);
    await first;

    const installed = { id: 'm', revision: 'r1', bytes: 300, installedAt: rig.clock.now() };
    expect(rig.states).toEqual([
      { kind: 'downloading', done: 0, total: 300 },
      { kind: 'downloading', done: 100, total: 300 },
      { kind: 'downloading', done: 300, total: 300 },
      { kind: 'ready', model: installed },
    ]);
    expect(rig.device.writes).toEqual([installed]);
    expect([...rig.cache.entries].sort()).toEqual([...PART_URLS].sort());
    expect(types(rig.host.workers[0])).toEqual(['download']);
    expect(rig.host.workers[0]?.sent[0]?.payload).toEqual({ baseUrl: BASE });

    // Ready: nothing more to download, and recognition works without another cache check.
    await rig.runtime.download();
    await expect(rig.runtime.recognizeLine(line(7))).resolves.toBe('7');
    expect(types(rig.host.workers[0])).toEqual(['download', 'recognize']);
    expect(rig.caches.opens).toBe(0);
  });

  it('makes no request while the device is offline', async () => {
    const handle = await services();
    const rig = createRig(handle, { online: false });
    await rig.runtime.download();
    expect(rig.runtime.state()).toEqual({ kind: 'error', reason: 'offline' });
    expect(rig.host.workers).toHaveLength(0);
  });

  it('stores no key when the download fails, goes offline or the key cannot be written, and retries', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.host.config.download = 'failed';
    await rig.runtime.download();
    expect(rig.runtime.state()).toEqual({ kind: 'error', reason: 'failed' });

    rig.host.config.download = 'offline';
    await rig.runtime.download();
    expect(rig.runtime.state()).toEqual({ kind: 'error', reason: 'offline' });

    rig.host.config.download = 'ok';
    rig.device.state.failSet = true;
    await rig.runtime.download();
    expect(rig.runtime.state()).toEqual({ kind: 'error', reason: 'failed' });
    expect(rig.device.writes).toEqual([]);

    rig.device.state.failSet = false;
    await rig.runtime.download();
    expect(rig.runtime.state()).toMatchObject({ kind: 'ready' });
    expect(rig.device.writes).toHaveLength(1);
  });

  it('deletes the downloaded files when the key cannot be written, so nothing is saved', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.device.state.failSet = true;
    rig.device.state.setError = new DOMException(
      'The quota has been exceeded.',
      'QuotaExceededError',
    );
    const cachedAtError: number[] = [];
    rig.runtime.subscribe(() => {
      if (rig.runtime.state().kind === 'error') cachedAtError.push(rig.cache.entries.size);
    });
    await rig.runtime.download();
    expect(rig.runtime.state()).toEqual({ kind: 'error', reason: 'failed' });
    expect(rig.device.writes).toEqual([]);
    expect(rig.device.state.value).toBeNull();
    // The files went before the card said "Nothing was saved" (`recognition.downloadFailed`).
    expect(cachedAtError).not.toHaveLength(0);
    expect(cachedAtError.filter((size) => size > 0)).toEqual([]);
    expect(rig.cache.entries.size).toBe(0);
  });

  it('cancel stops the download: nothing cached, no key, off', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.runtime.cancel();
    expect(rig.host.workers).toHaveLength(0);

    rig.host.config.download = 'hang';
    const run = rig.runtime.download();
    await rig.until(() => downloadedDone(rig.runtime.state()) === 100);
    rig.runtime.cancel();
    await run;
    expect(rig.runtime.state()).toEqual(OFF);
    expect(types(rig.host.workers[0])).toEqual(['download', 'cancel']);
    expect(rig.cache.entries.size).toBe(0);
    expect(rig.device.writes).toEqual([]);
  });

  it('a cancelled download over a missing model stays off { missing }', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED });
    await rig.until(() => rig.runtime.state().kind === 'off');
    rig.host.config.download = 'hang';
    const run = rig.runtime.download();
    await rig.until(() => downloadedDone(rig.runtime.state()) === 100);
    rig.runtime.cancel();
    await run;
    expect(rig.runtime.state()).toEqual(MISSING);
  });

  it('remove deletes the files, the key and every hwr line and marker before clearing the index', async () => {
    const handle = await services();
    const { store } = handle.services;
    await writeLine(handle, 'p1', 'a:a-1');
    await writeLine(handle, 'p2', 'b:b-1');
    await writeMarker(store, 'n1', { v: 1, model: MODEL_ID, modified: {} });
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    const linesAtClear: number[] = [];
    rig.holder.onClear = async () => {
      const [p1, p2] = await Promise.all([readPageLines(store, 'p1'), readPageLines(store, 'p2')]);
      linesAtClear.push(p1.size + p2.size);
    };
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBe('100');

    await rig.runtime.remove();
    expect(rig.runtime.state()).toEqual(OFF);
    expect(rig.cache.entries.size).toBe(0);
    expect(rig.device.writes).toEqual([null]);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(await texts(handle, 'p2')).toEqual(new Map());
    expect(await readMarker(store, 'n1')).toBeNull();
    expect(linesAtClear).toEqual([0]);
    expect(rig.host.workers[0]?.terminated).toBe(true);
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBeNull();
  });

  it('remove cancels a running download first, runs every step when one fails, then reports the leftover', async () => {
    const handle = await services();
    const rig = createRig(handle);
    rig.host.config.download = 'hang';
    const run = rig.runtime.download();
    await rig.until(() => downloadedDone(rig.runtime.state()) === 100);
    rig.caches.fail = true;
    const removal = rig.runtime.remove();
    expect(rig.runtime.remove()).toBe(removal);
    await expect(removal).rejects.toThrow(REMOVE_INCOMPLETE);
    await run;
    expect(types(rig.host.workers[0])).toEqual(['download', 'cancel']);
    // The files could not be checked or deleted: the key (none here) is left as it was.
    expect(rig.device.writes).toEqual([]);
    expect(rig.holder.clears).toBe(1);
    expect(rig.runtime.state()).toEqual(OFF);
  });

  it('a removal that leaves something behind keeps the key, reads the model missing, and Remove again finishes', async () => {
    const handle = await services();
    await writeLine(handle, 'p1', 'a:a-1');
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBe('100');
    rig.holder.onClear = () => Promise.reject(new Error('search: handwriting not cleared'));

    await expect(rig.runtime.remove()).rejects.toThrow(REMOVE_INCOMPLETE);
    // The index still holds handwriting text, so the key still names the model: this tab and the next start say so.
    expect(rig.device.writes).toEqual([]);
    expect(rig.device.state.value).toEqual(INSTALLED);
    expect(rig.cache.entries.size).toBe(0);
    expect(await texts(handle, 'p1')).toEqual(new Map());
    expect(rig.runtime.state()).toEqual(MISSING);
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBeNull();

    rig.holder.onClear = () => Promise.resolve();
    await rig.runtime.remove();
    expect(rig.holder.clears).toBe(2);
    expect(rig.device.writes).toEqual([null]);
    expect(rig.runtime.state()).toEqual(OFF);
  });

  it('a removal whose files stay keeps the model ready', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle(5);
    // The cache answers the check but refuses the delete.
    rig.cache.failDelete = true;
    await expect(rig.runtime.remove()).rejects.toThrow(REMOVE_INCOMPLETE);
    expect(rig.device.writes).toEqual([]);
    expect(rig.runtime.state()).toEqual({ kind: 'ready', model: INSTALLED });
    await expect(rig.runtime.recognizeLine(line(7))).resolves.toBe('7');

    rig.cache.failDelete = false;
    await rig.runtime.remove();
    expect(rig.cache.entries.size).toBe(0);
    expect(rig.runtime.state()).toEqual(OFF);
  });

  it('follows a key another tab installed or removed, and drops the lines it wrote meanwhile', async () => {
    const handle = await services();
    await addNotebook(handle, { p1: { 'a-1': 100 } });
    const rig = createRig(handle, { cached: true, holder: true });
    expect(rig.runtime.state()).toEqual(OFF);

    rig.device.external(INSTALLED);
    expect(rig.runtime.state()).toEqual({ kind: 'ready', model: INSTALLED });
    await rig.until(() => rig.posted.length === 1);
    expect(await texts(handle, 'p1')).toEqual(new Map([['a:a-1', '100']]));

    rig.device.external(null);
    expect(rig.runtime.state()).toEqual(OFF);
    expect(rig.host.workers[0]?.terminated).toBe(true);
    await rig.until(async () => (await texts(handle, 'p1')).size === 0);
    // The index drops that text too.
    await rig.until(() => rig.holder.clears === 1);
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBeNull();
    expect(rig.host.workers).toHaveLength(1);
  });

  it('turns off { missing } when the worker finds the model gone', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle(5);
    rig.host.config.recognizeError = MODEL_MISSING_ERROR;
    await expect(rig.runtime.recognizeLine(line(100))).resolves.toBeNull();
    expect(rig.runtime.state()).toEqual(MISSING);
  });
});

describe('recognition runtime: the request queue', () => {
  it('segments in the worker; an empty selection asks nothing', async () => {
    const handle = await services();
    const rig = createRig(handle);
    await expect(rig.runtime.segment([])).resolves.toEqual([]);
    expect(rig.host.workers).toHaveLength(0);
    const strokes = [
      { id: 'b-1', bytes: strokeAt(2) },
      { id: 'a-1', bytes: strokeAt(1) },
    ];
    await expect(rig.runtime.segment(strokes)).resolves.toEqual(segmentByPrefix(strokes));
  });

  it('runs one request at a time, foreground work before queued idle work', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle(5);
    rig.host.config.hold = true;
    const first = rig.runtime.recognizeLine(line(1), 'idle');
    const second = rig.runtime.recognizeLine(line(2), 'idle');
    const third = rig.runtime.recognizeLine(line(3));
    await rig.until(() => rig.host.held.length === 1);
    expect(rig.host.recognized).toEqual(['1']);
    rig.host.config.hold = false;
    rig.host.releaseNext();
    await expect(Promise.all([first, second, third])).resolves.toEqual(['1', '2', '3']);
    expect(rig.host.recognized).toEqual(['1', '3', '2']);
  });

  it('stops the worker after the idle time without a request, and starts a new one on demand', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await expect(rig.runtime.recognizeLine(line(1))).resolves.toBe('1');
    await rig.settle(2);
    const worker = rig.host.workers[0];
    rig.clock.advance(IDLE_MS - 1);
    expect(worker?.terminated).toBe(false);
    rig.clock.advance(1);
    expect(worker?.terminated).toBe(true);
    await expect(rig.runtime.recognizeLine(line(2))).resolves.toBe('2');
    expect(rig.host.workers).toHaveLength(2);
  });

  it('pauses the worker while a stroke is in contact, also one it starts during contact', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle(5);
    rig.setContact(true);
    const reply = rig.runtime.recognizeLine(line(1));
    await rig.until(() => rig.host.workers.length === 1);
    expect(types(rig.host.workers[0])).toEqual(['recognize', 'pause']);
    rig.setContact(false);
    expect(types(rig.host.workers[0])).toEqual(['recognize', 'pause', 'resume']);
    await expect(reply).resolves.toBe('1');
    rig.setContact(true);
    expect(types(rig.host.workers[0])).toEqual(['recognize', 'pause', 'resume', 'pause']);
  });

  it('dispose drops queued work, stops the worker and refuses new work', async () => {
    const handle = await services();
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle(5);
    rig.host.config.hold = true;
    const running = rig.runtime.recognizeLine(line(1));
    const queued = rig.runtime.recognizeLine(line(2), 'idle');
    await rig.until(() => rig.host.held.length === 1);
    rig.runtime.dispose();
    await expect(running).resolves.toBeNull();
    await expect(queued).resolves.toBeNull();
    expect(rig.host.workers[0]?.terminated).toBe(true);
    await expect(rig.runtime.recognizeLine(line(3))).resolves.toBeNull();
    await rig.runtime.download();
    await rig.runtime.remove();
    expect(rig.host.workers).toHaveLength(1);
    expect(rig.device.writes).toEqual([]);
  });
});

describe('recognition runtime: idle recognition', () => {
  it('runs only in the index lock holder with a verified model, and stops when the tab loses the lock', async () => {
    const handle = await services();
    await addNotebook(handle, { p1: { 'a-1': 100, 'a-2': 110, 'b-1': 200 } });
    const rig = createRig(handle, { key: INSTALLED, cached: true });
    await rig.settle();
    expect(rig.host.workers).toHaveLength(0);

    rig.setHolder(true);
    await rig.until(() => rig.posted.length === 2);
    expect(await texts(handle, 'p1')).toEqual(
      new Map([
        ['a:a-1,a-2', '100 110'],
        ['b:b-1', '200'],
      ]),
    );
    const lines = await readPageLines(handle.services.store, 'p1');
    expect([...lines.values()].map((entry) => entry.model)).toEqual([MODEL_ID, MODEL_ID]);
    expect(rig.posted).toEqual([
      { type: 'hwr', pageId: 'p1' },
      { type: 'hwr', pageId: 'p1' },
    ]);
    await rig.until(() => rig.runtime.progress().total === 0);
    expect(rig.progress).toEqual([
      { done: 0, total: 1 },
      { done: 0, total: 0 },
    ]);

    rig.setHolder(false);
    await editPage(handle, 'p1', { 'c-1': 300 });
    await drive(handle, handle.services.docStore.flush());
    await rig.settle();
    expect(rig.host.recognized).toEqual(['100 110', '200']);
  });

  it('stops after repeated failures and leaves foreground recognition working', async () => {
    const handle = await services();
    await addNotebook(handle, {
      p1: { 'a-1': 100 },
      p2: { 'a-1': 200 },
      p3: { 'a-1': 300 },
      p4: { 'a-1': 400 },
    });
    const rig = createRig(handle, { key: INSTALLED, cached: true, holder: true });
    rig.host.config.recognizeError = 'recognition: decoder failed';
    await rig.until(() => rig.host.recognized.length === IDLE_FAILURE_LIMIT);
    await rig.settle();
    expect(rig.host.recognized).toEqual(['100', '200', '300']);
    expect(rig.runtime.progress()).toEqual({ done: 0, total: 0 });
    expect(rig.runtime.state()).toMatchObject({ kind: 'ready' });

    rig.host.config.recognizeError = null;
    await expect(rig.runtime.recognizeLine(line(5))).resolves.toBe('5');
    await rig.settle();
    expect(rig.host.recognized).toEqual(['100', '200', '300', '5']);
  });
});
