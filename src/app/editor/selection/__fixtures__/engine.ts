/**
 * A fake engine for the selection UI's component tests (imported only by `*.test.tsx` files). It imports no test
 * runner, so it holds to the rule that only tests import `src/test/**`.
 * - It serves the `selection`, `status` and `page` topics. A test swaps one with `set`, which notifies its subscribers.
 * - Its runtime view has a camera that maps page pt to client px 1:1 plus a scroll offset (`scroll` moves it and
 *   notifies), and a list of three pages.
 * - `runtimeOf` stands in for `engineRuntime` through `vi.mock('@/engine/core/engine', …)`.
 */
import type {
  Engine,
  EngineSnapshots,
  PageSnapshot,
  SelectionSnapshot,
  StatusSnapshot,
} from '@/engine';
import type { RuntimeView } from '../hooks';

type FakeTopic = 'selection' | 'status' | 'page';
type Snapshots = { -readonly [K in FakeTopic]: EngineSnapshots[K] };

export const PAGE_IDS: readonly string[] = ['p1', 'p2', 'p3'];

/** The box most tests select: page pt, on `p1`; the camera draws it at the same client px until it scrolls. */
export const BOX = { x: 100, y: 200, w: 200, h: 100 } as const;

export const EMPTY_SELECTION: SelectionSnapshot = {
  empty: true,
  pageId: null,
  strokeIds: [],
  itemIds: [],
  bounds: null,
  kinds: [],
  hasInk: false,
  hasPen: false,
  highlighterOnly: false,
  penWidth: null,
  inkColor: null,
  shape: null,
  phase: 'idle',
  preview: null,
  shapeDraft: null,
  filtersActive: false,
};

/** One 2 pt pen stroke selected inside `BOX` on `p1`. */
export function inkSelection(overrides: Partial<SelectionSnapshot> = {}): SelectionSnapshot {
  return {
    ...EMPTY_SELECTION,
    empty: false,
    pageId: 'p1',
    strokeIds: ['s1'],
    bounds: BOX,
    hasInk: true,
    hasPen: true,
    penWidth: 2,
    ...overrides,
  };
}

/** One image selected inside `BOX` on `p1`. */
export function imageSelection(overrides: Partial<SelectionSnapshot> = {}): SelectionSnapshot {
  return {
    ...EMPTY_SELECTION,
    empty: false,
    pageId: 'p1',
    itemIds: ['i1'],
    kinds: ['image'],
    bounds: BOX,
    ...overrides,
  };
}

export const EDITABLE_STATUS: StatusSnapshot = {
  mounted: true,
  readOnly: false,
  localEditCount: 0,
  decodeFailures: 0,
  pageUnavailable: false,
};

export const READ_ONLY_STATUS: StatusSnapshot = { ...EDITABLE_STATUS, readOnly: true };

export interface FakeEngine {
  readonly engine: Engine;
  readonly runtime: RuntimeView;
  /** Replaces a topic's snapshot and notifies its subscribers (wrap it in `act`). */
  set<K extends FakeTopic>(topic: K, snap: Snapshots[K]): void;
  /** Scrolls the camera by (dx, dy) client px and notifies its subscribers (wrap it in `act`). */
  scroll(dx: number, dy: number): void;
  /** How many subscribers a topic (or the camera) has now. */
  listeners(topic: FakeTopic | 'camera'): number;
}

const runtimes = new WeakMap<Engine, RuntimeView>();

/** The runtime view of a fake engine (`engineRuntime`'s stand-in); `undefined` for any other engine. */
export function runtimeOf(engine: Engine): RuntimeView | undefined {
  return runtimes.get(engine);
}

export function createFakeEngine(initial: Partial<Snapshots> = {}): FakeEngine {
  const snaps: Snapshots = {
    selection: initial.selection ?? EMPTY_SELECTION,
    status: initial.status ?? EDITABLE_STATUS,
    page:
      initial.page ??
      ({ index: 0, total: PAGE_IDS.length, pageId: PAGE_IDS[0] ?? null } satisfies PageSnapshot),
  };
  const subscribers = new Map<string, Set<() => void>>();
  const listen = (topic: string, cb: () => void): (() => void) => {
    const set = subscribers.get(topic) ?? new Set<() => void>();
    subscribers.set(topic, set);
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  };
  const emit = (topic: string): void => {
    for (const cb of [...(subscribers.get(topic) ?? [])]) cb();
  };
  const offset = { x: 0, y: 0 };
  const pages = PAGE_IDS.map((id) => ({ id }));
  const runtime: RuntimeView = {
    camera: {
      toClient: (pageId, at) =>
        PAGE_IDS.includes(pageId) ? { x: at.x + offset.x, y: at.y + offset.y } : null,
      subscribe: (cb) => listen('camera', cb),
    },
    pages: { list: () => pages },
  };
  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    subscribe: (topic: string, cb: () => void) => listen(topic, cb),
    getSnapshot: (topic: string) => {
      if (topic === 'selection' || topic === 'status' || topic === 'page') return snaps[topic];
      throw new Error(`The fake engine has no '${topic}' topic`);
    },
  } as unknown as Engine;
  runtimes.set(engine, runtime);
  return {
    engine,
    runtime,
    set: (topic, snap) => {
      snaps[topic] = snap;
      emit(topic);
    },
    scroll: (dx, dy) => {
      offset.x += dx;
      offset.y += dy;
      emit('camera');
    },
    listeners: (topic) => subscribers.get(topic)?.size ?? 0,
  };
}
