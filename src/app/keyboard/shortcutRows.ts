/**
 * Pure row builders for the `Gestures & shortcuts` overlay (B12 item 6, `components.md` §6.1, PRD §6.3, AM3b).
 *
 * Keyboard tab: every live action that declares at least one shortcut, grouped into the six mockup categories (every
 * `ActionGroup` member maps to one), plus the PRD §6.3 descriptor rows for chords no live action declares yet (tools
 * and presets before B3, clipboard before B3s, and engine chords on the Library). A descriptor hides as soon as any
 * of its chords belongs to a live action, so the live rows take over without duplicates.
 *
 * Touch & Pencil tab: the live gesture and Pencil settings, so the sheet never documents a gesture the user turned
 * off (11-settings.md §2.2–§2.3, ADR-0006 §3–§4).
 */
import type { ActionGroup, AnyAction, Shortcut } from '@/engine/actions';
import {
  holdRepeatOn,
  longPressChoice,
  type PencilAction,
  type PencilPrefs,
  tap4FocusOn,
  tapChoice,
} from '@/engine/gestures/prefs';
import type { GestureSettings } from '@/model';
import { type StringKeyWithoutParams, t } from '@/ui/strings';
import type { OneFingerMode } from '../services/device';
import { chordOf } from './keymap';
import { PENCIL_ACTION_KEY } from './settingsRows';

export type ShortcutCategoryId = 'tools' | 'presets' | 'text' | 'history' | 'zoom' | 'window';

/** Mockup order (`docs/design/mockups/shortcuts.html`). */
export const SHORTCUT_CATEGORIES: readonly {
  readonly id: ShortcutCategoryId;
  readonly titleKey: StringKeyWithoutParams;
}[] = Object.freeze([
  { id: 'tools', titleKey: 'shortcuts.catTools' },
  { id: 'presets', titleKey: 'shortcuts.catSizePresets' },
  { id: 'text', titleKey: 'shortcuts.catTextFormat' },
  { id: 'history', titleKey: 'shortcuts.catHistoryClipboard' },
  { id: 'zoom', titleKey: 'shortcuts.catZoomPages' },
  { id: 'window', titleKey: 'shortcuts.catSearchWindow' },
]);

/** Every `ActionGroup` member maps to a category (AM3b). */
export const GROUP_CATEGORY: Readonly<Record<ActionGroup, ShortcutCategoryId>> = Object.freeze({
  tools: 'tools',
  presets: 'presets',
  text: 'text',
  history: 'history',
  edit: 'history',
  view: 'zoom',
  pages: 'zoom',
  find: 'window',
  notebook: 'window',
  app: 'window',
});

/** Window-level `view` actions the mockup lists under Search & window. */
const ID_CATEGORY: Readonly<Record<string, ShortcutCategoryId>> = Object.freeze({
  'view.sidebarToggle': 'window',
  'view.focusToggle': 'window',
  'view.toggleDiagnosticsHud': 'window',
});

export function categoryOf(action: Pick<AnyAction, 'id' | 'group'>): ShortcutCategoryId {
  return ID_CATEGORY[action.id] ?? GROUP_CATEGORY[action.group];
}

interface Descriptor {
  readonly id: string;
  readonly titleKey: StringKeyWithoutParams;
  readonly category: ShortcutCategoryId;
  /** The chords the row documents (a live action declaring any of them hides the row). */
  readonly chords: readonly Shortcut[];
  /** Keycaps when they differ from one cap per chord (`1–9`). */
  readonly caps?: readonly string[];
}

const k = (key: string, mods: Omit<Shortcut, 'key'> = {}): Shortcut => ({ key, ...mods });
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => k(d));

