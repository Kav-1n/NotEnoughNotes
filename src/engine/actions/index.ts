/** Public surface of `engine/actions` (no engine core; compose imports it eagerly). */
export { createActionRegistry, ariaKeyShortcuts } from './registry';
export type { ActionRegistryOptions } from './registry';
export type {
  Action,
  ActionContext,
  ActionGroup,
  ActionId,
  ActionRegistry,
  AnyAction,
  Shortcut,
} from './types';
