import type { Engine } from '@/engine';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { ImagesSnapshot } from './types';

export const INITIAL_IMAGES_SNAPSHOT: ImagesSnapshot = { cropping: null, revision: 0 };

export interface ImagesState {
  subscribe(cb: () => void): Unsubscribe;
  getSnapshot(): ImagesSnapshot;
}

export interface MutableImagesState extends ImagesState {
  set(patch: Partial<ImagesSnapshot>): void;
}

export function createImagesState(onChange: () => void): MutableImagesState {
  let snapshot = INITIAL_IMAGES_SNAPSHOT;
  const listeners = new Set<() => void>();
  return {
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getSnapshot: () => snapshot,
    set(patch) {
      const next = { ...snapshot, ...patch };
      if (
        (Object.keys(next) as (keyof ImagesSnapshot)[]).every((k) =>
          Object.is(next[k], snapshot[k]),
        )
      ) {
        return;
      }
      snapshot = next;
      onChange();
      for (const l of [...listeners]) l();
    },
  };
}

const states = new WeakMap<Engine, ImagesState>();
const controllers = new WeakMap<Engine, unknown>();

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- typed call-site cast seam
export function bindImages<C>(engine: Engine, state: ImagesState, controller: C): () => void {
  states.set(engine, state);
  controllers.set(engine, controller);
  return () => {
    states.delete(engine);
    controllers.delete(engine);
  };
}

/** `null` before the extension factory runs and after `destroy()`. */
export function imagesStateOf(engine: Engine): ImagesState | null {
  return states.get(engine) ?? null;
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- typed call-site cast seam
export function imagesControllerOfRaw<C>(engine: Engine): C | null {
  return (controllers.get(engine) as C | undefined) ?? null;
}
