/**
 * The app keymap's matcher (ADR-0006 §5, PRD §6.3, `GEST-4`, B12 item 6, rulings J5 and J12). It loads after first
 * paint: `createLazyKeymap` (`lazyKeymap.ts`, in the entry) owns the capture-phase `keydown`/`keyup` listeners on
 * `window` and feeds them to the handler `createKeyHandler` returns, replaying the keys that arrived before it.
 *
 * The handler matches `KeyboardEvent.key` against the shortcuts the live actions declare (`mod` = ⌘ on Apple
 * platforms, Ctrl elsewhere) and invokes the action with `source: 'keyboard'`. The rules, in the order it applies
 * them:
 *
 * 1. Each chord belongs to at most one action. `conflicts()` lists duplicates and a development build logs
 *    `console.error` naming both ids; at run time the first registered action wins.
 * 2. A disabled match does nothing: no `preventDefault`, no fall-through to another action.
 * 3. In editables, during IME composition or while an overlay is open, only `inEditable: true` actions run, except
 *    that `⌘Z` and `⇧⌘Z` are skipped entirely in native `input`/`textarea` (native undo stays native) while canvas
 *    `contenteditable` boxes run notebook undo (ADR-0005 §4).
 * 4. Bare navigation keys never run inside composite widgets or native form controls.
 * 5. `displayOnly` actions never run from the matcher. The dedicated Space path invokes `view.panHold`
 *    (`{ active: true }` on the first keydown, `{ active: false }` on keyup, window blur or a hidden page) only when
 *    focus is not on a button, link, form control, widget or editable.
 * 6. `NEVER_REGISTERED_SHORTCUTS` (⌘W, ⌘T, ⌘Q, ⌘H) are never matched, even if an action declares one.
 * 7. Escape (which no action declares) walks `closeTopOverlay()` → `selection.cancel` → `text.stopEditing` →
 *    `selection.clear` → `view.focusToggle` (only while it is checked). A handled Escape is `preventDefault()`ed at
 *    every step, never `stopPropagation()`ed, so `OverlayHost` and B3s's selection bar see it and skip it; an
 *    Escape no step handles is left alone for them. An Escape that an owner registered through
 *    `Keymap.registerEscapeOwner` claims (B5's armed text-box handle) never reaches this handler: `createLazyKeymap`
 *    leaves it to the focused element, unprevented.
 * 8. `⌘C`, `⌘X` and `⌘V` run their action (B3s's `edit.copy`, `edit.cut`, `edit.paste`) but never call
 *    `preventDefault`, so the native clipboard event follows and B3s dedupes the pair (C1 rule 7). They never run
 *    in editables, during IME composition or while an overlay is open, even from an action marked `inEditable`:
 *    there the native events belong to the editor.
 *
 * The keymap never moves focus and never touches `tabindex`, so Tab order stays the document's (D3 m8/n1).
 */
import type { ActionContext, ActionRegistry, AnyAction, Shortcut } from '@/engine/actions';
import { getOverlayStack } from '@/ui/overlays';
import {
  detectKeymapPlatform,
  type KeyHandler,
  type KeyInput,
  type KeymapConflict,
  type KeymapDocument,
  type KeymapPlatform,
  type KeymapScreen,
} from './lazyKeymap';

/** iPadOS-reserved chords no action may claim (PRD §6.3, rule 6). */
export const NEVER_REGISTERED_SHORTCUTS: readonly Shortcut[] = Object.freeze([
  Object.freeze({ key: 'w', mod: true }),
  Object.freeze({ key: 't', mod: true }),
  Object.freeze({ key: 'q', mod: true }),
  Object.freeze({ key: 'h', mod: true }),
]);

/** Escape order after `closeTopOverlay()` (rule 7). `view.focusToggle` runs last and only while checked. */
export const ESCAPE_CHAIN = Object.freeze([
  'selection.cancel',
  'text.stopEditing',
  'selection.clear',
] as const);
export const FOCUS_TOGGLE_ID = 'view.focusToggle';
export const PAN_HOLD_ID = 'view.panHold';

