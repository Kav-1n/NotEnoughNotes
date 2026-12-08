import { describe, expect, it } from 'vitest';
import type { AnyAction, Shortcut } from '@/engine/actions';
import { DEFAULT_PENCIL_PREFS, type PencilPrefs } from '@/engine/gestures/prefs';
import { DEFAULT_GESTURES, type GestureSettings } from '@/model';
import { t } from '@/ui/strings';
import { formatShortcut } from './format';
import { PENCIL_ACTION_KEY } from './settingsRows';
import {
  buildKeyboardSections,
  buildTouchPencilSections,
  categoryOf,
  FAMILY_ROWS,
  GROUP_CATEGORY,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DESCRIPTORS,
  type TouchPencilInput,
} from './shortcutRows';

const apple = (shortcut: Shortcut): string => formatShortcut(shortcut, 'apple');

function action(
  id: string,
  group: AnyAction['group'],
  shortcuts?: readonly Shortcut[],
  title = id,
): AnyAction {
  return {
    id,
    title,
    group,
    ...(shortcuts === undefined ? {} : { shortcuts }),
    enabled: () => true,
    run: () => undefined,
  };
}

describe('[GEST-4] categoryOf', () => {
  it('maps every action group to one of the six mockup categories', () => {
    const ids = new Set(SHORTCUT_CATEGORIES.map((category) => category.id));
    expect(SHORTCUT_CATEGORIES.map((category) => category.id)).toEqual([
      'tools',
      'presets',
      'text',
      'history',
      'zoom',
      'window',
    ]);
    for (const category of Object.values(GROUP_CATEGORY)) expect(ids.has(category)).toBe(true);
    expect(categoryOf(action('edit.duplicate', 'edit'))).toBe('history');
    expect(categoryOf(action('pages.next', 'pages'))).toBe('zoom');
    expect(categoryOf(action('view.zoomIn', 'view'))).toBe('zoom');
    expect(categoryOf(action('notebook.new', 'notebook'))).toBe('window');
  });

  it('lists the window-level view actions under Search & window', () => {
    for (const id of ['view.sidebarToggle', 'view.focusToggle', 'view.toggleDiagnosticsHud'])
      expect(categoryOf(action(id, 'view'))).toBe('window');
  });
});