/** PRD §6.3 rows (`shortcuts.desc*`, mockup copy). */
export const SHORTCUT_DESCRIPTORS: readonly Descriptor[] = Object.freeze([
  {
    id: 'desc.tools',
    titleKey: 'shortcuts.descTools',
    category: 'tools',
    chords: [k('p'), k('h'), k('e')],
  },
  {
    id: 'desc.toolsMore',
    titleKey: 'shortcuts.descToolsMore',
    category: 'tools',
    chords: [k('l'), k('s'), k('t')],
  },
  {
    id: 'desc.previousTool',
    titleKey: 'shortcuts.descPreviousTool',
    category: 'tools',
    chords: [k('x')],
  },
  { id: 'desc.radial', titleKey: 'shortcuts.descRadial', category: 'tools', chords: [k('r')] },
  {
    id: 'desc.width',
    titleKey: 'shortcuts.descWidth',
    category: 'presets',
    chords: [k('['), k(']')],
  },
  {
    id: 'desc.presets',
    titleKey: 'shortcuts.descPresets',
    category: 'presets',
    chords: DIGITS,
    caps: ['1–9'],
  },
  {
    id: 'desc.textFormat',
    titleKey: 'shortcuts.descTextFormat',
    category: 'text',
    chords: [k('b', { mod: true }), k('i', { mod: true }), k('u', { mod: true })],
  },
  {
    id: 'desc.undoRedo',
    titleKey: 'shortcuts.descUndoRedo',
    category: 'history',
    chords: [k('z', { mod: true }), k('z', { mod: true, shift: true })],
  },
  {
    id: 'desc.clipboard',
    titleKey: 'shortcuts.descClipboard',
    category: 'history',
    chords: [k('x', { mod: true }), k('c', { mod: true }), k('v', { mod: true })],
  },
  {
    id: 'desc.duplicateDelete',
    titleKey: 'shortcuts.descDuplicateDelete',
    category: 'history',
    chords: [k('d', { mod: true }), k('Backspace')],
  },
  {
    id: 'desc.zoom',
    titleKey: 'shortcuts.descZoom',
    category: 'zoom',
    chords: [k('+', { mod: true }), k('-', { mod: true }), k('0', { mod: true })],
  },
  {
    id: 'desc.pages',
    titleKey: 'shortcuts.descPages',
    category: 'zoom',
    chords: [k('ArrowUp', { alt: true }), k('ArrowDown', { alt: true })],
  },
  { id: 'desc.panHold', titleKey: 'editor.panHold', category: 'zoom', chords: [k(' ')] },
  {
    id: 'desc.matches',
    titleKey: 'shortcuts.descMatches',
    category: 'window',
    chords: [k('g', { mod: true }), k('g', { mod: true, shift: true })],
  },
  {
    id: 'desc.focus',
    titleKey: 'shortcuts.descFocus',
    category: 'window',
    chords: [k('.', { mod: true })],
  },
]);

/**
 * Live action families the sheet folds into one row, so per-key actions do not repeat a title once per key: B3's
 * `preset.apply:1`…`9` take the mockup row "Favorite presets 1–9", and B3s's `selection.nudge:<dir>` and
 * `selection.nudgeFar:<dir>` one row each with their four arrow keycaps (04-selection-objects.md: arrows nudge 1 pt,
 * Shift + Arrow 10 pt). The row id is the family (`preset.apply`).
 */
export const FAMILY_ROWS: Readonly<
  Record<string, { readonly titleKey: StringKeyWithoutParams; readonly caps?: readonly string[] }>
> = Object.freeze({
  'preset.apply': { titleKey: 'shortcuts.descPresets', caps: ['1–9'] },
  'selection.nudge': { titleKey: 'shortcuts.descNudge' },
  'selection.nudgeFar': { titleKey: 'shortcuts.descNudgeFar' },
});

const familyOf = (id: string): string | undefined => {
  const colon = id.indexOf(':');
  return colon > 0 ? id.slice(0, colon) : undefined;
};

