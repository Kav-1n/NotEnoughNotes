export interface LibrarySeam<T> {
  readonly get: () => T | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly register: (next: T) => () => void;
}

/** A single-slot registry that later tasks fill (B4, B6, B7, B10, B11w, B12); `null` while unfilled. */
export function createLibrarySeam<T>(): LibrarySeam<T> {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: T | null): void => {
    value = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    register: (next) => {
      publish(next);
      return () => {
        if (value === next) publish(null);
      };
    },
  };
}
