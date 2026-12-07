/**
 * Action types, exactly ADR-0006 §5 and ARCHITECTURE §6.6 (as amended 2026-12-07).
 *
 * Type-only and free of engine core, so `app/compose` can import `engine/actions` eagerly.
 */
import type { Unsubscribe } from '@/lib/pure/geometry';

/** `'history.undo'`, `'tool.select:pen'`, `'preset.apply:3'`, … */
export type ActionId = string;

export type ActionGroup =
  | 'history'
  | 'tools'
  | 'presets'
  | 'edit'
  | 'view'
  | 'pages'
  | 'find'
  | 'notebook'
  | 'app'
  | 'text';

/**
 * One keyboard shortcut (PRD §6.3). `key` is a `KeyboardEvent.key` value (`'z'`, `'='`, `'PageDown'`, `'ArrowUp'`).
 * `mod` is ⌘ on Apple keyboards and Ctrl elsewhere; B12's keymap matches and displays it.
 */
export interface Shortcut {
  readonly key: string;
  readonly mod?: boolean;
  readonly shift?: boolean;
  readonly alt?: boolean;
}

export interface ActionContext {
  readonly screen: 'library' | 'editor' | 'settings' | 'onboarding';
  readonly source: 'toolbar' | 'menu' | 'radial' | 'gesture' | 'pencil' | 'keyboard' | 'palette';
  /** Client coordinates (`clientX`/`clientY`) for positional actions, menus and palettes. */
  readonly point?: { readonly x: number; readonly y: number };
}

export interface Action<A = void> {
  readonly id: ActionId;
  /** Label for buttons, menus, the cheat sheet and `aria-label`. */
  readonly title: string;
  /** Icon name; `ui` maps it to a Lucide icon (narrowed by U1 `isIconName`), so `engine` never imports `ui/`. */
  readonly icon?: string;
  readonly group: ActionGroup;
  /** PRD §6.3 defaults. */
  readonly shortcuts?: readonly Shortcut[];
  /** Also runs while focus is in an editable element. */
  readonly inEditable?: boolean;
  /** Shortcut shown, handled natively (⌘B/⌘I/⌘U in a text box). */
  readonly displayOnly?: boolean;
  enabled(ctx: ActionContext): boolean;
  checked?(ctx: ActionContext): boolean;
  run(ctx: ActionContext, args: A): void | Promise<void>;
}

/** An action of any argument type, as the registry stores it. */
export type AnyAction = Action<never>;

export interface ActionRegistry {
  /** Duplicate ids throw in development (and keep the first registration in production). */
  register<A>(action: Action<A>): Unsubscribe;
  get(id: ActionId): AnyAction | undefined;
  list(): readonly AnyAction[];
  /** `false` if the action is missing or disabled (or its `run` threw). */
  invoke(id: ActionId, ctx: ActionContext, args?: unknown): Promise<boolean>;
  /** Owners call it when `enabled`/`checked` may have changed. */
  changed(): void;
  subscribe(cb: () => void): Unsubscribe;
}