export interface KeyHandlerOptions {
  /** Usually `document`: the fallback for an event without an element target. */
  readonly doc?: Pick<KeymapDocument, 'activeElement'>;
  readonly actions: ActionRegistry;
  /** `closeTopOverlay` from `@/ui/overlays` (first Escape step). */
  readonly closeTopOverlay: () => boolean;
  /** The current screen for `ActionContext.screen`. */
  readonly screen: () => KeymapScreen;
  readonly platform?: KeymapPlatform;
  /** True while an overlay is open (rule 3). Defaults to the shared overlay stack. */
  readonly overlayOpen?: () => boolean;
  /** Log chord conflicts with `console.error` (defaults to non-production builds). */
  readonly reportConflicts?: boolean;
}

const LETTER = /^[a-z]$/;
const NAV_KEYS: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  ' ',
  'Enter',
]);
const COMPOSITE_ROLES = [
  'toolbar',
  'menu',
  'menubar',
  'listbox',
  'grid',
  'tree',
  'tablist',
  'radiogroup',
  'slider',
  'spinbutton',
] as const;
const COMPOSITE_SELECTOR = COMPOSITE_ROLES.map((role) => `[role="${role}"]`).join(',');
const WIDGET_ROLES = [
  ...COMPOSITE_ROLES,
  'button',
  'link',
  'checkbox',
  'switch',
  'radio',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'textbox',
  'searchbox',
  'combobox',
  'treeitem',
  'gridcell',
  'scrollbar',
] as const;
/** Elements the Space hold path leaves alone (rule 5). */
const WIDGET_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  ...WIDGET_ROLES.map((role) => `[role="${role}"]`),
].join(',');
const TEXT_ROLES_SELECTOR = '[role="textbox"],[role="searchbox"],[role="combobox"]';
const NON_TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);
/** Native-undo chords skipped in native text fields (rule 3). */
const NATIVE_UNDO_CHORDS: ReadonlySet<string> = new Set(['mod+z', 'mod+shift+z']);
/** Clipboard chords that run without `preventDefault` (rule 8). */
const CLIPBOARD_CHORDS: ReadonlySet<string> = new Set(['mod+c', 'mod+x', 'mod+v']);
const RESERVED_CHORDS: ReadonlySet<string> = new Set(NEVER_REGISTERED_SHORTCUTS.map(chordOf));
/** Auto-repeat runs these again while held; every other matched chord ignores repeats. */
const REPEATABLE_GROUPS: ReadonlySet<string> = new Set(['history', 'pages']);
const REPEATABLE_IDS: ReadonlySet<string> = new Set(['view.zoomIn', 'view.zoomOut']);

function normaliseKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/** Normalised chord id of a declared shortcut: `mod+alt+shift+<key>` (letters lower-cased). */
export function chordOf(shortcut: Shortcut): string {
  return `${shortcut.mod === true ? 'mod+' : ''}${shortcut.alt === true ? 'alt+' : ''}${
    shortcut.shift === true ? 'shift+' : ''
  }${normaliseKey(shortcut.key)}`;
}

/** Duplicate chords across `actions` (rule 1) and actions claiming a reserved chord (rule 6). */
export function findChordConflicts(actions: readonly AnyAction[]): KeymapConflict[] {
  const owners = new Map<string, string>();
  const out: KeymapConflict[] = [];
  for (const action of actions) {
    const seen = new Set<string>();
    for (const shortcut of action.shortcuts ?? []) {
      const chord = chordOf(shortcut);
      if (seen.has(chord)) continue;
      seen.add(chord);
      if (RESERVED_CHORDS.has(chord)) {
        out.push({ chord, ids: ['(reserved by iPadOS)', action.id] });
        continue;
      }
      const owner = owners.get(chord);
      if (owner === undefined) {
        owners.set(chord, action.id);
      } else {
        out.push({ chord, ids: [owner, action.id] });
      }
    }
  }
  return out;
}

function elementOf(
  event: KeyInput,
  doc: Pick<KeymapDocument, 'activeElement'> | undefined,
): Element | null {
  const target = event.target as { nodeType?: number } | null;
  if (target !== null && target.nodeType === 1) return target as unknown as Element;
  return doc?.activeElement ?? null;
}

function tagOf(el: Element): string {
  return el.tagName.toLowerCase();
}

