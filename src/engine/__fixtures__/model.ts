/**
 * Test-only model kit for engine tests: a `ModelContext` on a fake clock and an in-memory refcounted `DocProvider`.
 * Imported only by `*.test.ts` files.
 */
import * as Y from 'yjs';
import type { Clock } from '@/lib/clock';
import { createIdFactory } from '@/lib/ids';
import { createHlc, createOriginRegistry, type DocProvider, type ModelContext } from '@/model';

export interface MemoryDocs extends DocProvider {
  /** Live docs by id (kept after release so tests can inspect them). */
  readonly docs: Map<string, Y.Doc>;
  refCount(id: string): number;
  readonly readOnly: Set<string>;
  /** Makes `open` of `id` wait until the returned function is called. */
  hold(id: string): () => void;
  /** Makes the next `times` opens of `id` reject (every open when `times` is omitted); a failed open holds no reference. */
  fail(id: string, times?: number): void;
}

export function createMemoryDocs(): MemoryDocs {
  const docs = new Map<string, Y.Doc>();
  const refs = new Map<string, number>();
  const readOnly = new Set<string>();
  const holds = new Map<string, Promise<void>>();
  const failing = new Map<string, number>();
  function doc(id: string): Y.Doc {
    let d = docs.get(id);
    if (d === undefined) {
      d = new Y.Doc({ guid: id });
      docs.set(id, d);
    }
    return d;
  }
  return {
    docs,
    readOnly,
    async open(id) {
      refs.set(id, (refs.get(id) ?? 0) + 1);
      const held = holds.get(id);
      if (held !== undefined) await held;
      const failures = failing.get(id) ?? 0;
      if (failures > 0) {
        failing.set(id, failures - 1);
        refs.set(id, (refs.get(id) ?? 0) - 1);
        throw new Error(`open failed: ${id}`);
      }
      return doc(id);
    },
    retain(id) {
      refs.set(id, (refs.get(id) ?? 0) + 1);
    },
    release(id) {
      const n = (refs.get(id) ?? 0) - 1;
      if (n < 0) throw new Error(`over-release: ${id}`);
      refs.set(id, n);
    },
    isReadOnly: (id) => readOnly.has(id),
    refCount: (id) => refs.get(id) ?? 0,
    hold(id) {
      let release = (): void => undefined;
      holds.set(
        id,
        new Promise<void>((resolve) => {
          release = () => {
            holds.delete(id);
            resolve();
          };
        }),
      );
      return () => {
        release();
      };
    },
    fail(id, times = Infinity) {
      failing.set(id, times);
    },
  };
}

/** `clock` is the test's fake clock (`createFakeClock` from `@/test/data`). */
export function createModelKit<C extends Clock>(docs: DocProvider, clock: C) {
  const hlc = createHlc({ clock });
  const ids = createIdFactory();
  const model: ModelContext = {
    origins: createOriginRegistry(),
    hlc,
    clock,
    ids,
    deviceId: 'dev-test',
    isReadOnly: (id) => docs.isReadOnly(id),
  };
  return { clock, hlc, ids, model };
}
