/**
 * The action registry (ARCHITECTURE §6.6). One registry per app (created at composition step 3); each editor engine
 * registers its own actions on creation and removes them on destroy.
 */
import { createEmitter } from '@/lib/emitter';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Action, ActionContext, ActionId, ActionRegistry, AnyAction, Shortcut } from './types';

export interface ActionRegistryOptions {
  /** Defaults to `import.meta.env.MODE !== 'production'`: duplicate ids throw instead of being ignored. */
  readonly strict?: boolean;
  /** Called when an action's `enabled`, `checked` or `run` throws (default: `console.error`). */
  readonly onError?: (error: unknown, id: ActionId) => void;
}

export function createActionRegistry(options: ActionRegistryOptions = {}): ActionRegistry {
  const strict = options.strict ?? import.meta.env.MODE !== 'production';
  const onError =
    options.onError ??
    ((error: unknown, id: ActionId): void => {
      console.error(`[actions] ${id} failed`, error);
    });
  const actions = new Map<ActionId, AnyAction>();
  const emitter = createEmitter();
  let listCache: readonly AnyAction[] | null = null;

  const notify = (): void => {
    emitter.emit();
  };

  return {
    register<A>(action: Action<A>): Unsubscribe {
      if (actions.has(action.id)) {
        if (strict) {
          throw new Error(`Duplicate action id: ${action.id}`);
        }
        console.warn(`[actions] duplicate id ignored: ${action.id}`);
        return () => undefined;
      }
      const stored = action as unknown as AnyAction;
      actions.set(action.id, stored);
      listCache = null;
      notify();
      let active = true;
      return () => {
        if (!active) {
          return;
        }
        active = false;
        if (actions.get(action.id) === stored) {
          actions.delete(action.id);
          listCache = null;
          notify();
        }
      };
    },

    get(id: ActionId): AnyAction | undefined {
      return actions.get(id);
    },

    list(): readonly AnyAction[] {
      listCache ??= Object.freeze([...actions.values()]);
      return listCache;
    },

    async invoke(id: ActionId, ctx: ActionContext, args?: unknown): Promise<boolean> {
      const action = actions.get(id);
      if (action === undefined) {
        return false;
      }
      try {
        if (!action.enabled(ctx)) {
          return false;
        }
        await action.run(ctx, args as never);
        return true;
      } catch (error: unknown) {
        onError(error, id);
        return false;
      }
    },

    changed: notify,

    subscribe(cb: () => void): Unsubscribe {
      return emitter.subscribe(cb);
    },
  };
}

/** `aria-keyshortcuts` value for an action's shortcuts (`Meta+Z Meta+Shift+Z`), or `undefined` without any. */
export function ariaKeyShortcuts(
  shortcuts: readonly Shortcut[] | undefined,
  platform: 'apple' | 'other' = 'apple',
): string | undefined {
  if (shortcuts === undefined || shortcuts.length === 0) {
    return undefined;
  }
  return shortcuts
    .map((s) => {
      const parts: string[] = [];
      if (s.mod === true) {
        parts.push(platform === 'apple' ? 'Meta' : 'Control');
      }
      if (s.alt === true) {
        parts.push('Alt');
      }
      if (s.shift === true) {
        parts.push('Shift');
      }
      parts.push(ariaKey(s.key));
      return parts.join('+');
    })
    .join(' ');
}

function ariaKey(key: string): string {
  if (key === ' ') {
    return 'Space';
  }
  if (key === '+') {
    return 'Plus';
  }
  return key.length === 1 ? key.toUpperCase() : key;
}
