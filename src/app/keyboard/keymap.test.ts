// @vitest-environment jsdom
/**
 * The keymap matcher `createKeyHandler` (B12 item 6, `GEST-4`, ADR-0006 §5, PRD §6.3): chord matching, the eight
 * rules in the order `keymap.ts` lists them, the Escape ruling (every Escape the keymap handles is
 * `preventDefault()`ed and none is `stopPropagation()`ed) and chord uniqueness across the registry the app composes.
 * The lazy loading in front of it has its own tests (`lazyKeymap.test.ts`, `appKeyboard.test.tsx`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Action,
  type ActionContext,
  type ActionRegistry,
  createActionRegistry,
  type Shortcut,
} from '@/engine/actions';
import { registerEngineActions } from '@/engine/core/registerActions';
import { type GesturesEnv, installGestures } from '@/engine/gestures';
import { createFakeBridge } from '@/platform/testing';
import { createFakeClock } from '@/test/data/fakeClock';
import { registerHudAction } from '../editor/hud/hudAction';
import { registerAppActions } from './appActions';
import {
  chordOf,
  createKeyHandler,
  ESCAPE_CHAIN,
  findChordConflicts,
  isEditableElement,
  isNativeTextField,
  NEVER_REGISTERED_SHORTCUTS,
} from './keymap';
import type { KeyInput, KeymapPlatform, KeymapScreen } from './lazyKeymap';

afterEach(() => {
  document.body.replaceChildren();
});

/** A keydown as the entry listener hands it over (`preventDefault()` sets `defaultPrevented`). */
interface FakeKey extends KeyInput {
  defaultPrevented: boolean;
}

type KeyInit = Partial<Omit<FakeKey, 'preventDefault' | 'defaultPrevented'>> & {
  readonly key: string;
};

function keyEvent(init: KeyInit): FakeKey {
  const event: FakeKey = {
    code: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    target: null,
    defaultPrevented: false,
    ...init,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event;
}

/** An element appended to `parent` (the body by default) with the given attributes. */
function make(tag: string, attrs: Record<string, string> = {}, parent: Element = document.body) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  parent.append(node);
  return node;
}

interface RigOptions {
  readonly platform?: KeymapPlatform;
  readonly reportConflicts?: boolean;
}

function rig(options: RigOptions = {}) {
  const actions = createActionRegistry({ strict: true });
  const runs: [string, ActionContext, unknown][] = [];
  const disabled = new Set<string>();
  let screen: KeymapScreen = 'editor';
  let overlayOpen = false;
  const closeTopOverlay = vi.fn(() => false);
  const handler = createKeyHandler({
    doc: document,
    actions,
    closeTopOverlay,
    screen: () => screen,
    platform: options.platform ?? 'apple',
    overlayOpen: () => overlayOpen,
    ...(options.reportConflicts === undefined ? {} : { reportConflicts: options.reportConflicts }),
  });

  /** Registers an action that records its runs; `extra` overrides any field. */
  function add(
    id: string,
    shortcuts: readonly Shortcut[] = [],
    extra: Partial<Action<unknown>> = {},
  ): () => void {
    return actions.register<unknown>({
      id,
      title: id,
      group: 'edit',
      shortcuts,
      enabled: () => !disabled.has(id),
      run: (ctx, args) => {
        runs.push([id, ctx, args]);
      },
      ...extra,
    });
  }

  return {
    actions,
    runs,
    handler,
    closeTopOverlay,
    add,
    ids: (): string[] => runs.map(([id]) => id),
    disable: (id: string) => {
      disabled.add(id);
    },
    enable: (id: string) => {
      disabled.delete(id);
    },
    setScreen: (next: KeymapScreen) => {
      screen = next;
    },
    setOverlayOpen: (open: boolean) => {
      overlayOpen = open;
    },
    /** One keydown through the handler; the event is returned to check `defaultPrevented`. */
    down: (init: KeyInit, prevented = false): FakeKey => {
      const event = keyEvent(init);
      handler.keydown(event, prevented);
      return event;
    },
    up: (key: string) => {
      handler.keyup({ key });
    },
  };
}

type Rig = ReturnType<typeof rig>;

const KEYBOARD_CTX = { screen: 'editor', source: 'keyboard' } as const;
const CMD = { metaKey: true } as const;

