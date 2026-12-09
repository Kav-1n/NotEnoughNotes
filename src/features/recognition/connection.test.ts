import { describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '@/test/data';
import {
  createRecognitionConnection,
  MAX_RESTARTS,
  WORKER_CRASHED,
  WORKER_STOPPED,
  WORKER_UNAVAILABLE,
  type WorkerLike,
} from './connection';
import {
  recognizeRequest,
  segmentRequest,
  unpackRecords,
  type RecognitionRequestMap,
} from './protocol';

interface Envelope {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

/**
 * A worker double: answers `segment` with `[]` and `recognize` with `'text'`; `silent` workers never answer. Each post
 * is a real structured clone with its transfer list, as `postMessage` makes one.
 */
class FakeWorker implements WorkerLike {
  readonly sent: Envelope[] = [];
  readonly transfers: ArrayBuffer[][] = [];
  terminated = false;
  silent = false;
  throwOnPost = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  postMessage(message: unknown, transfer: ArrayBuffer[]): void {
    if (this.throwOnPost) throw new Error('DataCloneError');
    this.transfers.push(transfer);
    const envelope = structuredClone(message, { transfer }) as Envelope;
    this.sent.push(envelope);
    if (this.silent || envelope.type === 'download') return;
    queueMicrotask(() => {
      const result =
        envelope.type === 'recognize' ? 'text' : envelope.type === 'segment' ? [] : null;
      this.emit('message', { data: { id: envelope.id, ok: true, result } });
    });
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

function setup(options: { readonly failCreate?: boolean } = {}) {
  const clock = createFakeClock();
  const workers: FakeWorker[] = [];
  const onEvent = vi.fn();
  const connection = createRecognitionConnection({
    createWorker: () => {
      if (options.failCreate === true) throw new Error('no workers here');
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    clock,
    timeoutMs: 1_000,
    onEvent,
  });
  return { clock, workers, onEvent, connection };
}

/** A fresh payload per request: posting one moves its buffers. */
const recognize = (): RecognitionRequestMap['recognize'] =>
  recognizeRequest('https://app.example/', []);
const segment = (): RecognitionRequestMap['segment'] => segmentRequest([]);

describe('recognition connection', () => {
  it('starts the worker on the first request and routes replies by id', async () => {
    const { connection, workers } = setup();
    expect(connection.running()).toBe(false);
    await expect(connection.request('recognize', recognize())).resolves.toBe('text');
    await expect(connection.request('segment', segment())).resolves.toEqual([]);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.sent.map((e) => e.type)).toEqual(['recognize', 'segment']);
    expect(connection.running()).toBe(true);
    expect(connection.busy()).toBe(false);
  });

  it("moves a packed request's own buffers to the worker, never the page's bytes", async () => {
    const { connection, workers } = setup();
    // Two records that are views into one document's memory, as a loaded page's strokes are.
    const memory = Uint8Array.of(1, 2, 3, 4, 5, 6, 7);
    const payload = segmentRequest([
      { id: 'a', bytes: memory.subarray(1, 3) },
      { id: 'b', bytes: memory.subarray(3, 6) },
    ]);
    await connection.request('segment', payload);
    const worker = workers[0];
    expect(worker?.transfers[0]).toEqual([
      payload.records.bytes.buffer,
      payload.records.ends.buffer,
    ]);
    // The packed copy moved (detached here); the document's memory stayed whole.
    expect(payload.records.bytes.byteLength).toBe(0);
    expect(memory).toEqual(Uint8Array.of(1, 2, 3, 4, 5, 6, 7));
    const received = worker?.sent[0]?.payload as RecognitionRequestMap['segment'];
    expect(received.ids).toEqual(['a', 'b']);
    expect(unpackRecords(received.records)).toEqual([Uint8Array.of(2, 3), Uint8Array.of(4, 5, 6)]);
    // Nothing else is transferred (the double never answers a download).
    void connection.request('download', { baseUrl: 'https://app.example/' });
    connection.notify('pause');
    expect(worker?.transfers.slice(1)).toEqual([[], []]);
  });

  it('rejects with the worker error string', async () => {
    const { connection, workers } = setup();
    const reply = connection.request('download', { baseUrl: 'https://app.example/' });
    const worker = workers[0];
    worker?.emit('message', {
      data: { id: worker.sent[0]?.id, ok: false, error: 'download:failed' },
    });
    await expect(reply).rejects.toThrow('download:failed');
  });

  it('passes id-less progress events on and ignores anything else', () => {
    const { connection, workers, onEvent } = setup();
    void connection.request('download', { baseUrl: 'https://app.example/' });
    const worker = workers[0];
    worker?.emit('message', { data: { type: 'progress', done: 5, total: 10 } });
    worker?.emit('message', { data: { type: 'progress', done: 'x' } });
    worker?.emit('message', { data: null });
    worker?.emit('message', { data: { id: 'unknown', ok: true, result: 1 } });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({ type: 'progress', done: 5, total: 10 });
  });

  it('times out a hung request (crash), but never a download', async () => {
    const { connection, workers, clock } = setup();
    const download = connection.request('download', { baseUrl: 'https://app.example/' });
    const first = workers[0];
    if (first === undefined) throw new Error('no worker');
    first.silent = true;
    const hung = connection.request('recognize', recognize());
    clock.advance(1_000);
    await expect(hung).rejects.toThrow(WORKER_CRASHED);
    await expect(download).rejects.toThrow(WORKER_CRASHED);
    expect(first.terminated).toBe(true);
    expect(connection.running()).toBe(false);
    // The next request starts a new worker.
    await expect(connection.request('recognize', recognize())).resolves.toBe('text');
    expect(workers).toHaveLength(2);
  });

  it('a download alone never times out', () => {
    const { connection, workers, clock } = setup();
    void connection.request('download', { baseUrl: 'https://app.example/' });
    clock.advance(10 * 60_000);
    expect(workers[0]?.terminated).toBe(false);
    expect(connection.busy()).toBe(true);
  });

  it('an error event rejects the requests in flight; restarts are capped', async () => {
    const { connection, workers } = setup();
    for (let crash = 0; crash <= MAX_RESTARTS; crash++) {
      const reply = connection.request('download', { baseUrl: 'https://app.example/' });
      workers.at(-1)?.emit(crash % 2 === 0 ? 'error' : 'messageerror', {});
      await expect(reply).rejects.toThrow(WORKER_CRASHED);
    }
    expect(workers).toHaveLength(MAX_RESTARTS + 1);
    await expect(connection.request('recognize', recognize())).rejects.toThrow(WORKER_UNAVAILABLE);
    expect(workers).toHaveLength(MAX_RESTARTS + 1);
  });

  it('fails every request when no worker can be created', async () => {
    const { connection } = setup({ failCreate: true });
    await expect(connection.request('recognize', recognize())).rejects.toThrow(WORKER_UNAVAILABLE);
    expect(connection.running()).toBe(false);
  });

  it('rejects a request whose message cannot be posted', async () => {
    const { connection, workers } = setup();
    await connection.request('segment', segment());
    const worker = workers[0];
    if (worker === undefined) throw new Error('no worker');
    worker.throwOnPost = true;
    await expect(connection.request('segment', segment())).rejects.toThrow('DataCloneError');
    expect(connection.busy()).toBe(false);
  });

  it('notify posts only to a running worker', async () => {
    const { connection, workers } = setup();
    connection.notify('pause');
    expect(workers).toHaveLength(0);
    await connection.request('segment', segment());
    connection.notify('pause');
    connection.notify('resume');
    expect(workers[0]?.sent.map((e) => e.type)).toEqual(['segment', 'pause', 'resume']);
  });

  it('terminate stops the worker without counting a crash; dispose refuses new requests', async () => {
    const { connection, workers } = setup();
    for (let i = 0; i <= MAX_RESTARTS + 1; i++) {
      await connection.request('segment', segment());
      connection.terminate();
    }
    expect(workers).toHaveLength(MAX_RESTARTS + 2);
    expect(workers.every((w) => w.terminated)).toBe(true);
    const pending = connection.request('download', { baseUrl: 'https://app.example/' });
    connection.dispose();
    await expect(pending).rejects.toThrow(WORKER_STOPPED);
    await expect(connection.request('segment', segment())).rejects.toThrow(WORKER_UNAVAILABLE);
  });
});
