/**
 * The part of the app keymap that ships in the Library entry (B12 item 6, bundle ruling of 2026-12-08): the
 * `Keymap` types, the inert keymap and `createLazyKeymap`, which holds the window listeners from composition step 5
 * while the matcher (`keymap.ts`), the app actions and the `Gestures & shortcuts` overlay (with the shortcut display
 * form, `format.ts`) load with `import()` once the page is idle after first paint, or on the first keydown, whichever
 * comes first.
 *
 * Before the handler is installed every keydown starts the import and is replayed once it resolves, in order and
 * exactly once (keyups, window blur and a hidden page are replayed behind them, so a Space hold cannot stick). Those
 * keys keep their browser defaults, because nothing can tell yet whether an action will take them, except a plain
 * Escape: the keymap would handle it through its chain, so it is `preventDefault()`ed and replayed, which keeps
 * `OverlayHost` and B3s's selection bar from acting on it as well. After a failed import Escape stays with them.
 *
 * Escape owners (`registerEscapeOwner`) come first, before and after the load: while one claims Escape, the entry
 * leaves it to the focused element, unprevented, and never hands it to the handler. B5's armed text-box handle is
 * one (`src/app/editor/hud/textHandleOwner.ts`): its handle, box and format bar disarm it on Escape, where the
 * chain's `text.stopEditing` would end the edit.
 */
import type { ActionContext } from '@/engine/actions';

export type KeymapPlatform = 'apple' | 'other';
export type KeymapScreen = ActionContext['screen'];

export interface KeymapConflict {
  /** Normalised chord, for example `mod+shift+z`. */
  readonly chord: string;
  readonly ids: readonly [string, string];
}

/** The keymap as `AppServices.keymap` exposes it (B12 region in `src/app/services/types.ts`). */
export interface Keymap {
  /**
   * `apple`: ⌘ is `mod`. Pass it to `formatShortcut` (`format.ts`, `⇧⌘Z` or `Ctrl+Shift+Z`) or to
   * `ariaKeyShortcuts` (`@/engine/actions`, `Meta+Shift+Z` or `Control+Shift+Z`).
   */
  readonly platform: KeymapPlatform;
  /** Chords declared by more than one live action, or claiming a reserved chord (empty until loaded). */
  conflicts(): readonly KeymapConflict[];
  /**
   * While `owns()` returns true, Escape belongs to the focused element, which handles it itself: the keymap neither
   * walks its Escape chain nor calls `preventDefault()`. Returns the function that removes the owner.
   */
  registerEscapeOwner(owns: () => boolean): () => void;
  dispose(): void;
}

/** The `KeyboardEvent` fields the matcher reads; a replayed event is the original, read after its dispatch. */
export interface KeyInput {
  readonly key: string;
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
  readonly isComposing: boolean;
  readonly target: EventTarget | null;
  preventDefault(): void;
}

/** The lazily loaded matcher (`createKeyHandler` in `keymap.ts`), driven by the entry's listeners. */
export interface KeyHandler {
  /** `prevented`: whether the event was already `defaultPrevented` when the entry listener first saw it. */
  keydown(event: KeyInput, prevented: boolean): void;
  keyup(event: Pick<KeyInput, 'key'>): void;
  /** Window blur or a hidden page: ends a Space hold. */
  release(): void;
  conflicts(): readonly KeymapConflict[];
  dispose(): void;
}

