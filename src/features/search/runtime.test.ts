/**
 * The search runtime (B10 items 2 and 4): stale replies dropped by sequence number, the page lifecycle around the
 * index lock (R4), the restarted worker getting the index again, and dispose.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTextContent } from '@/features/text';
import { notebookDocId, notebookOf, pageDocId, pageOf } from '@/model';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import type { WorkerLike } from './connection';
import type { DerivedChannelLike } from './indexer';
import { readRecord, type LockManagerLike } from './persist';
import { createSearchRuntime, type SearchRuntime } from './runtime';
import { createSearchRequestHandler } from './worker';

interface Envelope {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

const HELD_TYPES = new Set(['query', 'find']);

/** A worker double running the real handler; while `holding`, `query` and `find` wait in `held` for the test. */
class FakeWorker implements WorkerLike {
  readonly sent: Envelope[] = [];
  readonly held: Envelope[] = [];
  holding = false;
  terminated = false;
  private readonly handler = createSearchRequestHandler();
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  postMessage(message: unknown): void {
    const envelope = message as Envelope;
    this.sent.push(envelope);
    if (this.holding && HELD_TYPES.has(envelope.type)) {
      this.held.push(envelope);
      return;
    }
    queueMicrotask(() => {
      this.answer(envelope);
    });
  }

  answer(envelope: Envelope): void {
    try {
      const result = this.handler.handle(envelope.type, envelope.payload);
      this.emit('message', { data: { id: envelope.id, ok: true, result } });
    } catch (error: unknown) {
      this.fail(envelope, (error as Error).message);
    }
  }

  fail(envelope: Envelope, message: string): void {
    this.emit('message', { data: { id: envelope.id, ok: false, error: message } });
  }

  emit(type: string, event: object): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event as Event);
  }

  terminate(): void {
    this.terminated = true;
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
}

/** `window` or `document` for the lifecycle events; `fire` dispatches, `count` reads the live listeners. */
function createTarget(visibilityState: string) {
  const listeners = new Map<string, Set<() => void>>();
  return {
    visibilityState,
    addEventListener(type: string, listener: () => void): void {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type: string, listener: () => void): void {
      listeners.get(type)?.delete(listener);
    },
    fire(type: string): void {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
    count(): number {
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
}

function createChannel() {
  const listeners = new Set<(event: MessageEvent<unknown>) => void>();
  const close = vi.fn();
  const channel: DerivedChannelLike & { close(): void } = {
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    postMessage: () => undefined,
    close,
  };
  return { channel, close, listeners: (): number => listeners.size };
}

/** A lock manager with no other tab: every request is granted at once. */
const soleTab: LockManagerLike = {
  request: (_name, _options, callback) => callback(null),
};

const tick = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const runtimes: SearchRuntime[] = [];
const handles: TestServicesHandle[] = [];

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) runtime.dispose();
  for (const handle of handles.splice(0)) await handle.dispose();
  vi.restoreAllMocks();
});

async function services(): Promise<TestServicesHandle> {
  const handle = await createTestServices();
  handles.push(handle);
  return handle;
}

async function settle(handle: TestServicesHandle, rounds = 10): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await tick();
    handle.frames.step();
  }
}

async function until(
  handle: TestServicesHandle,
  condition: () => boolean,
  rounds = 600,
): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    if (condition()) return;
    await tick();
    handle.frames.step();
  }
  throw new Error('until: condition not met');
}

/** Adds a notebook whose pages hold one typed text box each, and commits it. */
async function addNotebook(
  handle: TestServicesHandle,
  title: string,
  pages: readonly { readonly id: string; readonly typed: string }[],
): Promise<string> {
  const { docStore, model, library } = handle.services;
  const entry = library.accessor.notebooks.create({ title });
  const doc = await docStore.open(notebookDocId(entry.id));
  const notebook = notebookOf(doc, model);
  notebook.ensureMeta({ notebookId: entry.id });
  for (const page of pages) notebook.pages.create({ id: page.id });
  docStore.release(notebookDocId(entry.id));
  for (const page of pages) {
    const pageDoc = await docStore.open(pageDocId(page.id));
    pageOf(pageDoc, model).createItem({
      kind: 'text',
      frame: { x: 40, y: 60, w: 300, h: 80, rot: 0 },
      content: buildTextContent(page.typed),
    });
    docStore.release(pageDocId(page.id));
  }
  const flushed = docStore.flush();
  let done = false;
  void flushed.then(() => {
    done = true;
  });
  await until(handle, () => done);
  return entry.id;
}

