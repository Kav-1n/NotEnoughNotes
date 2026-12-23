/**
 * Memoised dynamic-import loader for on-demand chunks (T14l).
 *
 * - `peek()` returns the resolved value synchronously once loaded, or `null` while cold/loading.
 * - `load()` shares one in-flight promise, never rejects, and clears its memo on rejection or
 *   invalid resolution (for example `vite:preloadError` prevented, which resolves `undefined`),
 *   so the next call retries.
 */
export interface LazyModule<T> {
  peek(): T | null;
  load(): Promise<T | null>;
}

export function createLazyModule<T>(
  importer: () => Promise<T>,
  validate?: (value: unknown) => boolean,
): LazyModule<T> {
  let loaded: T | null = null;
  let pending: Promise<T | null> | null = null;

  return {
    peek: () => loaded,
    load: () => {
      if (loaded !== null) return Promise.resolve(loaded);
      if (pending === null) {
        let raw: Promise<T>;
        try {
          raw = importer();
        } catch {
          return Promise.resolve(null);
        }
        pending = raw.then(
          (value: unknown) => {
            const ok = validate
              ? validate(value)
              : value !== null && value !== undefined && typeof value === 'object';
            if (!ok) {
              pending = null;
              return null;
            }
            loaded = value as T;
            return loaded;
          },
          () => {
            pending = null;
            return null;
          },
        );
      }
      return pending;
    },
  };
}