describe('[GEST-4] buildKeyboardSections', () => {
  it('shows every PRD §6.3 descriptor in mockup order when no action declares a chord', () => {
    const sections = buildKeyboardSections([], apple);
    expect(sections.map((section) => section.id)).toEqual(
      SHORTCUT_CATEGORIES.map((category) => category.id),
    );
    expect(sections.map((section) => section.title)).toEqual(
      SHORTCUT_CATEGORIES.map((category) => t(category.titleKey)),
    );
    const rows = sections.flatMap((section) => section.rows);
    expect(rows.map((row) => row.id)).toEqual(SHORTCUT_DESCRIPTORS.map((d) => d.id));
    expect(rows.every((row) => row.descriptor)).toBe(true);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get('desc.presets')?.keys).toEqual(['1–9']);
    expect(byId.get('desc.undoRedo')).toMatchObject({
      title: t('shortcuts.descUndoRedo'),
      keys: ['⌘Z', '⇧⌘Z'],
    });
    expect(byId.get('desc.panHold')?.keys).toEqual([t('shortcuts.keySpace')]);
    expect(byId.get('desc.pages')?.keys).toEqual(['⌥↑', '⌥↓']);
  });

  it('lets a live action take over a descriptor as soon as it declares any of its chords', () => {
    const undo = action('history.undo', 'history', [{ key: 'z', mod: true }], 'Undo');
    const sections = buildKeyboardSections([undo], apple);
    const history = sections.find((section) => section.id === 'history');
    expect(history?.rows.map((row) => row.id)).toEqual([
      'history.undo',
      'desc.clipboard',
      'desc.duplicateDelete',
    ]);
    expect(history?.rows[0]).toEqual({
      id: 'history.undo',
      title: 'Undo',
      keys: ['⌘Z'],
      descriptor: false,
    });
  });

  it('skips actions without shortcuts and formats with the given platform', () => {
    const sections = buildKeyboardSections(
      [
        action('view.zoomIn', 'view', [{ key: '+', mod: true }], 'Zoom in'),
        action('view.fit', 'view', undefined, 'Fit'),
        action('view.toggleDiagnosticsHud', 'view', [
          { key: 'd', mod: true, shift: true, alt: true },
        ]),
      ],
      (shortcut) => formatShortcut(shortcut, 'other'),
    );
    const zoom = sections.find((section) => section.id === 'zoom');
    expect(zoom?.rows.map((row) => row.id)).toEqual(['view.zoomIn', 'desc.pages', 'desc.panHold']);
    expect(zoom?.rows[0]?.keys).toEqual(['Ctrl++']);
    const window = sections.find((section) => section.id === 'window');
    expect(window?.rows[0]).toMatchObject({
      id: 'view.toggleDiagnosticsHud',
      keys: ['Ctrl+Alt+Shift+D'],
    });
  });

  it('folds the preset and nudge families into one row each instead of one row per key', () => {
    const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const dirs = [
      ['left', 'ArrowLeft'],
      ['right', 'ArrowRight'],
      ['up', 'ArrowUp'],
      ['down', 'ArrowDown'],
    ] as const;
    const actions = [
      ...digits.map((n) =>
        action(`preset.apply:${n}`, 'presets', [{ key: n }], `Apply preset ${n}`),
      ),
      ...dirs.flatMap(([dir, key]) => [
        action(`selection.nudge:${dir}`, 'edit', [{ key }], 'Nudge'),
        action(`selection.nudgeFar:${dir}`, 'edit', [{ key, shift: true }], 'Nudge'),
      ]),
      action('selection.recolor:red', 'edit', [{ key: 'r', mod: true, alt: true }], 'Recolor'),
    ];
    const sections = buildKeyboardSections(actions, apple);
    const presets = sections.find((section) => section.id === 'presets');
    // The live family takes over the descriptor; the width descriptor stays (no live [ or ]).
    expect(presets?.rows).toEqual([
      {
        id: 'preset.apply',
        title: t('shortcuts.descPresets'),
        keys: ['1–9'],
        searchKeys: digits,
        descriptor: false,
      },
      expect.objectContaining({ id: 'desc.width', descriptor: true }),
    ]);
    const history = sections.find((section) => section.id === 'history');
    expect(history?.rows.slice(0, 3)).toEqual([
      {
        id: 'selection.nudge',
        title: t('shortcuts.descNudge'),
        keys: ['←', '→', '↑', '↓'],
        descriptor: false,
      },
      {
        id: 'selection.nudgeFar',
        title: t('shortcuts.descNudgeFar'),
        keys: ['⇧←', '⇧→', '⇧↑', '⇧↓'],
        descriptor: false,
      },
      // An id with a colon outside FAMILY_ROWS keeps its own row.
      { id: 'selection.recolor:red', title: 'Recolor', keys: ['⌥⌘R'], descriptor: false },
    ]);
    expect(Object.keys(FAMILY_ROWS)).toEqual([
      'preset.apply',
      'selection.nudge',
      'selection.nudgeFar',
    ]);
    // The filter sees the folded keycaps.
    const byKey = buildKeyboardSections(actions, apple, '⇧↑');
    expect(byKey.flatMap((section) => section.rows.map((row) => row.id))).toEqual([
      'selection.nudgeFar',
    ]);
  });

  const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  it.each(
    DIGITS.flatMap((digit) => [[digit, 'preset.apply'] as const, [digit, 'desc.presets'] as const]),
  )('the filter %s finds the folded "Favorite presets 1–9" row %s (B12-fix nit 4)', (digit, id) => {
    // The live family (B3's preset.apply:1…9) folds into `preset.apply`; with no live action, the descriptor shows.
    const actions =
      id === 'preset.apply'
        ? DIGITS.map((n) =>
            action(`preset.apply:${n}`, 'presets', [{ key: n }], `Apply preset ${n}`),
          )
        : [];
    const rows = buildKeyboardSections(actions, apple, digit).flatMap((section) => section.rows);
    const row = rows.find((r) => r.id === id);
    expect(row).toBeDefined();
    // The row still shows its one folded keycap.
    expect(row?.title).toBe(t('shortcuts.descPresets'));
    expect(row?.keys).toEqual(['1–9']);
  });

  it('filters by title or keycap, trimmed and case-insensitive, and drops empty categories', () => {
    const undo = action('history.undo', 'history', [{ key: 'z', mod: true }], 'Undo');
    const byTitle = buildKeyboardSections([undo], apple, '  UNDO ');
    expect(byTitle.map((section) => section.id)).toEqual(['history']);
    expect(byTitle[0]?.rows.map((row) => row.id)).toEqual(['history.undo']);
    const byKey = buildKeyboardSections([undo], apple, '⌘z');
    expect(byKey.flatMap((section) => section.rows.map((row) => row.id))).toContain('history.undo');
    expect(buildKeyboardSections([undo], apple, 'no such shortcut')).toEqual([]);
    expect(buildKeyboardSections([undo], apple, '   ')).toHaveLength(SHORTCUT_CATEGORIES.length);
  });
});

function input(patch: Partial<TouchPencilInput> = {}, gestures: Partial<GestureSettings> = {}) {
  return {
    gestures: { ...DEFAULT_GESTURES, ...gestures },
    pencil: DEFAULT_PENCIL_PREFS,
    oneFingerMode: 'scroll' as const,
    hoverPreview: true,
    pencilInteraction: false,
    ...patch,
  };
}

function rowsOf(sections: ReturnType<typeof buildTouchPencilSections>, id: 'touch' | 'pencil') {
  return new Map(
    (sections.find((section) => section.id === id)?.rows ?? []).map((row) => [row.id, row]),
  );
}