describe('[GEST-4] chordOf and findChordConflicts', () => {
  it.each<[Shortcut, string]>([
    [{ key: 'z', mod: true }, 'mod+z'],
    [{ key: 'Z', mod: true, shift: true }, 'mod+shift+z'],
    [{ key: 'd', shift: true, alt: true, mod: true }, 'mod+alt+shift+d'],
    [{ key: 'ArrowUp', alt: true }, 'alt+ArrowUp'],
    [{ key: 'PageDown' }, 'PageDown'],
    [{ key: ' ' }, ' '],
  ])('names %o %s', (shortcut, chord) => {
    expect(chordOf(shortcut)).toBe(chord);
  });

  it('lists a chord two actions declare and one claiming a reserved chord, but not one action declaring it twice', () => {
    const list = [
      { id: 'a', shortcuts: [{ key: 'k', mod: true }] },
      { id: 'b', shortcuts: [{ key: 'K', mod: true }] },
      {
        id: 'c',
        shortcuts: [
          { key: 'j', mod: true },
          { key: 'J', mod: true },
        ],
      },
      { id: 'tab.close', shortcuts: [{ key: 'w', mod: true }] },
      { id: 'd' },
    ] as unknown as Parameters<typeof findChordConflicts>[0];
    expect(findChordConflicts(list)).toEqual([
      { chord: 'mod+k', ids: ['a', 'b'] },
      { chord: 'mod+w', ids: ['(reserved by iPadOS)', 'tab.close'] },
    ]);
  });
});