export interface KeyboardRow {
  readonly id: string;
  readonly title: string;
  readonly keys: readonly string[];
  /**
   * Every key a folded keycap stands for, for the filter only (B12-fix nit 4): "1–9" shows one cap, yet typing any
   * digit finds the row. Absent when `keys` already lists every key.
   */
  readonly searchKeys?: readonly string[];
  /** `true` for a PRD §6.3 descriptor (no live action yet). */
  readonly descriptor: boolean;
}

export interface KeyboardSection {
  readonly id: ShortcutCategoryId;
  readonly title: string;
  readonly rows: readonly KeyboardRow[];
}

/**
 * Keyboard tab sections in mockup order; empty categories are dropped. `query` filters rows by title, keycap or any key
 * a folded keycap stands for (`searchKeys`), case-insensitive and trimmed.
 */
export function buildKeyboardSections(
  actions: readonly AnyAction[],
  format: (shortcut: Shortcut) => string,
  query = '',
): KeyboardSection[] {
  const live = new Set<string>();
  const byCategory = new Map<ShortcutCategoryId, KeyboardRow[]>();
  const push = (category: ShortcutCategoryId, row: KeyboardRow): void => {
    const list = byCategory.get(category);
    if (list === undefined) byCategory.set(category, [row]);
    else list.push(row);
  };
  const families = new Map<string, string[]>();
  for (const action of actions) {
    const shortcuts = action.shortcuts ?? [];
    if (shortcuts.length === 0) continue;
    for (const shortcut of shortcuts) live.add(chordOf(shortcut));
    const family = familyOf(action.id);
    const fold = family === undefined ? undefined : FAMILY_ROWS[family];
    if (family !== undefined && fold !== undefined) {
      const keys = families.get(family);
      if (keys !== undefined) {
        keys.push(...shortcuts.map(format));
        continue;
      }
      const first = shortcuts.map(format);
      families.set(family, first);
      // `first` is the family's key list: later members push their keys into it, so the filter sees all of them.
      push(categoryOf(action), {
        id: family,
        title: t(fold.titleKey),
        keys: fold.caps ?? first,
        ...(fold.caps === undefined ? {} : { searchKeys: first }),
        descriptor: false,
      });
      continue;
    }
    push(categoryOf(action), {
      id: action.id,
      title: action.title,
      keys: shortcuts.map(format),
      descriptor: false,
    });
  }
  for (const descriptor of SHORTCUT_DESCRIPTORS) {
    if (descriptor.chords.some((chord) => live.has(chordOf(chord)))) continue;
    push(descriptor.category, {
      id: descriptor.id,
      title: t(descriptor.titleKey),
      keys: descriptor.caps ?? descriptor.chords.map(format),
      ...(descriptor.caps === undefined ? {} : { searchKeys: descriptor.chords.map(format) }),
      descriptor: true,
    });
  }
  const needle = query.trim().toLocaleLowerCase();
  const hit = (key: string): boolean => key.toLocaleLowerCase().includes(needle);
  const matches = (row: KeyboardRow): boolean =>
    needle === '' ||
    row.title.toLocaleLowerCase().includes(needle) ||
    row.keys.some(hit) ||
    row.searchKeys?.some(hit) === true;
  const out: KeyboardSection[] = [];
  for (const category of SHORTCUT_CATEGORIES) {
    const rows = (byCategory.get(category.id) ?? []).filter(matches);
    if (rows.length > 0) out.push({ id: category.id, title: t(category.titleKey), rows });
  }
  return out;
}

// --- Touch & Pencil tab --------------------------------------------------------------------------------------------

export type { OneFingerMode } from '../services/device';

export interface TouchPencilInput {
  readonly gestures: GestureSettings;
  readonly pencil: PencilPrefs;
  readonly oneFingerMode: OneFingerMode;
  /** Device setting `hoverPreview` (B3 owns its Settings row). */
  readonly hoverPreview: boolean;
  /** `PlatformCaps.pencilInteraction`: Pencil double-tap and squeeze reach the app (B15 native shell). */
  readonly pencilInteraction: boolean;
}

