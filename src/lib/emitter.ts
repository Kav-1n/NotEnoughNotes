/**
 * Local structurally equal `Unsubscribe` callback (ARCHITECTURE §6 preamble).
 * Reconciled onto `src/lib/pure/geometry.ts` after wave 1.
 */
export type Unsubscribe = () => void;

export interface Emitter<T = undefined> {
  emit(...args: [T] extends [undefined] ? [event?: undefined] : [event: T]): void;
  subscribe(listener: (event: T) => void): Unsubscribe;
  clear(): void;
}

export interface EmitterOptions {
  readonly onListenerError?: (error: unknown) => void;
}

/**
 * Creates a small synchronous typed event emitter.
 * A throwing listener never prevents subsequent listeners from receiving the event.
 */
export function createEmitter<T = undefined>(options?: EmitterOptions): Emitter<T> {
  const listeners = new Set<(event: T) => void>();

  return {
    emit(...args: [T] extends [undefined] ? [event?: undefined] : [event: T]): void {
      if (listeners.size === 0) {
        return;
      }
      const event = args[0] as T;
      const snapshot = [...listeners];
      for (const listener of snapshot) {
        if (!listeners.has(listener)) {
          continue;
        }
        try {
          listener(event);
        } catch (error: unknown) {
          options?.onListenerError?.(error);
        }
      }
    },

    subscribe(listener: (event: T) => void): Unsubscribe {
      listeners.add(listener);
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        listeners.delete(listener);
      };
    },

    clear(): void {
      listeners.clear();
    },
  };
}
