import { createEmitter, type Unsubscribe } from '@/lib/emitter';

export type StorageActionKind = 'emptyTrash' | 'removeModel';

export interface StorageActions {
  register(kind: StorageActionKind, run: () => Promise<void>): Unsubscribe;
}

export interface StorageActionsController {
  readonly storageActions: StorageActions;
  get(kind: StorageActionKind): (() => Promise<void>) | undefined;
  subscribe(cb: () => void): Unsubscribe;
  dispose(): void;
}

/**
 * Storage-full recovery action registry (`src/app/services/storageActions.ts`; B2w §3).
 * - B9 registers `'emptyTrash'` lazily; B10 registers `'removeModel'`; B2w registers neither.
 * - A second registration of the same kind replaces the first, and each returned `Unsubscribe`
 *   removes only its own registration.
 */
export function createStorageActionsController(): StorageActionsController {
  interface ActionEntry {
    readonly token: symbol;
    readonly run: () => Promise<void>;
  }

  const map = new Map<StorageActionKind, ActionEntry>();
  const emitter = createEmitter();
  let disposed = false;

  return {
    storageActions: {
      register(kind: StorageActionKind, run: () => Promise<void>): Unsubscribe {
        const token = Symbol(kind);
        map.set(kind, { token, run });
        if (!disposed) {
          emitter.emit();
        }
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          const current = map.get(kind);
          if (current?.token === token) {
            map.delete(kind);
            if (!disposed) {
              emitter.emit();
            }
          }
        };
      },
    },

    get(kind: StorageActionKind): (() => Promise<void>) | undefined {
      return map.get(kind)?.run;
    },

    subscribe(cb: () => void): Unsubscribe {
      return emitter.subscribe(cb);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      map.clear();
      emitter.clear();
    },
  };
}
