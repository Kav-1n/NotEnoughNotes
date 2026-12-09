/**
 * The recognition boot and its lazy wire (B10 items 9 and 11; B4-fix ruling 7): compose boots recognition after step
 * 7, the wire chunk sets `services.recognition` and fills the Settings slot, and the editor installer wires
 * synchronously when it mounts first. The client and the card binding are fakes here (`client.test.ts`,
 * `RecognitionCard.test.tsx`).
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  bootRecognition,
  recognitionBoot,
  type RecognitionBootOptions,
  type RecognitionBootServices,
  type RecognitionCardComponent,
} from './boot';
import type { RecognitionClientDeps } from './client';
import type { RecognitionClient } from './types';
import { ensureRecognition, wireRecognition } from './wire';

interface MadeClient {
  readonly deps: RecognitionClientDeps;
  readonly dispose: Mock<() => void>;
}

const made = vi.hoisted(() => ({
  clients: [] as MadeClient[],
  cards: [] as unknown[],
}));

vi.mock('./client', () => ({
  createRecognitionClient: (deps: RecognitionClientDeps) => {
    const client: MadeClient = { deps, dispose: vi.fn() };
    made.clients.push(client);
    return client;
  },
}));

vi.mock('./ui/bindCard', () => ({
  bindRecognitionCard: (client: unknown) => {
    made.cards.push(client);
    return function SettingsRecognitionCard() {
      return null;
    };
  },
}));

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  made.clients.length = 0;
  made.cards.length = 0;
});

function fakeServices(): RecognitionBootServices {
  return {
    device: {},
    scheduler: {},
    clock: {},
    store: {},
    docStore: {},
    model: {},
    library: { accessor: {} },
    session: {},
    idle: {},
  } as unknown as RecognitionBootServices;
}

function fakeOptions(win: RecognitionBootOptions['win'] = fakeWindow()) {
  const unregister = vi.fn();
  const registered: RecognitionCardComponent[] = [];
  const options: RecognitionBootOptions = {
    createWorker: () => {
      throw new Error('no worker in this test');
    },
    win,
    registerCard: (component) => {
      registered.push(component);
      return unregister;
    },
  };
  return { options, registered, unregister };
}

function fakeWindow(caches?: RecognitionClientDeps['caches']) {
  const win = {
    location: { href: 'https://notes.example/deep/link?x=1#/n/abc' },
    navigator: { onLine: true },
    ...(caches === undefined ? {} : { caches }),
  };
  return win;
}

function boot(services: RecognitionBootServices, options: RecognitionBootOptions): () => void {
  const cleanup = bootRecognition(services, options);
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

describe('recognition boot and wire (B10 items 9 and 11)', () => {
  it('sets services.recognition and fills the Settings slot when the wire chunk arrives', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    boot(services, options);
    expect(services.recognition).toBeUndefined();
    await vi.waitFor(() => {
      expect(services.recognition).toBeDefined();
    });
    expect(made.clients).toHaveLength(1);
    expect(services.recognition).toBe(made.clients[0]);
    expect(registered).toHaveLength(1);
    expect(made.cards).toEqual([services.recognition]);
    const deps = made.clients[0]?.deps;
    expect(deps?.createWorker).toBe(options.createWorker);
    expect(deps?.device).toBe(services.device);
    expect(deps?.idle).toBe(services.idle);
  });

  it('takes our origin plus BASE_URL, the live connection state and caches from the window (R5)', () => {
    const services = fakeServices();
    const win = fakeWindow();
    boot(services, fakeOptions(win).options);
    ensureRecognition();
    const deps = made.clients[0]?.deps;
    expect(deps?.baseUrl).toBe(new URL(import.meta.env.BASE_URL, 'https://notes.example/').href);
    expect(deps?.caches).toBeNull();
    expect(deps?.online()).toBe(true);
    win.navigator.onLine = false;
    expect(deps?.online()).toBe(false);
  });

  it('passes the window’s caches when the context has them', () => {
    const caches = { open: vi.fn(), delete: vi.fn() } as unknown as RecognitionClientDeps['caches'];
    boot(fakeServices(), fakeOptions(fakeWindow(caches)).options);
    ensureRecognition();
    expect(made.clients[0]?.deps.caches).toBe(caches);
  });

  it('reads services.search live (the search wire may land later)', () => {
    const services = fakeServices();
    boot(services, fakeOptions().options);
    ensureRecognition();
    const deps = made.clients[0]?.deps;
    expect(deps).toBeDefined();
    expect(deps?.search).toBeUndefined();
    const search = { isHolder: () => true } as unknown as RecognitionClientDeps['search'];
    (services as { search?: RecognitionClientDeps['search'] }).search = search;
    expect(deps?.search).toBe(search);
  });

  it('cleans up once: empties the slot, disposes the client and removes services.recognition', async () => {
    const services = fakeServices();
    const { options, unregister } = fakeOptions();
    const cleanup = boot(services, options);
    await vi.waitFor(() => {
      expect(services.recognition).toBeDefined();
    });
    const client = made.clients[0];
    cleanup();
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(client?.dispose).toHaveBeenCalledTimes(1);
    expect(services.recognition).toBeUndefined();
    expect(recognitionBoot()).toBeNull();
    cleanup();
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('wires nothing when compose cleans up before the chunk arrives', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    const cleanup = boot(services, options);
    const stale = recognitionBoot();
    cleanup();
    await chunkSettled();
    expect(made.clients).toEqual([]);
    expect(registered).toEqual([]);
    expect(services.recognition).toBeUndefined();
    expect(ensureRecognition()).toBeUndefined();
    if (stale !== null) expect(wireRecognition(stale)).toBeUndefined();
  });

  it('ensureRecognition wires the live boot synchronously, once (a deep link mounts the editor first)', async () => {
    const services = fakeServices();
    const { options, registered } = fakeOptions();
    boot(services, options);
    const recognition: RecognitionClient | undefined = ensureRecognition();
    expect(recognition).toBeDefined();
    expect(services.recognition).toBe(recognition);
    expect(ensureRecognition()).toBe(recognition);
    await chunkSettled();
    expect(made.clients).toHaveLength(1);
    expect(registered).toHaveLength(1);
    expect(services.recognition).toBe(recognition);
  });

  it('ensureRecognition gives undefined without a boot (editor fixtures)', () => {
    expect(recognitionBoot()).toBeNull();
    expect(ensureRecognition()).toBeUndefined();
  });
});