describe('[GEST-4] rule 6: chords iPadOS reserves', () => {
  it('lists ⌘W, ⌘T, ⌘Q and ⌘H, frozen', () => {
    expect(NEVER_REGISTERED_SHORTCUTS.map(chordOf)).toEqual(['mod+w', 'mod+t', 'mod+q', 'mod+h']);
    expect(Object.isFrozen(NEVER_REGISTERED_SHORTCUTS)).toBe(true);
    expect(NEVER_REGISTERED_SHORTCUTS.every((s) => Object.isFrozen(s))).toBe(true);
  });

  it.each(['w', 't', 'q', 'h'])(
    'never matches ⌘%s, even when an action declares it, and reports it',
    (key) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const r = rig();
      r.add('app.reserved', [{ key, mod: true }]);
      expect(r.down({ key, ...CMD }).defaultPrevented).toBe(false);
      expect(r.runs).toEqual([]);
      expect(r.handler.conflicts()).toEqual([
        { chord: `mod+${key}`, ids: ['(reserved by iPadOS)', 'app.reserved'] },
      ]);
      expect(error).toHaveBeenCalledWith(
        `[keymap] shortcut mod+${key} is declared by both (reserved by iPadOS) and app.reserved`,
      );
    },
  );

  it('never matches Ctrl+W on other keyboards either', () => {
    const r = rig({ platform: 'other', reportConflicts: false });
    r.add('app.reserved', [{ key: 'w', mod: true }]);
    expect(r.down({ key: 'w', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });
});

describe('[GEST-4] the composed registry (rule 1)', () => {
  /** Every registration that declares shortcuts on this branch, on one registry, the way a mounted editor has them. */
  function composedRegistry(): ActionRegistry {
    const actions = createActionRegistry({ strict: true });
    // B1b's engine actions (`createEngine` registers them with each mount).
    registerEngineActions({
      actions,
      strings: {},
      camera: {},
      pages: {},
      history: {},
      enabled: () => true,
      readOnly: () => false,
      activeId: () => null,
      select: () => false,
      hasTool: () => false,
    } as unknown as Parameters<typeof registerEngineActions>[0]);
    // B12's `view.panHold` (`installGestures`, engine-scoped).
    const viewport = make('div');
    const overlay = make('canvas', {}, viewport);
    installGestures({
      actions,
      overlay: { element: overlay },
      router: { reclassifyAsPalm: () => undefined, setSpacePanActive: () => undefined },
      device: { palm: {}, oneFingerMode: 'scroll', subscribe: () => () => undefined },
      prefs: { get: () => undefined, observe: () => () => undefined },
      bridge: createFakeBridge(),
      clock: createFakeClock(),
      camera: {},
      strings: {},
      emitGesture: () => undefined,
    } as unknown as GesturesEnv);
    // B12's HUD toggle (`installEditor`) and app actions (`appKeyboard.ts`).
    registerHudAction(actions, {
      get: () => false,
      set: () => Promise.resolve(),
      subscribe: () => () => undefined,
    } as unknown as Parameters<typeof registerHudAction>[1]);
    registerAppActions({
      actions,
      library: { get: () => null, subscribe: () => () => undefined },
      toggleShortcuts: () => undefined,
    });
    return actions;
  }

  it('declares each chord once and none iPadOS reserves', () => {
    const actions = composedRegistry();
    const declared = Object.fromEntries(
      actions
        .list()
        .filter((action) => (action.shortcuts ?? []).length > 0)
        .map((action) => [action.id, (action.shortcuts ?? []).map(chordOf)]),
    );
    expect(declared).toEqual({
      'history.undo': ['mod+z'],
      'history.redo': ['mod+shift+z'],
      'view.zoomIn': ['mod+=', 'mod++'],
      'view.zoomOut': ['mod+-'],
      'view.zoomFit': ['mod+0'],
      'page.next': ['PageDown', 'alt+ArrowDown'],
      'page.prev': ['PageUp', 'alt+ArrowUp'],
      'view.panHold': [' '],
      'view.toggleDiagnosticsHud': ['mod+alt+shift+d'],
      'help.shortcuts': ['mod+/'],
      'find.open': ['mod+f'],
      'view.sidebarToggle': ['mod+\\'],
      'notebook.new': ['mod+n'],
    });
    expect(findChordConflicts(actions.list())).toEqual([]);
  });

  it('gives the keymap nothing to report', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handler = createKeyHandler({
      doc: document,
      actions: composedRegistry(),
      closeTopOverlay: () => false,
      screen: () => 'editor',
      platform: 'apple',
      reportConflicts: true,
    });
    expect(handler.conflicts()).toEqual([]);
    expect(error).not.toHaveBeenCalled();
    handler.dispose();
  });
});

describe('[GEST-4] matching', () => {
  function addHistory(r: Rig): void {
    r.add('history.undo', [{ key: 'z', mod: true }], { group: 'history', inEditable: true });
    r.add('history.redo', [{ key: 'z', mod: true, shift: true }], {
      group: 'history',
      inEditable: true,
    });
  }

  it('runs the action with source keyboard and the current screen, and prevents the default', () => {
    const r = rig();
    addHistory(r);
    expect(r.down({ key: 'z', code: 'KeyZ', ...CMD }).defaultPrevented).toBe(true);
    r.setScreen('library');
    r.down({ key: 'z', ...CMD });
    expect(r.runs).toEqual([
      ['history.undo', KEYBOARD_CTX, undefined],
      ['history.undo', { screen: 'library', source: 'keyboard' }, undefined],
    ]);
  });

  it('needs the exact Shift and ⌥ of a letter chord, in either case', () => {
    const r = rig();
    addHistory(r);
    r.down({ key: 'Z', shiftKey: true, ...CMD });
    r.down({ key: 'z', shiftKey: true, ...CMD });
    expect(r.down({ key: 'z', altKey: true, ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: 'z' }).defaultPrevented).toBe(false);
    expect(r.ids()).toEqual(['history.redo', 'history.redo']);
  });

  it('takes ⌘ as mod on Apple keyboards and Ctrl elsewhere, never both at once', () => {
    const apple = rig();
    addHistory(apple);
    expect(apple.down({ key: 'z', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(apple.down({ key: 'z', ctrlKey: true, metaKey: true }).defaultPrevented).toBe(false);
    expect(apple.runs).toEqual([]);

    const other = rig({ platform: 'other' });
    addHistory(other);
    expect(other.down({ key: 'z', ...CMD }).defaultPrevented).toBe(false);
    expect(other.down({ key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(other.ids()).toEqual(['history.undo']);
  });

  it('matches ⌘= and ⌘+ whether the + comes with Shift or from the keypad', () => {
    const r = rig();
    r.add(
      'view.zoomIn',
      [
        { key: '=', mod: true },
        { key: '+', mod: true },
      ],
      { group: 'view' },
    );
    r.down({ key: '=', code: 'Equal', ...CMD });
    r.down({ key: '+', code: 'Equal', shiftKey: true, ...CMD });
    r.down({ key: '+', code: 'NumpadAdd', ...CMD });
    expect(r.ids()).toEqual(['view.zoomIn', 'view.zoomIn', 'view.zoomIn']);
  });

  it('prefers a printable chord that names Shift over the one that does not', () => {
    const r = rig();
    r.add('plain', [{ key: '/', mod: true }]);
    r.add('shifted', [{ key: '/', mod: true, shift: true }]);
    r.down({ key: '/', shiftKey: true, ...CMD });
    r.down({ key: '/', ...CMD });
    expect(r.ids()).toEqual(['shifted', 'plain']);
  });

  it.each<[string, KeyInit, string, boolean]>([
    ['⌥⇧⌘D, which types Î', { key: 'Î', code: 'KeyD', shiftKey: true }, 'd', true],
    ['⌥⌘1, which types ¡', { key: '¡', code: 'Digit1', shiftKey: false }, '1', false],
    ['⌥⌘N, a dead key', { key: 'Dead', code: 'KeyN', shiftKey: false }, 'n', false],
  ])('reads the physical key under ⌥: %s', (_label, init, key, shift) => {
    const r = rig();
    r.add('chord', [{ key, mod: true, alt: true, shift }]);
    expect(r.down({ ...init, altKey: true, ...CMD }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['chord']);
  });

  it('matches named keys exactly: PageDown and ⌥↓, not ↓ alone', () => {
    const r = rig();
    r.add('page.next', [{ key: 'PageDown' }, { key: 'ArrowDown', alt: true }], { group: 'pages' });
    r.down({ key: 'PageDown' });
    r.down({ key: 'ArrowDown', altKey: true });
    expect(r.down({ key: 'ArrowDown' }).defaultPrevented).toBe(false);
    expect(r.ids()).toEqual(['page.next', 'page.next']);
  });

  it('ignores keys without a usable value', () => {
    const r = rig();
    r.add('any', [{ key: 'Unidentified', mod: true }]);
    expect(r.down({ key: 'Unidentified', ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: '', ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('repeats undo, redo, page and zoom chords while held, and runs every other chord once', () => {
    const r = rig();
    addHistory(r);
    r.add('page.next', [{ key: 'PageDown' }], { group: 'pages' });
    r.add('view.zoomIn', [{ key: '=', mod: true }], { group: 'view' });
    r.add('help.shortcuts', [{ key: '/', mod: true }], { group: 'app' });
    for (const repeat of [false, true, true]) {
      r.down({ key: 'z', repeat, ...CMD });
      r.down({ key: 'PageDown', repeat });
      r.down({ key: '=', repeat, ...CMD });
      // A held ⌘/ is still claimed, so the browser does not act on the repeats either.
      expect(r.down({ key: '/', repeat, ...CMD }).defaultPrevented).toBe(true);
    }
    expect(r.ids().filter((id) => id === 'history.undo')).toHaveLength(3);
    expect(r.ids().filter((id) => id === 'page.next')).toHaveLength(3);
    expect(r.ids().filter((id) => id === 'view.zoomIn')).toHaveLength(3);
    expect(r.ids().filter((id) => id === 'help.shortcuts')).toHaveLength(1);
  });

  it('follows the registry: an action registered later matches, an unregistered one stops', () => {
    const r = rig();
    const off = r.add('later', [{ key: 'k', mod: true }]);
    r.down({ key: 'k', ...CMD });
    off();
    expect(r.down({ key: 'k', ...CMD }).defaultPrevented).toBe(false);
    expect(r.ids()).toEqual(['later']);
  });

  it('skips a keydown that was already defaultPrevented when the entry listener saw it', () => {
    const r = rig();
    addHistory(r);
    expect(r.down({ key: 'z', ...CMD }, true).defaultPrevented).toBe(false);
    expect(r.down({ key: 'Escape' }, true).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
    expect(r.closeTopOverlay).not.toHaveBeenCalled();
  });

  it('does nothing after dispose, which is idempotent', () => {
    const r = rig();
    addHistory(r);
    r.handler.dispose();
    r.handler.dispose();
    expect(r.down({ key: 'z', ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });
});

describe('[GEST-4] rule 1: one action per chord', () => {
  it('reports a duplicate once naming both ids, and the first registered action wins', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = rig({ reportConflicts: true });
    const offFirst = r.add('first.action', [{ key: 'k', mod: true }]);
    r.add('second.action', [{ key: 'k', mod: true }]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      '[keymap] shortcut mod+k is declared by both first.action and second.action',
    );
    expect(r.handler.conflicts()).toEqual([
      { chord: 'mod+k', ids: ['first.action', 'second.action'] },
    ]);
    r.down({ key: 'k', ...CMD });
    // Another registry change re-indexes without logging the same conflict again.
    r.add('unrelated', [{ key: 'j', mod: true }]);
    expect(error).toHaveBeenCalledTimes(1);
    offFirst();
    r.down({ key: 'k', ...CMD });
    expect(r.ids()).toEqual(['first.action', 'second.action']);
    expect(r.handler.conflicts()).toEqual([]);
  });

  it('logs in development builds by default and never when told not to', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = rig({ reportConflicts: false });
    quiet.add('a', [{ key: 'k', mod: true }]);
    quiet.add('b', [{ key: 'k', mod: true }]);
    expect(quiet.handler.conflicts()).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();

    const byDefault = rig();
    byDefault.add('a', [{ key: 'k', mod: true }]);
    byDefault.add('b', [{ key: 'k', mod: true }]);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('[GEST-4] rule 2: a disabled match', () => {
  it('does nothing: no preventDefault and no fall-through to another action declaring the chord', () => {
    const r = rig({ reportConflicts: false });
    r.add('first', [{ key: 'k', mod: true }]);
    r.add('second', [{ key: 'k', mod: true }]);
    r.disable('first');
    expect(r.down({ key: 'k', ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('counts an action whose enabled() throws as disabled, and logs it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = rig();
    r.add('broken', [{ key: 'k', mod: true }], {
      enabled: () => {
        throw new Error('state check failed');
      },
    });
    expect(r.down({ key: 'k', ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
    expect(error).toHaveBeenCalledWith('[keymap] action state check failed', expect.any(Error));
  });
});

describe('[GEST-4] rule 3: editables, IME composition and open overlays', () => {
  function editableRig(): Rig {
    const r = rig();
    r.add('history.undo', [{ key: 'z', mod: true }], { group: 'history', inEditable: true });
    r.add('history.redo', [{ key: 'z', mod: true, shift: true }], {
      group: 'history',
      inEditable: true,
    });
    r.add('notebook.new', [{ key: 'n', mod: true }], { group: 'notebook' });
    r.add('help.shortcuts', [{ key: '/', mod: true }], { group: 'app', inEditable: true });
    return r;
  }

  it('runs only inEditable actions while focus is in a text field', () => {
    const r = editableRig();
    const input = make('input', { type: 'text' });
    expect(r.down({ key: 'n', target: input, ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: '/', target: input, ...CMD }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['help.shortcuts']);
  });

  it.each([
    ['an input', 'input', {}],
    ['a search field', 'input', { type: 'search' }],
    ['a textarea', 'textarea', {}],
  ])('leaves ⌘Z and ⇧⌘Z to native undo in %s', (_label, tag, attrs) => {
    const r = editableRig();
    const field = make(tag, attrs);
    expect(r.down({ key: 'z', target: field, ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: 'z', shiftKey: true, target: field, ...CMD }).defaultPrevented).toBe(
      false,
    );
    expect(r.runs).toEqual([]);
  });

  it('runs notebook undo and redo in a canvas text box (ADR-0005 §4)', () => {
    const r = editableRig();
    const layer = make('div', { class: 'text-layer' });
    const box = make('div', { contenteditable: 'true' }, layer);
    const word = make('span', {}, box);
    expect(r.down({ key: 'z', target: word, ...CMD }).defaultPrevented).toBe(true);
    expect(r.down({ key: 'z', shiftKey: true, target: box, ...CMD }).defaultPrevented).toBe(true);
    expect(r.down({ key: 'n', target: box, ...CMD }).defaultPrevented).toBe(false);
    expect(r.ids()).toEqual(['history.undo', 'history.redo']);
  });

  it('runs every action from a checkbox, which takes no text', () => {
    const r = editableRig();
    const checkbox = make('input', { type: 'checkbox' });
    r.down({ key: 'z', target: checkbox, ...CMD });
    r.down({ key: 'n', target: checkbox, ...CMD });
    expect(r.ids()).toEqual(['history.undo', 'notebook.new']);
  });

  it('runs only inEditable actions during IME composition', () => {
    const r = editableRig();
    expect(r.down({ key: 'n', isComposing: true, ...CMD }).defaultPrevented).toBe(false);
    r.down({ key: '/', isComposing: true, ...CMD });
    expect(r.ids()).toEqual(['help.shortcuts']);
  });

  it('runs only inEditable actions while an overlay is open', () => {
    const r = editableRig();
    r.setOverlayOpen(true);
    expect(r.down({ key: 'n', ...CMD }).defaultPrevented).toBe(false);
    r.down({ key: '/', ...CMD });
    expect(r.ids()).toEqual(['help.shortcuts']);
  });

  it('reads the focused element when the event has no element target', () => {
    const r = editableRig();
    const input = make('input', { type: 'text' });
    input.focus();
    expect(document.activeElement).toBe(input);
    expect(r.down({ key: 'n', target: null, ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: 'z', target: window, ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });
});

describe('[GEST-4] isNativeTextField and isEditableElement', () => {
  it.each([
    ['input', {}, true, true],
    ['input', { type: 'email' }, true, true],
    ['input', { type: 'number' }, true, true],
    ['input', { type: 'PASSWORD' }, true, true],
    ['input', { type: 'checkbox' }, false, false],
    ['input', { type: 'range' }, false, false],
    ['input', { type: 'submit' }, false, false],
    ['textarea', {}, true, true],
    ['select', {}, false, true],
    ['div', { contenteditable: 'true' }, false, true],
    ['div', { contenteditable: '' }, false, true],
    ['div', { contenteditable: 'false' }, false, false],
    ['div', { role: 'textbox' }, false, true],
    ['div', { role: 'searchbox' }, false, true],
    ['div', { role: 'combobox' }, false, true],
    ['button', {}, false, false],
    ['div', {}, false, false],
  ])('<%s %o>: native text field %s, editable %s', (tag, attrs, native, editable) => {
    const node = make(tag, attrs);
    expect(isNativeTextField(node)).toBe(native);
    expect(isEditableElement(node)).toBe(editable);
  });

  it('follows the closest contenteditable host', () => {
    const host = make('div', { contenteditable: 'true' });
    const inner = make('b', {}, host);
    const island = make('div', { contenteditable: 'false' }, host);
    const islandChild = make('span', {}, island);
    expect(isEditableElement(inner)).toBe(true);
    expect(isEditableElement(islandChild)).toBe(false);
    expect(isEditableElement(null)).toBe(false);
    expect(isNativeTextField(null)).toBe(false);
  });
});

describe('[GEST-4] rule 4: bare navigation keys in composite widgets and form controls', () => {
  function pagesRig(): Rig {
    const r = rig();
    r.add('page.next', [{ key: 'PageDown' }, { key: 'ArrowDown', alt: true }], { group: 'pages' });
    r.add('page.last', [{ key: 'ArrowDown', mod: true }], { group: 'pages' });
    return r;
  }

  it.each(['toolbar', 'menu', 'listbox', 'grid', 'tree', 'tablist', 'radiogroup', 'slider'])(
    'leaves PageDown and ⌥↓ to a %s',
    (role) => {
      const r = pagesRig();
      const widget = make('div', { role });
      const item = make('span', {}, widget);
      expect(r.down({ key: 'PageDown', target: item }).defaultPrevented).toBe(false);
      expect(r.down({ key: 'ArrowDown', altKey: true, target: item }).defaultPrevented).toBe(false);
      expect(r.runs).toEqual([]);
    },
  );

  it.each([
    ['a range input', 'input', { type: 'range' }],
    ['a checkbox', 'input', { type: 'checkbox' }],
    ['a select', 'select', {}],
  ])('leaves PageDown to %s', (_label, tag, attrs) => {
    const r = pagesRig();
    expect(r.down({ key: 'PageDown', target: make(tag, attrs) }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('still runs ⌘ chords inside a composite widget, and bare keys elsewhere', () => {
    const r = pagesRig();
    const toolbar = make('div', { role: 'toolbar' });
    const button = make('button', {}, toolbar);
    expect(r.down({ key: 'ArrowDown', target: button, ...CMD }).defaultPrevented).toBe(true);
    expect(r.down({ key: 'PageDown', target: make('div') }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['page.last', 'page.next']);
  });
});

describe('[GEST-4] rule 5: displayOnly actions and the Space hold (view.panHold)', () => {
  function panRig(): Rig {
    const r = rig();
    r.add('view.panHold', [{ key: ' ' }], { group: 'view', displayOnly: true });
    r.add('text.bold', [{ key: 'b', mod: true }], { group: 'text', displayOnly: true });
    return r;
  }

  it('never runs a displayOnly action from its chord', () => {
    const r = panRig();
    const box = make('div', { contenteditable: 'true' });
    expect(r.down({ key: 'b', target: box, ...CMD }).defaultPrevented).toBe(false);
    expect(r.down({ key: 'b', ...CMD }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('holds Space on the canvas: active on the first keydown, claimed while held, released on keyup', () => {
    const r = panRig();
    const canvas = make('canvas');
    expect(r.down({ key: ' ', code: 'Space', target: canvas }).defaultPrevented).toBe(true);
    expect(r.down({ key: ' ', repeat: true, target: canvas }).defaultPrevented).toBe(true);
    r.up(' ');
    r.up(' ');
    expect(r.runs).toEqual([
      ['view.panHold', KEYBOARD_CTX, { active: true }],
      ['view.panHold', KEYBOARD_CTX, { active: false }],
    ]);
  });

  it('ends the hold on a window blur or a hidden page (release) and on dispose', () => {
    const r = panRig();
    r.down({ key: ' ' });
    r.handler.release();
    r.handler.release();
    r.down({ key: ' ' });
    r.handler.dispose();
    expect(r.runs.map(([, , args]) => args)).toEqual([
      { active: true },
      { active: false },
      { active: true },
      { active: false },
    ]);
  });

  it.each<[string, string, Record<string, string>]>([
    ['a button', 'button', {}],
    ['a link', 'a', { href: '#notes' }],
    ['a text input', 'input', {}],
    ['a checkbox', 'input', { type: 'checkbox' }],
    ['a select', 'select', {}],
    ['a textarea', 'textarea', {}],
    ['a summary', 'summary', {}],
    ['a contenteditable box', 'div', { contenteditable: 'true' }],
    ['a role=button element', 'div', { role: 'button' }],
    ['a switch', 'div', { role: 'switch' }],
    ['a slider', 'div', { role: 'slider' }],
    ['a tab', 'div', { role: 'tab' }],
    ['a menu item', 'div', { role: 'menuitem' }],
    ['a toolbar', 'div', { role: 'toolbar' }],
    ['an option', 'div', { role: 'option' }],
  ])('never takes Space from %s', (_label, tag, attrs) => {
    const r = panRig();
    const widget = make(tag, attrs);
    const inner = make('span', {}, widget);
    expect(r.down({ key: ' ', target: widget }).defaultPrevented).toBe(false);
    expect(r.down({ key: ' ', target: inner }).defaultPrevented).toBe(false);
    r.up(' ');
    expect(r.runs).toEqual([]);
  });

  it('takes Space on a link without href, which is not a control', () => {
    const r = panRig();
    expect(r.down({ key: ' ', target: make('a') }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['view.panHold']);
  });

  it.each<[string, KeyInit, (r: Rig) => void]>([
    ['with ⌘', { key: ' ', metaKey: true }, () => undefined],
    ['with ⌥', { key: ' ', altKey: true }, () => undefined],
    ['as a repeat with no hold active', { key: ' ', repeat: true }, () => undefined],
    ['during IME composition', { key: ' ', isComposing: true }, () => undefined],
    [
      'while an overlay is open',
      { key: ' ' },
      (r) => {
        r.setOverlayOpen(true);
      },
    ],
    [
      'while view.panHold is disabled',
      { key: ' ' },
      (r) => {
        r.disable('view.panHold');
      },
    ],
  ])('does not hold Space %s', (_label, init, arrange) => {
    const r = panRig();
    arrange(r);
    expect(r.down(init).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('does not hold Space without a view.panHold action', () => {
    const r = rig();
    expect(r.down({ key: ' ' }).defaultPrevented).toBe(false);
    r.up(' ');
    expect(r.runs).toEqual([]);
  });
});

describe('[GEST-4] rule 7: the Escape chain', () => {
  const STEPS = [...ESCAPE_CHAIN, 'view.focusToggle'] as const;

  function escapeRig() {
    const r = rig();
    let focusChecked = true;
    for (const id of ESCAPE_CHAIN)
      r.add(id, [], { group: id.startsWith('text.') ? 'text' : 'edit' });
    r.add('view.focusToggle', [], { group: 'view', checked: () => focusChecked });
    return {
      ...r,
      setFocusChecked: (checked: boolean) => {
        focusChecked = checked;
      },
    };
  }

  it('walks closeTopOverlay → selection.cancel → text.stopEditing → selection.clear → view.focusToggle', () => {
    expect(ESCAPE_CHAIN).toEqual(['selection.cancel', 'text.stopEditing', 'selection.clear']);
    const r = escapeRig();
    r.closeTopOverlay.mockReturnValueOnce(true);
    expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(true);
    expect(r.runs).toEqual([]);
    const handled: string[] = [];
    for (const id of STEPS) {
      expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(true);
      handled.push(...r.ids().slice(handled.length));
      r.disable(id);
    }
    expect(handled).toEqual([...STEPS]);
    expect(r.runs.every(([, ctx]) => ctx.source === 'keyboard' && ctx.screen === 'editor')).toBe(
      true,
    );
    expect(r.closeTopOverlay).toHaveBeenCalledTimes(STEPS.length + 1);
  });

  it('runs view.focusToggle only while it is checked', () => {
    const r = escapeRig();
    for (const id of ESCAPE_CHAIN) r.disable(id);
    r.setFocusChecked(false);
    expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(false);
    r.setFocusChecked(true);
    r.disable('view.focusToggle');
    expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
  });

  it('leaves an Escape no step handles alone, and does not need any step registered', () => {
    const r = rig();
    expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(false);
    expect(r.closeTopOverlay).toHaveBeenCalledTimes(1);
  });

  it('skips a step whose enabled() throws, and logs it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = rig();
    r.add('selection.cancel', [], {
      enabled: () => {
        throw new Error('broken');
      },
    });
    r.add('selection.clear');
    expect(r.down({ key: 'Escape' }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['selection.clear']);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it.each<[string, KeyInit]>([
    ['⌘Esc', { key: 'Escape', metaKey: true }],
    ['Ctrl+Esc', { key: 'Escape', ctrlKey: true }],
    ['⌥Esc', { key: 'Escape', altKey: true }],
    ['an Escape that ends IME composition', { key: 'Escape', isComposing: true }],
  ])('ignores %s', (_label, init) => {
    const r = escapeRig();
    expect(r.down(init).defaultPrevented).toBe(false);
    expect(r.runs).toEqual([]);
    expect(r.closeTopOverlay).not.toHaveBeenCalled();
  });

  it('runs from a text field too: the first step that applies wins', () => {
    const r = escapeRig();
    r.disable('selection.cancel');
    const layer = make('div', { class: 'text-layer' });
    const box = make('div', { contenteditable: 'true' }, layer);
    expect(r.down({ key: 'Escape', target: box }).defaultPrevented).toBe(true);
    expect(r.ids()).toEqual(['text.stopEditing']);
  });

  it('prevents the default of every Escape it handles and never stops its propagation (B3s selection bar)', () => {
    const r = escapeRig();
    // The entry listener: capture phase on window, as `createLazyKeymap` installs it.
    const capture = (event: KeyboardEvent): void => {
      r.handler.keydown(event, event.defaultPrevented);
    };
    window.addEventListener('keydown', capture, true);
    // A stand-in for B3s's `SelectionActionBar`, which handles Escape in the bubble phase.
    const bar = make('div', { role: 'toolbar' });
    const button = make('button', {}, bar);
    const seenByBar: boolean[] = [];
    bar.addEventListener('keydown', (event) => {
      seenByBar.push(event.defaultPrevented);
    });
    const escape = (): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      button.dispatchEvent(event);
      return event;
    };
    try {
      r.closeTopOverlay.mockReturnValueOnce(true);
      const results = [escape().defaultPrevented];
      for (const id of STEPS) {
        results.push(escape().defaultPrevented);
        r.disable(id);
      }
      results.push(escape().defaultPrevented);
      expect(results).toEqual([true, true, true, true, true, false]);
      expect(seenByBar).toEqual(results);
    } finally {
      window.removeEventListener('keydown', capture, true);
    }
  });
});

describe('[GEST-4] rule 8: clipboard chords', () => {
  function clipboardRig(extra: Partial<Action<unknown>> = {}): Rig {
    const r = rig();
    r.add('edit.copy', [{ key: 'c', mod: true }], extra);
    r.add('edit.cut', [{ key: 'x', mod: true }], extra);
    r.add('edit.paste', [{ key: 'v', mod: true }], extra);
    return r;
  }

  it('runs edit.copy, edit.cut and edit.paste with source keyboard and never prevents the native event', () => {
    const r = clipboardRig();
    for (const key of ['c', 'x', 'v']) {
      expect(r.down({ key, ...CMD }).defaultPrevented).toBe(false);
    }
    expect(r.runs).toEqual([
      ['edit.copy', KEYBOARD_CTX, undefined],
      ['edit.cut', KEYBOARD_CTX, undefined],
      ['edit.paste', KEYBOARD_CTX, undefined],
    ]);
  });

  it('runs a held ⌘V once', () => {
    const r = clipboardRig();
    r.down({ key: 'v', ...CMD });
    expect(r.down({ key: 'v', repeat: true, ...CMD }).defaultPrevented).toBe(false);
    expect(r.ids()).toEqual(['edit.paste']);
  });

  it.each<[string, (r: Rig) => KeyInit]>([
    ['a text input', () => ({ key: 'c', target: make('input') })],
    ['a textarea', () => ({ key: 'x', target: make('textarea') })],
    ['a canvas text box', () => ({ key: 'v', target: make('div', { contenteditable: 'true' }) })],
    ['IME composition', () => ({ key: 'v', isComposing: true })],
    [
      'an open overlay',
      (r) => {
        r.setOverlayOpen(true);
        return { key: 'c' };
      },
    ],
  ])('leaves them native in %s, even for an action marked inEditable', (_label, arrange) => {
    for (const extra of [{}, { inEditable: true }]) {
      const r = clipboardRig(extra);
      const init = arrange(r);
      expect(r.down({ ...init, ...CMD }).defaultPrevented).toBe(false);
      expect(r.runs).toEqual([]);
    }
  });
});