export interface KeymapDocument {
  readonly activeElement: Element | null;
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

interface KeyListenerTarget {
  addEventListener(
    type: 'keydown' | 'keyup',
    listener: (event: KeyboardEvent) => void,
    capture: boolean,
  ): void;
  addEventListener(type: 'blur', listener: () => void, capture: boolean): void;
  removeEventListener(
    type: 'keydown' | 'keyup',
    listener: (event: KeyboardEvent) => void,
    capture: boolean,
  ): void;
  removeEventListener(type: 'blur', listener: () => void, capture: boolean): void;
}

export interface LazyKeymapOptions<H extends KeyHandler> {
  /** Usually `window`; its capture-phase `keydown`/`keyup` listeners are registered at once. */
  readonly target: KeyListenerTarget;
  readonly doc?: KeymapDocument;
  /** Imports the handler module and returns its installer, which is never called after `dispose()`. */
  readonly load: () => Promise<(platform: KeymapPlatform) => H>;
  readonly platform?: KeymapPlatform;
  /** Schedules `run` for an idle moment and returns a cancel function (tests); see `whenIdle`. */
  readonly idle?: (run: () => void) => () => void;
}

export interface LazyKeymap<H extends KeyHandler = KeyHandler> extends Keymap {
  /** Starts the import at the next idle moment (`AppServices` calls it after the first render). */
  loadWhenIdle(): void;
  /** Starts the import if needed; the installed handler, or `null` after `dispose()` or a failed import. */
  whenLoaded(): Promise<H | null>;
}

/** Apple keyboards: ⌘ is `mod` (ADR-0006 §5). */
export function detectKeymapPlatform(nav?: {
  readonly platform?: string;
  readonly userAgent?: string;
}): KeymapPlatform {
  const n = nav ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  return /Mac|iPhone|iPad|iPod/.test(`${n?.platform ?? ''} ${n?.userAgent ?? ''}`)
    ? 'apple'
    : 'other';
}

/** A keymap without listeners (services built outside `compose()`, unit tests, Test Pad). */
export function createInertKeymap(platform: KeymapPlatform = 'apple'): Keymap {
  return {
    platform,
    conflicts: () => [],
    registerEscapeOwner: () => () => undefined,
    dispose: () => undefined,
  };
}

/**
 * `requestIdleCallback` (1 s timeout) where the browser has it, else a 100 ms timer: WebKit, and so iPadOS Safari,
 * has no `requestIdleCallback`.
 */
export function whenIdle(run: () => void): () => void {
  const scope = globalThis as { requestIdleCallback?: typeof requestIdleCallback };
  if (scope.requestIdleCallback !== undefined) {
    const id = scope.requestIdleCallback(run, { timeout: 1000 });
    return () => {
      cancelIdleCallback(id);
    };
  }
  const id = setTimeout(run, 100);
  return () => {
    clearTimeout(id);
  };
}

export function createLazyKeymap<H extends KeyHandler>(
  options: LazyKeymapOptions<H>,
): LazyKeymap<H> {
  const { target, doc } = options;
  const platform = options.platform ?? detectKeymapPlatform();
  let handler: H | null = null;
  let pending: Promise<H | null> | null = null;
  let failed = false;
  let disposed = false;
  let cancelIdle: (() => void) | null = null;
  const escapeOwners = new Set<() => boolean>();

  const whenLoaded = (): Promise<H | null> =>
    disposed
      ? Promise.resolve(null)
      : (pending ??= options
          .load()
          .then((install) => {
            if (!disposed) handler = install(platform);
            return handler;
          })
          .catch((error: unknown) => {
            // The keys queued behind this attempt are lost; the next keydown tries again.
            console.error('[keymap] load failed', error);
            failed = true;
            pending = null;
            return null;
          }));

  /** Runs `step` once the handler is installed, after every earlier step (one promise keeps them in order). */
  const later = (step: (installed: H) => void): void => {
    void whenLoaded().then((installed) => {
      if (installed !== null && installed === handler) step(installed);
    });
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      // The owner's element handles this Escape itself: no chain, no `preventDefault()`, no replay.
      for (const owns of escapeOwners) if (owns()) return;
    }
    const prevented = event.defaultPrevented;
    if (handler !== null) {
      handler.keydown(event, prevented);
      return;
    }
    if (
      event.key === 'Escape' &&
      !prevented &&
      !event.isComposing &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    ) {
      if (failed) {
        void whenLoaded();
        return;
      }
      event.preventDefault();
    }
    later((installed) => {
      installed.keydown(event, prevented);
    });
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (handler !== null) handler.keyup(event);
    else if (pending !== null)
      later((installed) => {
        installed.keyup(event);
      });
  };
  const onRelease = (): void => {
    if (handler !== null) handler.release();
    else if (pending !== null)
      later((installed) => {
        installed.release();
      });
  };
  const onVisibility = (): void => {
    if (doc?.visibilityState === 'hidden') onRelease();
  };

  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('keyup', onKeyUp, true);
  target.addEventListener('blur', onRelease, false);
  doc?.addEventListener('visibilitychange', onVisibility);

  return {
    platform,
    conflicts: () => handler?.conflicts() ?? [],
    registerEscapeOwner(owns) {
      // A wrapper per call, so registering the same function twice needs two releases.
      const owner = (): boolean => owns();
      escapeOwners.add(owner);
      return () => {
        escapeOwners.delete(owner);
      };
    },
    loadWhenIdle() {
      if (disposed || handler !== null || pending !== null || cancelIdle !== null) return;
      cancelIdle = (options.idle ?? whenIdle)(() => {
        cancelIdle = null;
        void whenLoaded();
      });
    },
    whenLoaded,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelIdle?.();
      target.removeEventListener('keydown', onKeyDown, true);
      target.removeEventListener('keyup', onKeyUp, true);
      target.removeEventListener('blur', onRelease, false);
      doc?.removeEventListener('visibilitychange', onVisibility);
      handler?.dispose();
      handler = null;
    },
  };
}
