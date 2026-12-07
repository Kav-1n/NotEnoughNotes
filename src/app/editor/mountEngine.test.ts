// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../services';

const created: Record<string, unknown>[] = [];
const engineStatus = { mounted: true, localEditCount: 0 };
const refuseWrites = vi.fn();
const destroy = vi.fn(() => Promise.resolve());

vi.mock('@/engine', () => ({
  createEngine(deps: Record<string, unknown>) {
    created.push(deps);
    return {
      mount: () => Promise.resolve(),
      destroy,
      subscribe: () => () => undefined,
      getSnapshot: () => engineStatus,
    };
  },
}));
vi.mock('@/engine/core/engine', () => ({
  engineRuntime: () => ({
    camera: { state: () => ({ pageId: 'pg-a', zoom: 2 }) },
    router: () => null,
    refreshStorageState: () => undefined,
    refuseWrites,
  }),
}));
vi.mock('./installs', () => ({ installEditor: () => () => undefined }));

const { mountEngine } = await import('./mountEngine');

const stored = { pageId: 'pg-a', zoom: 2, topPt: 120, openedAt: 1 };
const touchModified = vi.fn();
let entry: { deletedAt?: unknown } | null;

function services(): AppServices {
  return {
    device: {
      get: () => ({ nb1: stored }),
      set: () => Promise.resolve(),
    },
    docStore: {
      isReadOnly: () => false,
      onBeforeFlush: () => () => undefined,
      subscribe: () => () => undefined,
    },
    library: { accessor: { touchModified, notebooks: { get: () => entry } } },
    bridge: { onVisibility: () => () => undefined },
    prefs: { accessor: {} },
    clock: { now: () => 1 },
  } as unknown as AppServices;
}

function mount(pageId: string | undefined) {
  return mountEngine({
    services: services(),
    notebookId: 'nb1',
    pageId,
    container: document.createElement('div'),
    announce: vi.fn(),
  });
}

beforeEach(() => {
  created.length = 0;
  entry = {};
  engineStatus.localEditCount = 0;
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('mountEngine initial view', () => {
  it('restores the saved camera when ?page= is absent or equals the saved pageId', () => {
    mount(undefined);
    mount('pg-a');
    expect(created[0]?.initial).toEqual({ camera: stored });
    expect(created[1]?.initial).toEqual({ camera: stored });
  });

  it('opens the requested page without the saved zoom when ?page= differs', () => {
    mount('pg-b');
    expect(created[0]?.initial).toEqual({ pageId: 'pg-b' });
  });
});

describe('mountEngine close', () => {
  it('refuses in-flight writes when discarding', async () => {
    await mount(undefined).close(false, true);
    expect(refuseWrites).toHaveBeenCalledTimes(1);
    await mount(undefined).close(false);
    expect(refuseWrites).toHaveBeenCalledTimes(1);
  });

  it('does not bump modified on a trashed notebook', async () => {
    const session = mount(undefined);
    engineStatus.localEditCount = 1;
    entry = { deletedAt: { ms: 1, counter: 0 } };
    await session.close(false);
    expect(touchModified).not.toHaveBeenCalled();
  });

  it('bumps modified on a live notebook after an edit', async () => {
    const session = mount(undefined);
    engineStatus.localEditCount = 1;
    await session.close(false);
    expect(touchModified).toHaveBeenCalledWith('nb1');
  });
});
