/**
 * The search boot and its lazy wire (B10 item 1; B4-fix ruling 7): compose boots search after step 7, the wire chunk
 * sets `services.search` and registers the Library results, and the editor installer wires synchronously when it
 * mounts first. The client and the results binding are fakes here (`client.test.ts`, `SearchResults.test.tsx`).
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  bootSearch,
  searchBoot,
  type SearchBootOptions,
  type SearchBootServices,
  type SearchResultsComponent,
} from './boot';
import type { SearchClientDeps } from './client';
import type { RecognitionStatusLike, SearchResultsDeps } from './types';
import { ensureSearch, wireSearch } from './wire';

interface MadeClient {
  readonly deps: SearchClientDeps;
  readonly dispose: Mock<() => void>;
}

const made = vi.hoisted(() => ({
  clients: [] as MadeClient[],
  results: [] as SearchResultsDeps[],
}));

vi.mock('./client', () => ({
  createSearchClient: (deps: SearchClientDeps) => {
    const client: MadeClient = { deps, dispose: vi.fn() };
    made.clients.push(client);
    return client;
  },
}));

vi.mock('./ui/bindResults', () => ({
  bindSearchResults: (deps: SearchResultsDeps) => {
    made.results.push(deps);
    return function LibrarySearchResults() {
      return null;
    };
  },
}));

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  made.clients.length = 0;
  made.results.length = 0;
});

function fakeServices(): SearchBootServices {
  return {
    docStore: {},
    store: {},
    model: {},
    library: { accessor: {} },
    session: {},
    scheduler: {},
    clock: {},
  } as unknown as SearchBootServices;
}

function fakeOptions() {
  const unregister = vi.fn();
  const registered: SearchResultsComponent[] = [];
  const options: SearchBootOptions = {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    registerResults: (component) => {
      registered.push(component);
      return unregister;
    },
    coverColor: () => '#9373D1',
  };
  return { options, registered, unregister };
}

function boot(services: SearchBootServices, options: SearchBootOptions): () => void {
  const cleanup = bootSearch(services, options);
  cleanups.push(cleanup);
  return cleanup;
}

/** Lets the boot's `import('./wire')` settle. */
async function chunkSettled(): Promise<void> {
  await import('./wire');
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('search boot and wire (B10 item 1)', () => {
  it('sets services.search and registers the Library results when the wire chunk arrives', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    boot(services, options);
    expect(services.search).toBeUndefined();
    await vi.waitFor(() => {
      expect(services.search).toBeDefined();
    });
    expect(made.clients).toHaveLength(1);
    expect(services.search).toBe(made.clients[0]);
    expect(registered).toHaveLength(1);
    const deps = made.clients[0]?.deps;
    expect(deps?.createWorker).toBe(options.createWorker);
    expect(deps?.library).toBe(services.library);
    expect(deps?.scheduler).toBe(services.scheduler);
    expect(made.results[0]?.search).toBe(services.search);
    expect(made.results[0]?.library).toBe(services.library);
    expect(made.results[0]?.coverColor).toBe(options.coverColor);
  });

  it('cleans up once: unregisters the results, disposes the client and removes services.search', async () => {
    const services = fakeServices();
    const { options, unregister } = fakeOptions();
    const cleanup = boot(services, options);
    await vi.waitFor(() => {
      expect(services.search).toBeDefined();
    });
    const client = made.clients[0];
    cleanup();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(client?.dispose).toHaveBeenCalledTimes(1);
    expect(services.search).toBeUndefined();
    expect(searchBoot()).toBeNull();
    cleanup();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(client?.dispose).toHaveBeenCalledTimes(1);
  });

  it('wires nothing when compose cleans up before the chunk arrives', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    const cleanup = boot(services, options);
    cleanup();
    await chunkSettled();
    expect(made.clients).toEqual([]);
    expect(registered).toEqual([]);
    expect(services.search).toBeUndefined();
    expect(ensureSearch()).toBeUndefined();
  });

  it('ensureSearch wires the live boot synchronously, once (a deep link mounts the editor first)', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    boot(services, options);
    const search = ensureSearch();
    expect(search).toBeDefined();
    expect(services.search).toBe(search);
    expect(registered).toHaveLength(1);
    expect(ensureSearch()).toBe(search);
    await chunkSettled();
    expect(made.clients).toHaveLength(1);
    expect(registered).toHaveLength(1);
    expect(services.search).toBe(search);
  });

  it('ensureSearch gives undefined without a boot (editor fixtures)', () => {
    expect(searchBoot()).toBeNull();
    expect(ensureSearch()).toBeUndefined();
  });

  it('wireSearch gives nothing for a boot that was cleaned up', () => {
    const services = fakeServices();
    const { options } = fakeOptions();
    const cleanup = boot(services, options);
    const stale = searchBoot();
    cleanup();
    expect(stale).not.toBeNull();
    if (stale !== null) expect(wireSearch(stale)).toBeUndefined();
    expect(made.clients).toEqual([]);
  });

  it('the Library results read services.recognition live (its wire may land later)', () => {
    const services = fakeServices();
    const { options } = fakeOptions();
    boot(services, options);
    ensureSearch();
    const deps = made.results[0];
    expect(deps).toBeDefined();
    expect(deps?.recognition).toBeUndefined();
    const recognition = { downloadBytes: 1 } as RecognitionStatusLike;
    (services as { recognition?: RecognitionStatusLike }).recognition = recognition;
    expect(deps?.recognition).toBe(recognition);
  });

  it('a newer boot replaces the older one, whose cleanup leaves it alone', () => {
    const first = fakeServices();
    const second = fakeServices();
    const cleanupFirst = boot(first, fakeOptions().options);
    boot(second, fakeOptions().options);
    expect(searchBoot()?.services).toBe(second);
    cleanupFirst();
    expect(searchBoot()?.services).toBe(second);
    expect(ensureSearch()).toBe(second.search);
    expect(first.search).toBeUndefined();
  });
});