interface Rig {
  readonly runtime: SearchRuntime;
  readonly workers: FakeWorker[];
  readonly win: ReturnType<typeof createTarget>;
  readonly doc: ReturnType<typeof createTarget>;
  readonly derived: ReturnType<typeof createChannel>;
  /** The live worker. */
  worker(): FakeWorker;
  /** Waits until the first pass (or a re-index) has finished. */
  idle(): Promise<void>;
  /** Polls the stored `search` record of a notebook until one exists. */
  record(notebookId: string): Promise<unknown>;
}

function createRig(
  handle: TestServicesHandle,
  options: {
    readonly locks?: LockManagerLike | null;
    readonly visibility?: string;
    readonly browserChannel?: boolean;
  } = {},
): Rig {
  const { services: s } = handle;
  const workers: FakeWorker[] = [];
  const win = createTarget('visible');
  const doc = createTarget(options.visibility ?? 'visible');
  const derived = createChannel();
  const runtime = createSearchRuntime({
    docStore: s.docStore,
    store: s.store,
    model: s.model,
    library: s.library,
    session: s.session,
    scheduler: s.scheduler,
    clock: handle.clock,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    locks: options.locks === undefined ? null : options.locks,
    window: win,
    document: doc,
    ...(options.browserChannel === true ? {} : { derived: derived.channel }),
  });
  runtimes.push(runtime);
  return {
    runtime,
    workers,
    win,
    doc,
    derived,
    worker: () => {
      const worker = workers.at(-1);
      if (worker === undefined) throw new Error('no worker yet');
      return worker;
    },
    idle: async () => {
      await until(handle, () => !runtime.status().indexing);
      await settle(handle);
    },
    record: async (notebookId) => {
      for (let i = 0; i < 100; i++) {
        const record = await readRecord(s.store, notebookId);
        if (record !== undefined && record !== null) return record;
        await settle(handle, 2);
      }
      throw new Error('record: none stored');
    },
  };
}

/** Takes the `count` requests the worker holds, in the order they were sent. */
async function takeHeld(
  handle: TestServicesHandle,
  worker: FakeWorker,
  count: number,
): Promise<Envelope[]> {
  await until(handle, () => worker.held.length === count);
  return worker.held.splice(0);
}

