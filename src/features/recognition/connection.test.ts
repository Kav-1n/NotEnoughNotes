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

interface Envelope {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

/** A worker double: answers `segment` with `[]` and `recognize` with `'text'`; `silent` workers never answer. */
class FakeWorker implements WorkerLike {
  readonly sent: Envelope[] = [];
  terminated = false;
  silent = false;
  throwOnPost = false;
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  postMessage(message: unknown): void {
    if (this.throwOnPost) throw new Error('DataCloneError');
    const envelope = message as Envelope;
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

const STROKES = { baseUrl: 'https://app.example/', strokes: [] };

describe('recognition connection', () => {
  it('starts the worker on the first request and routes replies by id', async () => {
    const { connection, workers } = setup();
    expect(connection.running()).toBe(false);
    await expect(connection.request('recognize', STROKES)).resolves.toBe('text');
    await expect(connection.request('segment', { strokes: [] })).resolves.toEqual([]);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.sent.map((e) => e.type)).toEqual(['recognize', 'segment']);
    expect(connection.running()).toBe(true);
    expect(connection.busy()).toBe(false);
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
    const hung = connection.request('recognize', STROKES);
    clock.advance(1_000);
    await expect(hung).rejects.toThrow(WORKER_CRASHED);
    await expect(download).rejects.toThrow(WORKER_CRASHED);
    expect(first.terminated).toBe(true);
    expect(connection.running()).toBe(false);
    // The next request starts a new worker.
    await expect(connection.request('recognize', STROKES)).resolves.toBe('text');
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
    await expect(connection.request('recognize', STROKES)).rejects.toThrow(WORKER_UNAVAILABLE);
    expect(workers).toHaveLength(MAX_RESTARTS + 1);
  });

  it('fails every request when no worker can be created', async () => {
    const { connection } = setup({ failCreate: true });
    await expect(connection.request('recognize', STROKES)).rejects.toThrow(WORKER_UNAVAILABLE);
    expect(connection.running()).toBe(false);
  });

  it('rejects a request whose message cannot be posted', async () => {
    const { connection, workers } = setup();
    await connection.request('segment', { strokes: [] });
    const worker = workers[0];
    if (worker === undefined) throw new Error('no worker');
    worker.throwOnPost = true;
    await expect(connection.request('segment', { strokes: [] })).rejects.toThrow('DataCloneError');
    expect(connection.busy()).toBe(false);
  });

  it('notify posts only to a running worker', async () => {
    const { connection, workers } = setup();
    connection.notify('pause');
    expect(workers).toHaveLength(0);
    await connection.request('segment', { strokes: [] });
    connection.notify('pause');
    connection.notify('resume');
    expect(workers[0]?.sent.map((e) => e.type)).toEqual(['segment', 'pause', 'resume']);
  });

  it('terminate stops the worker without counting a crash; dispose refuses new requests', async () => {
    const { connection, workers } = setup();
    for (let i = 0; i <= MAX_RESTARTS + 1; i++) {
      await connection.request('segment', { strokes: [] });
      connection.terminate();
    }
    expect(workers).toHaveLength(MAX_RESTARTS + 2);
    expect(workers.every((w) => w.terminated)).toBe(true);
    const pending = connection.request('download', { baseUrl: 'https://app.example/' });
    connection.dispose();
    await expect(pending).rejects.toThrow(WORKER_STOPPED);
    await expect(connection.request('segment', { strokes: [] })).rejects.toThrow(
      WORKER_UNAVAILABLE,
    );
  });
});
