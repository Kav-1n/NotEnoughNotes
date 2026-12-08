import { describe, expect, it, vi } from 'vitest';
import { createFakeClock } from '@/test/data';
import { createSearchConnection, type WorkerLike } from './connection';
import { createSearchRequestHandler } from './worker';

interface Envelope {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
}

/** A worker double running the real handler; `silent` workers never answer (a hung worker). */
class FakeWorker implements WorkerLike {
  readonly sent: Envelope[] = [];
  terminated = false;
  silent = false;
  throwOnPost = false;
  private readonly handler = createSearchRequestHandler();
  private readonly listeners = new Map<string, ((event: Event) => void)[]>();

  postMessage(message: unknown): void {
    if (this.throwOnPost) throw new Error('DataCloneError');
    const envelope = message as Envelope;
    this.sent.push(envelope);
    if (this.silent) return;
    queueMicrotask(() => {
      this.answer(envelope);
    });
  }

  answer(envelope: Envelope): void {
    try {
      const result = this.handler.handle(envelope.type, envelope.payload);
      this.emit('message', { data: { id: envelope.id, ok: true, result } });
    } catch (error: unknown) {
      this.emit('message', {
        data: { id: envelope.id, ok: false, error: (error as Error).message },
      });
    }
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

const META = { title: 'Biology', tags: [], trashed: false, pages: ['p1'] };
const PAGE = { pageId: 'p1', typed: 'mitochondria powerhouse', pdf: '', hwr: '' };

function setup(options: { createWorker?: () => WorkerLike; timeoutMs?: number } = {}) {
  const clock = createFakeClock();
  const onReset = vi.fn();
  const loadFallback = vi.fn(() => Promise.resolve(createSearchRequestHandler()));
  const connection = createSearchConnection({
    ...(options.createWorker === undefined ? {} : { createWorker: options.createWorker }),
    loadFallback,
    clock,
    onReset,
    timeoutMs: options.timeoutMs ?? 1_000,
  });
  return { clock, onReset, loadFallback, connection };
}

async function seed(connection: ReturnType<typeof setup>['connection']): Promise<void> {
  await connection.request('replace', { notebookId: 'nb', meta: META, pages: [PAGE] });
}

describe('search connection', () => {
  it('runs the handler in-process when no worker can be created', async () => {
    const { connection, loadFallback } = setup();
    expect(connection.mode()).toBe('idle');
    await seed(connection);
    const result = await connection.request('query', { text: 'mitochondria' });
    expect(result.hits.length).toBeGreaterThan(0);
    expect(connection.mode()).toBe('fallback');
    expect(loadFallback).toHaveBeenCalledTimes(1);
  });

  it('falls back when creating the worker throws', async () => {
    const { connection, loadFallback } = setup({
      createWorker: () => {
        throw new Error('CSP');
      },
    });
    await seed(connection);
    expect(connection.mode()).toBe('fallback');
    expect(loadFallback).toHaveBeenCalledTimes(1);
  });

  it('posts envelopes to the worker and resolves replies', async () => {
    const worker = new FakeWorker();
    const { connection, loadFallback } = setup({ createWorker: () => worker });
    await seed(connection);
    const result = await connection.request('query', { text: 'powerhouse' });
    expect(result.hits.map((hit) => hit.pageId)).toContain('p1');
    expect(worker.sent.map((envelope) => envelope.type)).toEqual(['replace', 'query']);
    expect(new Set(worker.sent.map((envelope) => envelope.id)).size).toBe(2);
    expect(connection.mode()).toBe('worker');
    expect(loadFallback).not.toHaveBeenCalled();
  });

  it('rejects a request the worker answers with an error', async () => {
    const worker = new FakeWorker();
    const { connection } = setup({ createWorker: () => worker });
    await expect(connection.request('serialize', { notebookId: 7 } as never)).rejects.toThrow(
      'search: bad payload',
    );
    expect(connection.mode()).toBe('worker');
  });

  it('ignores malformed and unknown replies', async () => {
    const worker = new FakeWorker();
    const { connection } = setup({ createWorker: () => worker });
    const pending = connection.request('drop', { notebookId: 'nb' });
    worker.emit('message', { data: null });
    worker.emit('message', { data: { id: 'unknown', ok: true, result: null } });
    worker.emit('message', { data: { id: 3, ok: true } });
    await expect(pending).resolves.toBeNull();
  });

  it('restarts a hung worker once, then falls back in-process', async () => {
    const workers: FakeWorker[] = [];
    const createWorker = vi.fn(() => {
      const worker = new FakeWorker();
      worker.silent = true;
      workers.push(worker);
      return worker;
    });
    const { connection, clock, onReset, loadFallback } = setup({ createWorker });

    const first = connection.request('query', { text: 'a' });
    const second = connection.request('drop', { notebookId: 'nb' });
    clock.advance(1_000);
    await expect(first).rejects.toThrow('search: worker crashed');
    await expect(second).rejects.toThrow('search: worker crashed');
    expect(workers[0]?.terminated).toBe(true);
    expect(createWorker).toHaveBeenCalledTimes(2);
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(connection.mode()).toBe('worker');

    // The restarted worker dies with an error event: the handler moves in-process for good.
    const third = connection.request('query', { text: 'b' });
    workers[1]?.emit('error', {});
    await expect(third).rejects.toThrow('search: worker crashed');
    expect(workers[1]?.terminated).toBe(true);
    expect(onReset).toHaveBeenCalledTimes(2);
    expect(createWorker).toHaveBeenCalledTimes(2);

    await seed(connection);
    expect(connection.mode()).toBe('fallback');
    expect(loadFallback).toHaveBeenCalledTimes(1);
    const result = await connection.request('query', { text: 'mitochondria' });
    expect(result.hits.length).toBeGreaterThan(0);
  });

  it('treats messageerror as a crash and ignores the dead worker afterwards', async () => {
    const workers: FakeWorker[] = [];
    const { connection, onReset } = setup({
      createWorker: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
    });
    await seed(connection);
    workers[0]?.emit('messageerror', {});
    expect(onReset).toHaveBeenCalledTimes(1);
    // A late reply from the terminated worker must not resolve anything on the new one.
    workers[0]?.emit('message', { data: { id: 's2', ok: true, result: 'stale' } });
    const pending = connection.request('serialize', { notebookId: 'nb' });
    await expect(pending).resolves.toBeNull();
    expect(workers).toHaveLength(2);
  });

  it('rejects only the request whose postMessage throws', async () => {
    const worker = new FakeWorker();
    const { connection, onReset } = setup({ createWorker: () => worker });
    worker.throwOnPost = true;
    await expect(connection.request('drop', { notebookId: 'nb' })).rejects.toThrow(
      'DataCloneError',
    );
    worker.throwOnPost = false;
    await expect(connection.request('drop', { notebookId: 'nb' })).resolves.toBeNull();
    expect(onReset).not.toHaveBeenCalled();
  });

  it('dispose rejects pending requests, terminates the worker and refuses new ones', async () => {
    const worker = new FakeWorker();
    worker.silent = true;
    const { connection, onReset } = setup({ createWorker: () => worker });
    const pending = connection.request('drop', { notebookId: 'nb' });
    connection.dispose();
    connection.dispose();
    await expect(pending).rejects.toThrow('search: disposed');
    expect(worker.terminated).toBe(true);
    await expect(connection.request('drop', { notebookId: 'nb' })).rejects.toThrow(
      'search: disposed',
    );
    worker.emit('error', {});
    expect(onReset).not.toHaveBeenCalled();
  });
});
