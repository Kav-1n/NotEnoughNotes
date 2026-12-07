/**
 * Engine registries (ARCHITECTURE §6.5). Imports only types and `lib`, never engine core, so composition step 3 can
 * create them eagerly while the engine itself stays in the lazy editor chunk.
 */
import { createEmitter } from '@/lib/emitter';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type {
  BackgroundFactory,
  BackgroundKind,
  EngineExtensionFactory,
  EngineExtensionRegistry,
  ItemKind,
  ItemKindRegistry,
  PageBackgroundRegistry,
  StrokeFilterFactory,
  StrokeFilterRegistry,
  ToolFactory,
  ToolId,
  ToolRegistry,
} from '../types';

export interface RegistryOptions {
  /** Defaults to `import.meta.env.MODE !== 'production'`: duplicate ids throw instead of being ignored. */
  readonly strict?: boolean;
}

function isStrict(options: RegistryOptions | undefined): boolean {
  return options?.strict ?? import.meta.env.MODE !== 'production';
}

const VALID_ID = /^[a-z][a-zA-Z0-9]*(?:[.:-][a-zA-Z0-9]+)*$/;

/**
 * An ordered id → value map with the shared id rules: ids are non-empty camel/dotted tokens, duplicates throw in
 * development (and are ignored with a warning in production), and each `Unsubscribe` runs once.
 */
function createOrderedMap<V>(what: string, strict: boolean) {
  const entries = new Map<string, V>();
  const emitter = createEmitter();
  let cache: readonly (readonly [string, V])[] | null = null;

  return {
    register(id: string, value: V): Unsubscribe {
      if (!VALID_ID.test(id)) {
        throw new Error(`Invalid ${what} id: ${JSON.stringify(id)}`);
      }
      if (entries.has(id)) {
        if (strict) {
          throw new Error(`Duplicate ${what} id: ${id}`);
        }
        console.warn(`[registries] duplicate ${what} id ignored: ${id}`);
        return () => undefined;
      }
      entries.set(id, value);
      cache = null;
      emitter.emit();
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        if (entries.get(id) === value) {
          entries.delete(id);
          cache = null;
          emitter.emit();
        }
      };
    },
    get(id: string): V | undefined {
      return entries.get(id);
    },
    ids(): string[] {
      return [...entries.keys()];
    },
    entries(): readonly (readonly [string, V])[] {
      cache ??= Object.freeze(
        [...entries].map(([id, value]) => Object.freeze([id, value] as const)),
      );
      return cache;
    },
    subscribe(cb: () => void): Unsubscribe {
      return emitter.subscribe(cb);
    },
  };
}

export function createToolRegistry(options?: RegistryOptions): ToolRegistry {
  const map = createOrderedMap<ToolFactory>('tool', isStrict(options));
  return {
    register: (id: ToolId, factory: ToolFactory) => map.register(id, factory),
    ids: () => map.ids(),
    get: (id: ToolId) => map.get(id),
    subscribe: (cb) => map.subscribe(cb),
  };
}

export function createStrokeFilterRegistry(options?: RegistryOptions): StrokeFilterRegistry {
  const map = createOrderedMap<StrokeFilterFactory>('stroke filter', isStrict(options));
  return {
    register: (id, factory) => map.register(id, factory),
    ids: () => map.ids(),
    entries: () => map.entries(),
  };
}

export function createEngineExtensionRegistry(options?: RegistryOptions): EngineExtensionRegistry {
  const map = createOrderedMap<EngineExtensionFactory>('engine extension', isStrict(options));
  return {
    register: (id, factory) => map.register(id, factory),
    ids: () => map.ids(),
    entries: () => map.entries(),
  };
}

export function createItemKindRegistry(options?: RegistryOptions): ItemKindRegistry {
  const map = createOrderedMap<ItemKind>('item kind', isStrict(options));
  return {
    register: (kind: ItemKind) => map.register(kind.kind, kind),
    get: (kind) => map.get(kind),
    kinds: () => map.ids(),
    subscribe: (cb) => map.subscribe(cb),
  };
}

/**
 * Background registry with a stack per kind (N3): the newest registration wins and its `Unsubscribe` restores the
 * previous one, wherever it sits in the stack.
 */
export function createBackgroundRegistry(): PageBackgroundRegistry {
  const stacks: Record<BackgroundKind, { readonly factory: BackgroundFactory }[]> = {
    template: [],
    pdf: [],
  };
  const emitter = createEmitter();
  return {
    register(kind: BackgroundKind, factory: BackgroundFactory): Unsubscribe {
      const entry = { factory };
      const stack = stacks[kind];
      stack.push(entry);
      emitter.emit();
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        const index = stack.indexOf(entry);
        if (index >= 0) {
          const wasTop = index === stack.length - 1;
          stack.splice(index, 1);
          if (wasTop) {
            emitter.emit();
          }
        }
      };
    },
    current(kind: BackgroundKind): BackgroundFactory | null {
      const stack = stacks[kind];
      return stack[stack.length - 1]?.factory ?? null;
    },
    subscribe(cb: () => void): Unsubscribe {
      return emitter.subscribe(cb);
    },
  };
}