describe('search runtime', () => {
  it('drops the reply and the error of a query a newer one replaced', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria are the powerhouse' }]);
    const rig = createRig(handle);
    await rig.idle();
    const worker = rig.worker();
    worker.holding = true;

    const older = rig.runtime.query('mito');
    const newer = rig.runtime.query('powerhouse');
    const [first, second] = await takeHeld(handle, worker, 2);
    if (first === undefined || second === undefined) throw new Error('held');
    worker.answer(second);
    worker.answer(first);
    const result = await newer;
    expect(result?.hits.map((hit) => [hit.pageId, hit.source])).toEqual([['p1', 'typed']]);
    expect(await older).toBeNull();

    const staleFailure = rig.runtime.query('alpha');
    const currentFailure = rig.runtime.query('beta');
    const failed = await takeHeld(handle, worker, 2);
    for (const envelope of failed) worker.fail(envelope, 'search: boom');
    await expect(staleFailure).resolves.toBeNull();
    await expect(currentFailure).rejects.toThrow('search: boom');
  });

  it('counts find requests per notebook', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [
      { id: 'p1', typed: 'Mitochondria are the powerhouse' },
    ]);
    const botany = await addNotebook(handle, 'Botany', [
      { id: 'p2', typed: 'Mitochondria in plant cells' },
    ]);
    const rig = createRig(handle);
    await rig.idle();
    const worker = rig.worker();
    worker.holding = true;

    const olderBiology = rig.runtime.find(biology, 'mito');
    const onlyBotany = rig.runtime.find(botany, 'mito');
    const newerBiology = rig.runtime.find(biology, 'mitochondria');
    const held = await takeHeld(handle, worker, 3);
    for (const envelope of held) worker.answer(envelope);
    expect(await olderBiology).toBeNull();
    expect((await onlyBotany)?.pages.map((page) => page.pageId)).toEqual(['p2']);
    expect((await newerBiology)?.pages.map((page) => page.pageId)).toEqual(['p1']);

    const staleFailure = rig.runtime.find(biology, 'alpha');
    const currentFailure = rig.runtime.find(biology, 'beta');
    const failed = await takeHeld(handle, worker, 2);
    for (const envelope of failed) worker.fail(envelope, 'search: boom');
    await expect(staleFailure).resolves.toBeNull();
    await expect(currentFailure).rejects.toThrow('search: boom');
  });

  it('persists on pagehide before it gives up the lock, and takes the lock again on pageshow', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle, { locks: soleTab });
    const holder = vi.fn();
    rig.runtime.subscribeHolder(holder);
    expect(rig.runtime.isHolder()).toBe(true);
    await rig.idle();
    // Nothing is written before the persistence interval or a page lifecycle event.
    expect(await readRecord(handle.services.store, biology)).toBeUndefined();

    rig.win.fire('pagehide');
    expect(rig.runtime.isHolder()).toBe(false);
    expect(await rig.record(biology)).toEqual(
      expect.objectContaining({ v: 1, notebookId: biology }),
    );

    rig.win.fire('pageshow');
    expect(rig.runtime.isHolder()).toBe(true);
    expect(holder).toHaveBeenCalledTimes(2);
  });

  it('takes the lock only while visible, and persists when hidden without giving it up', async () => {
    const handle = await services();
    const biology = await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle, { locks: soleTab, visibility: 'hidden' });
    expect(rig.runtime.isHolder()).toBe(false);
    rig.win.fire('pageshow');
    expect(rig.runtime.isHolder()).toBe(false);

    rig.doc.visibilityState = 'visible';
    rig.doc.fire('visibilitychange');
    expect(rig.runtime.isHolder()).toBe(true);
    await rig.idle();
    expect(await readRecord(handle.services.store, biology)).toBeUndefined();

    rig.doc.visibilityState = 'hidden';
    rig.doc.fire('visibilitychange');
    expect(await rig.record(biology)).toEqual(
      expect.objectContaining({ v: 1, notebookId: biology }),
    );
    expect(rig.runtime.isHolder()).toBe(true);
  });

  it('makes every tab a holder without Web Locks', async () => {
    const handle = await services();
    const rig = createRig(handle, { locks: null, visibility: 'hidden' });
    expect(rig.runtime.isHolder()).toBe(true);
    rig.win.fire('pagehide');
    expect(rig.runtime.isHolder()).toBe(true);
  });

  it('sends the index to the restarted worker after a crash', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle);
    await rig.idle();
    expect(rig.workers).toHaveLength(1);

    rig.worker().emit('error', {});
    expect(rig.workers).toHaveLength(2);
    expect(rig.workers[0]?.terminated).toBe(true);
    await until(handle, () => rig.worker().sent.some((envelope) => envelope.type === 'replace'));
    await rig.idle();
    const result = await rig.runtime.query('mitochondria');
    expect(result?.hits.map((hit) => hit.pageId)).toEqual(['p1']);
  });

  it('removes its listeners, gives up the lock and ends the worker once on dispose', async () => {
    const handle = await services();
    await addNotebook(handle, 'Biology', [{ id: 'p1', typed: 'Mitochondria' }]);
    const rig = createRig(handle, { locks: soleTab });
    await rig.idle();
    expect(rig.win.count()).toBe(2);
    expect(rig.doc.count()).toBe(1);
    expect(rig.derived.listeners()).toBe(1);

    rig.runtime.dispose();
    rig.runtime.dispose();
    expect(rig.win.count()).toBe(0);
    expect(rig.doc.count()).toBe(0);
    expect(rig.derived.listeners()).toBe(0);
    // A channel the caller passed stays open: the caller owns it.
    expect(rig.derived.close).not.toHaveBeenCalled();
    expect(rig.runtime.isHolder()).toBe(false);
    expect(rig.worker().terminated).toBe(true);
  });

  it('closes the nen-derived channel it opened itself', async () => {
    const close = vi.spyOn(BroadcastChannel.prototype, 'close');
    const handle = await services();
    const rig = createRig(handle, { browserChannel: true });
    expect(close).not.toHaveBeenCalled();
    rig.runtime.dispose();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