/** Native single- or multi-line text field (`input` of a text type, or `textarea`). */
export function isNativeTextField(el: Element | null): boolean {
  if (el === null) return false;
  const tag = tagOf(el);
  if (tag === 'textarea') return true;
  if (tag !== 'input') return false;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  return !NON_TEXT_INPUT_TYPES.has(type);
}

/** Text entry of any kind: native text fields, `select` type-ahead, `contenteditable` and text roles. */
export function isEditableElement(el: Element | null): boolean {
  if (el === null) return false;
  if (isNativeTextField(el) || tagOf(el) === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  const editableHost = el.closest('[contenteditable]');
  if (editableHost !== null && editableHost.getAttribute('contenteditable') !== 'false')
    return true;
  return el.closest(TEXT_ROLES_SELECTOR) !== null;
}

function isNativeFormControl(el: Element | null): boolean {
  if (el === null) return false;
  const tag = tagOf(el);
  return tag === 'input' || tag === 'textarea' || tag === 'select';
}

function inCompositeWidget(el: Element | null): boolean {
  return el !== null && el.closest(COMPOSITE_SELECTOR) !== null;
}

function onWidget(el: Element | null): boolean {
  return el !== null && el.closest(WIDGET_SELECTOR) !== null;
}

function safely(fn: () => boolean | undefined): boolean {
  try {
    return fn() === true;
  } catch (error: unknown) {
    console.error('[keymap] action state check failed', error);
    return false;
  }
}

/**
 * Chord ids an event can match, most specific first. Printable non-letters ignore Shift unless the shortcut
 * names it (`⌘+` is Shift+`=` on US layouts); letters and named keys need an exact Shift. With ⌥ held the
 * physical `event.code` letter or digit is tried as well, because Option rewrites `event.key` on Apple layouts.
 */
function eventChords(event: KeyInput, platform: KeymapPlatform): string[] {
  const mod =
    platform === 'apple' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if ((event.metaKey || event.ctrlKey) && !mod) return [];
  const prefix = `${mod ? 'mod+' : ''}${event.altKey ? 'alt+' : ''}`;
  const keys: string[] = [];
  if (event.key !== 'Dead' && event.key !== 'Unidentified' && event.key !== '') {
    keys.push(normaliseKey(event.key));
  }
  if (event.altKey) {
    const code = event.code;
    const fromCode = code.startsWith('Key')
      ? code.slice(3).toLowerCase()
      : code.startsWith('Digit')
        ? code.slice(5)
        : null;
    if (fromCode !== null && fromCode.length === 1 && !keys.includes(fromCode)) keys.push(fromCode);
  }
  const out: string[] = [];
  for (const key of keys) {
    if (key.length === 1 && !LETTER.test(key)) {
      if (event.shiftKey) out.push(`${prefix}shift+${key}`);
      out.push(`${prefix}${key}`);
    } else {
      out.push(`${prefix}${event.shiftKey ? 'shift+' : ''}${key}`);
    }
  }
  return out;
}

function isComposing(event: KeyInput): boolean {
  return event.isComposing || event.key === 'Process';
}

function hasCommandModifier(event: KeyInput): boolean {
  return event.metaKey || event.ctrlKey;
}

function reportingDefault(): boolean {
  return import.meta.env.MODE !== 'production';
}

/**
 * The matcher behind `createLazyKeymap`: it attaches no listeners of its own and reads the live action registry,
 * re-indexing its chords whenever the registry changes.
 */
export function createKeyHandler(options: KeyHandlerOptions): KeyHandler {
  const { doc, actions, closeTopOverlay, screen } = options;
  const platform = options.platform ?? detectKeymapPlatform();
  const overlayOpen = options.overlayOpen ?? (() => getOverlayStack().length > 0);
  const report = options.reportConflicts ?? reportingDefault();
  let index: ReadonlyMap<string, AnyAction> = new Map();
  let indexedList: readonly AnyAction[] | null = null;
  let currentConflicts: readonly KeymapConflict[] = [];
  const reported = new Set<string>();
  let panActive = false;
  let disposed = false;

  const reindex = (): void => {
    const list = actions.list();
    if (list === indexedList) return;
    indexedList = list;
    const next = new Map<string, AnyAction>();
    for (const action of list) {
      if (action.displayOnly === true) continue;
      for (const shortcut of action.shortcuts ?? []) {
        const chord = chordOf(shortcut);
        if (RESERVED_CHORDS.has(chord) || next.has(chord)) continue;
        next.set(chord, action);
      }
    }
    index = next;
    currentConflicts = findChordConflicts(list);
    if (report) {
      for (const conflict of currentConflicts) {
        const key = `${conflict.chord}|${conflict.ids.join('|')}`;
        if (reported.has(key)) continue;
        reported.add(key);
        console.error(
          `[keymap] shortcut ${conflict.chord} is declared by both ${conflict.ids[0]} and ${conflict.ids[1]}`,
        );
      }
    }
  };

  const context = (): ActionContext => ({ screen: screen(), source: 'keyboard' });

  const runEscape = (event: KeyInput): void => {
    if (closeTopOverlay()) {
      event.preventDefault();
      return;
    }
    const ctx = context();
    for (const id of ESCAPE_CHAIN) {
      const action = actions.get(id);
      if (action !== undefined && safely(() => action.enabled(ctx))) {
        event.preventDefault();
        void actions.invoke(id, ctx);
        return;
      }
    }
    const focus = actions.get(FOCUS_TOGGLE_ID);
    if (
      focus !== undefined &&
      safely(() => focus.checked?.(ctx)) &&
      safely(() => focus.enabled(ctx))
    ) {
      event.preventDefault();
      void actions.invoke(FOCUS_TOGGLE_ID, ctx);
    }
  };

  const setPan = (active: boolean): void => {
    panActive = active;
    void actions.invoke(PAN_HOLD_ID, context(), { active });
  };

  const releasePan = (): void => {
    if (panActive) setPan(false);
  };

  /** Space hold (rule 5); returns true when the event was handled here. */
  const handleSpaceDown = (event: KeyInput, el: Element | null, composing: boolean): boolean => {
    if (event.key !== ' ' || hasCommandModifier(event) || event.altKey) return false;
    if (panActive) {
      event.preventDefault();
      return true;
    }
    if (event.repeat || composing || overlayOpen() || onWidget(el) || isEditableElement(el))
      return false;
    const action = actions.get(PAN_HOLD_ID);
    if (action === undefined || !safely(() => action.enabled(context()))) return false;
    event.preventDefault();
    setPan(true);
    return true;
  };

  const keydown = (event: KeyInput, prevented: boolean): void => {
    if (disposed || prevented) return;
    const el = elementOf(event, doc);
    const composing = isComposing(event);
    if (event.key === 'Escape') {
      if (!composing && !hasCommandModifier(event) && !event.altKey) runEscape(event);
      return;
    }
    if (handleSpaceDown(event, el, composing)) return;
    reindex();
    let chord: string | null = null;
    let action: AnyAction | undefined;
    for (const candidate of eventChords(event, platform)) {
      if (RESERVED_CHORDS.has(candidate)) return;
      const found = index.get(candidate);
      if (found !== undefined) {
        chord = candidate;
        action = found;
        break;
      }
    }
    if (action === undefined || chord === null) return;
    const editable = isEditableElement(el);
    if (NATIVE_UNDO_CHORDS.has(chord) && isNativeTextField(el)) return;
    const clipboard = CLIPBOARD_CHORDS.has(chord);
    // Clipboard chords stay native in editables whatever the action declares (rule 8).
    if ((editable || composing || overlayOpen()) && (clipboard || action.inEditable !== true))
      return;
    if (
      NAV_KEYS.has(event.key) &&
      !hasCommandModifier(event) &&
      (inCompositeWidget(el) || isNativeFormControl(el))
    ) {
      return;
    }
    const ctx = context();
    const matched = action;
    if (!safely(() => matched.enabled(ctx))) return;
    if (!clipboard) event.preventDefault();
    if (event.repeat && !REPEATABLE_GROUPS.has(matched.group) && !REPEATABLE_IDS.has(matched.id))
      return;
    void actions.invoke(matched.id, ctx);
  };

  const offActions = actions.subscribe(reindex);
  reindex();

  return {
    keydown,
    keyup(event) {
      if (event.key === ' ') releasePan();
    },
    release: releasePan,
    conflicts() {
      reindex();
      return currentConflicts;
    },
    dispose() {
      if (disposed) return;
      releasePan();
      disposed = true;
      offActions();
    },
  };
}