export interface GestureRow {
  readonly id: string;
  readonly gesture: string;
  readonly action: string;
  /** `true` when the user turned the gesture off. */
  readonly off: boolean;
}

export interface GestureSection {
  readonly id: 'touch' | 'pencil';
  readonly title: string;
  readonly rows: readonly GestureRow[];
  /** A note under the rows (the web Pencil note when double-tap and squeeze can't reach Safari). */
  readonly note?: string;
}

function row(id: string, gesture: string, action: string | null): GestureRow {
  return { id, gesture, action: action ?? t('settings.optOff'), off: action === null };
}

export function buildTouchPencilSections(input: TouchPencilInput): GestureSection[] {
  const { gestures, pencil, oneFingerMode, hoverPreview, pencilInteraction } = input;
  const tap = (fingers: 2 | 3): GestureRow => {
    const choice = tapChoice(gestures, fingers);
    const single = fingers === 2 ? t('shortcuts.touchTap2') : t('shortcuts.touchTap3');
    const double = fingers === 2 ? t('shortcuts.touchDoubleTap2') : t('shortcuts.touchDoubleTap3');
    const action = fingers === 2 ? t('editor.undo') : t('editor.redo');
    return row(
      `touch.tap${String(fingers)}`,
      choice === 'double' ? double : single,
      choice === 'off' ? null : action,
    );
  };
  const longPress = longPressChoice(gestures);
  const oneFinger =
    oneFingerMode === 'draw'
      ? t('settings.oneFingerDraw')
      : oneFingerMode === 'nothing'
        ? null
        : t('shortcuts.touchDrag2Action');
  const touch: GestureRow[] = [
    tap(2),
    tap(3),
    row(
      'touch.hold',
      t('shortcuts.touchHold'),
      holdRepeatOn(gestures) ? t('shortcuts.touchHoldAction') : null,
    ),
    row('touch.pinch', t('shortcuts.touchPinch'), t('shortcuts.touchPinchAction')),
    row('touch.drag2', t('shortcuts.touchDrag2'), t('shortcuts.touchDrag2Action')),
    row('touch.drag1', t('shortcuts.touchDrag1'), oneFinger),
    row('touch.doubleTap1', t('shortcuts.touchDoubleTap1'), t('shortcuts.touchDoubleTap1Action')),
    row(
      'touch.longPress1',
      t('settings.longPressLabel'),
      longPress === 'context'
        ? t('settings.longPressContext')
        : longPress === 'radial'
          ? t('settings.radialPalette')
          : null,
    ),
    row(
      'touch.tap4',
      t('shortcuts.touchTap4'),
      tap4FocusOn(gestures) ? t('editor.focusMode') : null,
    ),
  ];
  const pencilRows: GestureRow[] = [
    row(
      'pencil.scribble',
      t('shortcuts.pencilScribble'),
      gestures['scribbleErase.enabled'] ? t('shortcuts.pencilScribbleAction') : null,
    ),
    row(
      'pencil.hold',
      t('shortcuts.pencilHold'),
      gestures['snap.enabled'] ? t('shortcuts.pencilHoldAction') : null,
    ),
    row(
      'pencil.hover',
      t('shortcuts.pencilHover'),
      hoverPreview ? t('shortcuts.pencilHoverAction') : null,
    ),
  ];
  if (pencilInteraction) {
    const action = (value: PencilAction): string | null =>
      value === 'off' ? null : t(PENCIL_ACTION_KEY[value]);
    pencilRows.push(
      row('pencil.doubleTap', t('shortcuts.pencilDoubleTap'), action(pencil.doubleTap)),
      row('pencil.squeeze', t('shortcuts.pencilSqueeze'), action(pencil.squeeze)),
    );
  }
  return [
    { id: 'touch', title: t('shortcuts.catTouch'), rows: touch },
    {
      id: 'pencil',
      title: t('shortcuts.catPencil'),
      rows: pencilRows,
      ...(pencilInteraction ? {} : { note: t('settings.pencilWebNote') }),
    },
  ];
}