describe('[GEST-4] buildTouchPencilSections', () => {
  it('documents the default gestures, with the web Pencil note instead of double-tap and squeeze', () => {
    const sections = buildTouchPencilSections(input());
    expect(sections.map((section) => [section.id, section.title])).toEqual([
      ['touch', t('shortcuts.catTouch')],
      ['pencil', t('shortcuts.catPencil')],
    ]);
    const touch = sections[0]?.rows ?? [];
    expect(touch.map((row) => row.id)).toEqual([
      'touch.tap2',
      'touch.tap3',
      'touch.hold',
      'touch.pinch',
      'touch.drag2',
      'touch.drag1',
      'touch.doubleTap1',
      'touch.longPress1',
      'touch.tap4',
    ]);
    const rows = rowsOf(sections, 'touch');
    expect(rows.get('touch.tap2')).toEqual({
      id: 'touch.tap2',
      gesture: t('shortcuts.touchTap2'),
      action: t('editor.undo'),
      off: false,
    });
    expect(rows.get('touch.tap3')?.action).toBe(t('editor.redo'));
    expect(rows.get('touch.drag1')?.action).toBe(t('shortcuts.touchDrag2Action'));
    expect(rows.get('touch.longPress1')?.action).toBe(t('settings.longPressContext'));
    expect(rows.get('touch.tap4')).toMatchObject({ action: t('settings.optOff'), off: true });
    const pencil = sections[1];
    expect(pencil?.rows.map((row) => row.id)).toEqual([
      'pencil.scribble',
      'pencil.hold',
      'pencil.hover',
    ]);
    expect(pencil?.rows.every((row) => !row.off)).toBe(true);
    expect(pencil?.note).toBe(t('settings.pencilWebNote'));
  });

  it('marks every gesture the user turned off', () => {
    const sections = buildTouchPencilSections(
      input(
        { oneFingerMode: 'nothing', hoverPreview: false },
        {
          'touch.tap2': 'none',
          'touch.tap3': 'none',
          'touch.hold2': 'none',
          'touch.hold3': 'none',
          'touch.longPress1': 'none',
          'scribbleErase.enabled': false,
          'snap.enabled': false,
        },
      ),
    );
    const off = [...rowsOf(sections, 'touch').values(), ...rowsOf(sections, 'pencil').values()]
      .filter((row) => row.off)
      .map((row) => row.id);
    expect(off).toEqual([
      'touch.tap2',
      'touch.tap3',
      'touch.hold',
      'touch.drag1',
      'touch.longPress1',
      'touch.tap4',
      'pencil.scribble',
      'pencil.hold',
      'pencil.hover',
    ]);
    for (const id of off) {
      const row = rowsOf(sections, 'touch').get(id) ?? rowsOf(sections, 'pencil').get(id);
      expect(row?.action).toBe(t('settings.optOff'));
    }
  });

  it('follows the double-tap, draw, radial and Focus choices', () => {
    const rows = rowsOf(
      buildTouchPencilSections(
        input(
          { oneFingerMode: 'draw' },
          {
            'touch.tap2': 'none',
            'touch.doubleTap2': 'history.undo',
            'touch.longPress1': 'palette.radial',
            'touch.tap4': 'view.focusToggle',
          },
        ),
      ),
      'touch',
    );
    expect(rows.get('touch.tap2')).toMatchObject({
      gesture: t('shortcuts.touchDoubleTap2'),
      action: t('editor.undo'),
      off: false,
    });
    expect(rows.get('touch.drag1')?.action).toBe(t('settings.oneFingerDraw'));
    expect(rows.get('touch.longPress1')?.action).toBe(t('settings.radialPalette'));
    expect(rows.get('touch.tap4')).toMatchObject({ action: t('editor.focusMode'), off: false });
  });

  it('lists Pencil double-tap and squeeze only when they reach the app', () => {
    const pencil: PencilPrefs = {
      ...DEFAULT_PENCIL_PREFS,
      doubleTap: 'off',
      squeeze: 'radialPalette',
    };
    const sections = buildTouchPencilSections(input({ pencilInteraction: true, pencil }));
    const rows = rowsOf(sections, 'pencil');
    expect([...rows.keys()]).toEqual([
      'pencil.scribble',
      'pencil.hold',
      'pencil.hover',
      'pencil.doubleTap',
      'pencil.squeeze',
    ]);
    expect(rows.get('pencil.doubleTap')).toMatchObject({
      gesture: t('shortcuts.pencilDoubleTap'),
      action: t('settings.optOff'),
      off: true,
    });
    expect(rows.get('pencil.squeeze')).toMatchObject({
      gesture: t('shortcuts.pencilSqueeze'),
      action: t(PENCIL_ACTION_KEY.radialPalette),
      off: false,
    });
    expect(sections[1]?.note).toBeUndefined();
  });
});
