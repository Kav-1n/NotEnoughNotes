/**
 * Component tests for the selection action bar (B3s-fix rulings 5, 7, 8, 13 to 15 and 17; B3s-fix2 rulings 1 to 4) on
 * a fake engine.
 * - Expected positions come from the design numbers (04-selection-objects §1 and §1.1, components.md §2.1) and the
 *   engine's hit-zone constants, with local helpers: never from `placeSelectionBar`, so the same tests judge any
 *   implementation of the bar (the old-code proof in docs/notes/B3s-ui.md runs them against the pre-fix files).
 * - jsdom does no layout, so `offsetWidth` and `offsetHeight` are mocked: the bar is `BAR_W` × 52, the recolour row
 *   one 52 pt row of 46 pt swatch cells plus the stroke width Stepper, and the More menu `MENU_W` × `MENU_H`.
 * - The safe area starts below the top chrome: the 20 pt edge band plus the 52 pt tool pill (48 pt compact, plus the
 *   compact title row), so every popup and the bar keep their top edge at or under `SAFE_TOP`.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { WidthClass } from '@/app/layout';
import { ServicesProvider, type AppServices } from '@/app/services';
import { SIZE_PX } from '@/design/tokens';
import type { Rect } from '@/engine';
import type { Action, ActionContext } from '@/engine/actions/types';
import { HANDLE_ZONE_PT, ROTATE_HANDLE_OFFSET_PX } from '@/engine/selection/transform';
import { HIGHLIGHTER_PALETTE, PEN_PALETTE } from '@/ink';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { OverlayHost, resetOverlayStack, type WritingHand } from '@/ui/overlays';
import { t } from '@/ui/strings';
import {
  BOX,
  createFakeEngine,
  EDITABLE_STATUS,
  imageSelection,
  inkSelection,
  READ_ONLY_STATUS,
  type FakeEngine,
} from './__fixtures__/engine';
import { SelectionActionBar } from './SelectionActionBar';
import styles from './SelectionActionBar.module.css';
import { moreMenuGroups } from './SelectionMoreMenu';

vi.mock('@/engine/core/engine', async () => {
  const kit = await import('./__fixtures__/engine');
  return { engineRuntime: kit.runtimeOf };
});

const TOOLBAR: ActionContext = { screen: 'editor', source: 'toolbar' };
const MENU: ActionContext = { screen: 'editor', source: 'menu' };
const KEYBOARD: ActionContext = { screen: 'editor', source: 'keyboard' };

// Design numbers: 04-selection-objects §1 (14 pt gap, 136 pt flip), §1.1 (26 pt rotate pill), components.md §2.1
// (8 pt satellite gap), the toolbar height token and the engine's 44 pt hit zones.
const GAP = 14;
const PILL = 26;
const SATELLITE_GAP = 8;
const EDGE = SIZE_PX.edgeBand;
const BAR_H = SIZE_PX.toolbarHeight;
// The mocked layout.
const BAR_W = 320;
const PALETTE_H = SIZE_PX.touchMin + 8;
const SWATCH_CELL = SIZE_PX.touchMin + 2;
const MENU_W = 260;
const MENU_H = 320;
const VIEWPORT = { w: 1180, h: 820 } as const;
// B3s-fix2 ruling 2: the top chrome's bottom edge (the edge band plus the tool pill; compact adds the title row).
const SAFE_TOP = EDGE + BAR_H;
const SAFE_TOP_COMPACT = 96;
// The recolour row's stroke width Stepper (two 44 pt buttons and the value cell) and its divider.
const ROW_STEPPER_W = 173;
// A box low enough that the bar and the recolour row both fit above it.
const LOW_BOX: Rect = { x: 100, y: 300, w: 200, h: 100 };

const BAR_ACTION_IDS: readonly string[] = [
  'edit.cut',
  'edit.copy',
  'edit.duplicate',
  'edit.delete',
  'selection.recolor',
  'selection.convertToText',
  'selection.reweight',
  'selection.scale',
  'selection.shareImage',
  'selection.moveToPage',
  'selection.moveHere',
  'selection.rotate90',
  'selection.clear',
  'selection.cancel',
  'image.crop',
  'image.bringForward',
  'image.sendBackward',
];

type Run = Mock<(ctx: ActionContext, args: unknown) => void>;

interface ActionsKit {
  run(id: string): Run;
  /** Turns one action on or off and calls `changed()`, as an owner does. */
  setEnabled(id: string, on: boolean): void;
  /** Turns every action on or off without `changed()` (read-only arrives through the status topic). */
  setWritable(on: boolean): void;
  unregister(id: string): void;
}

let handle: TestServicesHandle;
let services: AppServices;

function setViewport(w: number, h: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
}

function laidOut(el: HTMLElement): { readonly w: number; readonly h: number } {
  if (el.getAttribute('role') === 'toolbar') return { w: BAR_W, h: BAR_H };
  if (
    el.getAttribute('role') === 'group' &&
    el.getAttribute('aria-label') === t('selection.recolor')
  ) {
    const swatches = el.querySelectorAll('[aria-pressed]').length;
    return { w: swatches * SWATCH_CELL + ROW_STEPPER_W, h: PALETTE_H };
  }
  if (el.id.endsWith('-more')) return { w: MENU_W, h: MENU_H };
  return { w: 0, h: 0 };
}

beforeEach(async () => {
  setViewport(VIEWPORT.w, VIEWPORT.h);
  handle = await createTestServices();
  services = handle.services;
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut(this).w;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return laidOut(this).h;
  });
});

afterEach(async () => {
  cleanup();
  resetOverlayStack();
  vi.restoreAllMocks();
  setViewport(1024, 768);
  await handle.dispose();
});

function registerActions(
  ids: readonly string[] = BAR_ACTION_IDS,
  titles: Readonly<Record<string, string>> = {},
): ActionsKit {
  const state = { writable: true };
  const off = new Set<string>();
  const runs = new Map<string, Run>();
  const unregisters = new Map<string, () => void>();
  for (const id of ids) {
    const run: Run = vi.fn<(ctx: ActionContext, args: unknown) => void>();
    runs.set(id, run);
    const action: Action<unknown> = {
      id,
      title: titles[id] ?? id,
      group: 'edit',
      enabled: () => state.writable && !off.has(id),
      run,
    };
    unregisters.set(id, services.actions.register(action));
  }
  return {
    run: (id) => {
      const run = runs.get(id);
      if (run === undefined) throw new Error(`no test action ${id}`);
      return run;
    },
    setEnabled: (id, on) => {
      if (on) off.delete(id);
      else off.add(id);
      act(() => {
        services.actions.changed();
      });
    },
    setWritable: (on) => {
      state.writable = on;
    },
    unregister: (id) => {
      act(() => {
        unregisters.get(id)?.();
      });
    },
  };
}

function renderBar(
  fake: FakeEngine,
  opts: { readonly widthClass?: WidthClass; readonly hand?: WritingHand } = {},
): ReturnType<typeof render> {
  return render(
    <ServicesProvider services={services}>
      <OverlayHost />
      <SelectionActionBar
        engine={fake.engine}
        widthClass={opts.widthClass ?? 'regular'}
        hand={opts.hand ?? 'right'}
      />
    </ServicesProvider>,
  );
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing test value');
  return value;
}

/** An asymmetric matcher for a float argument (the size steps divide). */
function near(value: number): unknown {
  return expect.closeTo(value, 6) as unknown;
}

function focused(): HTMLElement {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) throw new Error('nothing is focused');
  return el;
}

function toolbar(): HTMLElement {
  return screen.getByRole('toolbar', { name: t('selection.barLabel') });
}

function barButton(name: string): HTMLElement {
  return within(toolbar()).getByRole('button', { name });
}

function barRect(): Rect {
  const el = toolbar();
  return { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: BAR_W, h: BAR_H };
}

function palette(): HTMLElement {
  return screen.getByRole('group', { name: t('selection.recolor') });
}

function queryPalette(): HTMLElement | null {
  return screen.queryByRole('group', { name: t('selection.recolor') });
}

function openPalette(): HTMLElement {
  fireEvent.click(barButton(t('selection.recolor')));
  return palette();
}

function openMore(): HTMLElement {
  fireEvent.click(barButton(t('selection.more')));
  return screen.getByRole('menu', { name: t('selection.more') });
}

/** The positioned box around the open More menu. */
function moreAnchor(): HTMLElement {
  const menu = screen.getByRole('menu', { name: t('selection.more') });
  const box = menu.closest<HTMLElement>('[id$="-more"]');
  if (box === null) throw new Error('no More anchor');
  return box;
}

function menuitem(name: string): HTMLElement {
  return screen.getByRole('menuitem', { name });
}

/**
 * The Stepper group named `name`. Since Q2b (Q2 review A7) the More menu's control group takes the Size Stepper's
 * name, so two groups answer to Size: take the innermost one.
 */
function stepper(name: string): HTMLElement {
  const groups = screen.getAllByRole('group', { name });
  const inner = groups.filter((g) => !groups.some((other) => other !== g && g.contains(other)));
  const [only, ...rest] = inner;
  if (only === undefined || rest.length > 0) {
    throw new Error(`expected one innermost ${name} group, found ${String(inner.length)}`);
  }
  return only;
}

function stepButton(group: HTMLElement, dir: 'up' | 'down'): HTMLElement {
  return within(group).getByRole('button', {
    name: t(dir === 'up' ? 'a11y.stepperIncrease' : 'a11y.stepperDecrease'),
  });
}

/** The row's swatches: its toggle buttons (the Stepper's buttons carry no `aria-pressed`). */
function swatches(group: HTMLElement): HTMLElement[] {
  return within(group)
    .getAllByRole('button')
    .filter((b) => b.hasAttribute('aria-pressed'));
}

function swatchNames(group: HTMLElement): (string | null)[] {
  return swatches(group).map((b) => b.getAttribute('aria-label'));
}

function rowRect(row: HTMLElement): Rect {
  const w = Math.min(row.offsetWidth, window.innerWidth - 2 * EDGE);
  return { x: parseFloat(row.style.left), y: parseFloat(row.style.top), w, h: PALETTE_H };
}

/** The engine's 44 × 44 pt hit zones of the drawn handles: the rotate zone above the top edge and the 8 box handles. */
function handleZones(box: Rect): Rect[] {
  const half = HANDLE_ZONE_PT / 2;
  const zone = (x: number, y: number): Rect => ({
    x: x - half,
    y: y - half,
    w: HANDLE_ZONE_PT,
    h: HANDLE_ZONE_PT,
  });
  const zones = [zone(box.x + box.w / 2, box.y - ROTATE_HANDLE_OFFSET_PX)];
  for (const fx of [0, 0.5, 1]) {
    for (const fy of [0, 0.5, 1]) {
      if (fx !== 0.5 || fy !== 0.5) zones.push(zone(box.x + fx * box.w, box.y + fy * box.h));
    }
  }
  return zones;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** With handles drawn, the bar's bottom edge sits at the rotate pill's top − 14 pt and never in the rotate zone. */
function barBottomAbove(box: Rect): number {
  const pillTop = box.y - ROTATE_HANDLE_OFFSET_PX - PILL / 2;
  const rotateZoneTop = box.y - ROTATE_HANDLE_OFFSET_PX - HANDLE_ZONE_PT / 2;
  return Math.min(pillTop - GAP, rotateZoneTop);
}

const COBALT = must(PEN_PALETTE.find((s) => s.id === 'cobalt'));
const MINT = must(HIGHLIGHTER_PALETTE.find((s) => s.id === 'mint'));
const HIGHLIGHTER_ONLY = { hasPen: false, highlighterOnly: true, penWidth: null } as const;

describe('SelectionActionBar anatomy (D2.1, 04 §1.1)', () => {
  it('shows Cut, Copy, Duplicate | Recolor, Convert to text | More in that order, with Delete in More only', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    expect(screen.getByRole('region', { name: t('selection.region') })).toBeTruthy();
    const names = within(toolbar())
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual([
      t('selection.cut'),
      t('selection.copy'),
      t('selection.duplicate'),
      t('selection.recolor'),
      t('selection.convertToText'),
      t('selection.more'),
    ]);
    expect(barButton(t('selection.convertToText')).textContent).toBe(
      t('selection.convertToTextLabel'),
    );
    openMore();
    expect(menuitem(t('selection.delete'))).toBeTruthy();
  });

  it('hides Recolor and Convert for an image selection', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: imageSelection() }));
    const names = within(toolbar())
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual([
      t('selection.cut'),
      t('selection.copy'),
      t('selection.duplicate'),
      t('selection.more'),
    ]);
  });

  it('renders nothing for an empty selection and drops every subscription on unmount', () => {
    registerActions();
    const fake = createFakeEngine();
    const view = renderBar(fake);
    expect(screen.queryByRole('toolbar')).toBeNull();
    act(() => {
      fake.set('selection', inkSelection());
    });
    expect(toolbar()).toBeTruthy();
    view.unmount();
    for (const topic of ['selection', 'status', 'page', 'camera'] as const) {
      expect(fake.listeners(topic)).toBe(0);
    }
  });
});

describe('SelectionActionBar recolour row and width Stepper (ruling 5)', () => {
  it('opens the pen palette as one row above the bar, outside the toolbar', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection({ bounds: LOW_BOX }) }));
    const recolor = barButton(t('selection.recolor'));
    expect(recolor.getAttribute('aria-expanded')).toBe('false');
    const row = openPalette();
    expect(toolbar().contains(row)).toBe(false);
    expect(within(toolbar()).queryByRole('button', { name: t('color.cobalt') })).toBeNull();
    expect(recolor.getAttribute('aria-expanded')).toBe('true');
    expect(recolor.getAttribute('aria-controls')).toBe(row.id);
    const names = swatchNames(row);
    expect(names).toHaveLength(PEN_PALETTE.length);
    expect(names).toContain(t('color.cobalt'));
    expect(names).not.toContain(t('color.mint'));
    // One row directly above the bar (the bar sits above the box), 8 pt clear of it.
    expect(parseFloat(row.style.top) + PALETTE_H).toBe(barRect().y - SATELLITE_GAP);
  });

  it('opens the row below the bar when the bar sits under the box', () => {
    registerActions();
    const box = { x: 100, y: 60, w: 200, h: 100 };
    renderBar(createFakeEngine({ selection: inkSelection({ bounds: box }) }));
    const row = openPalette();
    const bar = barRect();
    expect(bar.y).toBeGreaterThan(box.y + box.h);
    expect(parseFloat(row.style.top)).toBe(bar.y + bar.h + SATELLITE_GAP);
  });

  it('recolours with the picked swatch once and keeps the row open with the swatch pressed', () => {
    const kit = registerActions();
    const fake = createFakeEngine({ selection: inkSelection() });
    renderBar(fake);
    const row = openPalette();
    fireEvent.click(within(row).getByRole('button', { name: t('color.cobalt') }));
    expect(kit.run('selection.recolor').mock.calls).toEqual([[TOOLBAR, { color: COBALT.light }]]);
    // The engine recolours; the snapshot reports the stored colour (ruling 3).
    act(() => {
      fake.set('selection', inkSelection({ inkColor: COBALT.light }));
    });
    const again = palette();
    expect(
      within(again)
        .getByRole('button', { name: t('color.cobalt') })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    // A second press on Recolor closes the row.
    fireEvent.click(barButton(t('selection.recolor')));
    expect(queryPalette()).toBeNull();
  });

  it('shows the highlighter palette for a highlighter-only selection', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection(HIGHLIGHTER_ONLY) }));
    const row = openPalette();
    const names = swatchNames(row);
    expect(names).toHaveLength(HIGHLIGHTER_PALETTE.length);
    expect(names).toContain(t('color.mint'));
    expect(names).not.toContain(t('color.cobalt'));
    fireEvent.click(within(row).getByRole('button', { name: t('color.mint') }));
    expect(kit.run('selection.recolor').mock.calls).toEqual([[TOOLBAR, { color: MINT.light }]]);
  });

  it('closes the row on a press outside it, not on a press inside it', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const row = openPalette();
    fireEvent.pointerDown(within(row).getByRole('button', { name: t('color.cobalt') }));
    expect(queryPalette()).not.toBeNull();
    fireEvent.pointerDown(document.body);
    expect(queryPalette()).toBeNull();
    expect(barButton(t('selection.recolor')).getAttribute('aria-expanded')).toBe('false');
  });

  it('steps the stroke width by index over the pen quick widths in the row, one reweight per step', () => {
    const kit = registerActions();
    const fake = createFakeEngine({ selection: inkSelection({ penWidth: 2.4 }) });
    renderBar(fake);
    const row = openPalette();
    const width = within(row).getByRole('group', { name: t('toolOptions.width') });
    expect(within(width).getByText(t('selection.widthValue', { value: 2 }))).toBeTruthy();
    fireEvent.click(stepButton(width, 'up'));
    expect(kit.run('selection.reweight').mock.calls).toEqual([[TOOLBAR, { index: 2 }]]);
    // The engine reweights; the snapshot reports the new width and the row stays open.
    act(() => {
      fake.set('selection', inkSelection({ penWidth: 4 }));
    });
    const after = within(palette()).getByRole('group', { name: t('toolOptions.width') });
    expect(within(after).getByText(t('selection.widthValue', { value: 4 }))).toBeTruthy();
    expect(stepButton(after, 'up').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(stepButton(after, 'up'));
    expect(kit.run('selection.reweight')).toHaveBeenCalledTimes(1);
    fireEvent.click(stepButton(after, 'down'));
    expect(kit.run('selection.reweight').mock.calls[1]).toEqual([TOOLBAR, { index: 1 }]);
  });

  it('shows the quick width nearest the first pen stroke, a tie going to the thinner width', () => {
    registerActions();
    const fake = createFakeEngine({ selection: inkSelection({ penWidth: 3 }) });
    renderBar(fake);
    openPalette();
    expect(
      within(stepper(t('toolOptions.width'))).getByText(t('selection.widthValue', { value: 2 })),
    ).toBeTruthy();
    act(() => {
      fake.set('selection', inkSelection({ penWidth: 0.6 }));
    });
    expect(
      within(stepper(t('toolOptions.width'))).getByText(t('selection.widthValue', { value: 1 })),
    ).toBeTruthy();
  });

  it.each([
    ['a highlighter-only selection', inkSelection(HIGHLIGHTER_ONLY)],
    ['an image selection', imageSelection()],
  ])('hides the width Stepper for %s and keeps Size in More', (_name, selection) => {
    registerActions();
    renderBar(createFakeEngine({ selection }));
    if (selection.hasInk) {
      openPalette();
      expect(screen.queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
      fireEvent.click(barButton(t('selection.recolor')));
    }
    openMore();
    expect(screen.queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
    expect(stepper(t('selection.size'))).toBeTruthy();
  });

  it('hides the width Stepper when selection.reweight is not registered', () => {
    registerActions(BAR_ACTION_IDS.filter((id) => id !== 'selection.reweight'));
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const row = openPalette();
    expect(swatchNames(row)).toHaveLength(PEN_PALETTE.length);
    expect(screen.queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
  });
});

describe('SelectionActionBar placement and fade (ruling 7)', () => {
  it('sits above the box with its bottom at the rotate pill top − 14 pt, clear of every handle zone', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection({ bounds: LOW_BOX }) }));
    const bar = barRect();
    expect(bar.y + bar.h).toBe(barBottomAbove(LOW_BOX));
    for (const zone of handleZones(LOW_BOX)) expect(overlaps(bar, zone)).toBe(false);
  });

  it('flips under the box near the top, its top edge outside the bottom handle zones', () => {
    registerActions();
    const box = { x: 100, y: 60, w: 200, h: 100 };
    renderBar(createFakeEngine({ selection: inkSelection({ bounds: box }) }));
    const bar = barRect();
    expect(bar.y).toBe(box.y + box.h + HANDLE_ZONE_PT / 2);
    for (const zone of handleZones(box)) expect(overlaps(bar, zone)).toBe(false);
  });

  it('sits 14 pt from the box in read-only, where no handle is drawn, and above the pill again on edit', () => {
    registerActions();
    const fake = createFakeEngine({ selection: inkSelection({ bounds: LOW_BOX }) });
    renderBar(fake);
    const bottom = (): number => barRect().y + barRect().h;
    expect(bottom()).toBe(barBottomAbove(LOW_BOX));
    // The status topic alone moves it: no changed() call (ruling 8).
    act(() => {
      fake.set('status', READ_ONLY_STATUS);
    });
    expect(bottom()).toBe(LOW_BOX.y - GAP);
    act(() => {
      fake.set('status', EDITABLE_STATUS);
    });
    expect(bottom()).toBe(barBottomAbove(LOW_BOX));
  });

  it('never covers a handle zone, wherever the box is', () => {
    registerActions();
    const fake = createFakeEngine({ selection: inkSelection() });
    renderBar(fake);
    const boxes: Rect[] = [
      BOX,
      { x: 100, y: 60, w: 200, h: 100 },
      { x: 960, y: 400, w: 200, h: 60 },
      { x: 24, y: 300, w: 30, h: 20 },
      { x: 400, y: 186, w: 120, h: 80 },
      { x: 200, y: 100, w: 500, h: 640 },
      { x: 60, y: 30, w: 1060, h: 760 },
      { x: 500, y: 700, w: 160, h: 60 },
    ];
    for (const box of boxes) {
      act(() => {
        fake.set('selection', inkSelection({ bounds: box }));
      });
      const bar = barRect();
      expect(bar.x).toBeGreaterThanOrEqual(EDGE);
      expect(bar.x + bar.w).toBeLessThanOrEqual(VIEWPORT.w - EDGE);
      expect(bar.y).toBeGreaterThanOrEqual(SAFE_TOP);
      for (const zone of handleZones(box)) {
        expect(overlaps(bar, zone), `box ${JSON.stringify(box)}`).toBe(false);
      }
    }
  });

  it.each(['lasso', 'transform', 'shape'] as const)(
    'fades out during a %s drag, closes its popups, and comes back at idle',
    (phase) => {
      registerActions();
      const fake = createFakeEngine({ selection: inkSelection() });
      renderBar(fake);
      openMore();
      act(() => {
        fake.set('selection', inkSelection({ phase }));
      });
      expect(toolbar().className).toMatch(/faded/);
      expect(screen.queryByRole('menu', { name: t('selection.more') })).toBeNull();
      act(() => {
        fake.set('selection', inkSelection({ phase: 'idle' }));
      });
      expect(toolbar().className).not.toMatch(/faded/);
    },
  );

  it('follows the camera and the window size', () => {
    registerActions();
    const fake = createFakeEngine({
      selection: inkSelection({ bounds: { x: 760, y: 300, w: 200, h: 100 } }),
    });
    renderBar(fake);
    const before = barRect();
    act(() => {
      fake.scroll(0, 40);
    });
    expect(barRect().y).toBe(before.y + 40);
    act(() => {
      setViewport(820, 1180);
      window.dispatchEvent(new Event('resize'));
    });
    expect(barRect().x + BAR_W).toBeLessThanOrEqual(820 - EDGE);
  });
});

describe('SelectionActionBar enabled state and read-only (ruling 8)', () => {
  it('re-reads enabled on every changed(): disabled controls stay visible and inert', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const controls: [string, string][] = [
      ['edit.cut', t('selection.cut')],
      ['edit.copy', t('selection.copy')],
      ['edit.duplicate', t('selection.duplicate')],
      ['selection.convertToText', t('selection.convertToText')],
    ];
    for (const [id, name] of controls) {
      kit.setEnabled(id, false);
      expect(barButton(name).getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(barButton(name));
      expect(kit.run(id)).not.toHaveBeenCalled();
      kit.setEnabled(id, true);
      expect(barButton(name).getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(barButton(name));
      expect(kit.run(id).mock.calls).toEqual([[TOOLBAR, undefined]]);
    }
  });

  it('keeps a disabled Recolor closed', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    kit.setEnabled('selection.recolor', false);
    const recolor = barButton(t('selection.recolor'));
    expect(recolor.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(recolor);
    expect(queryPalette()).toBeNull();
    expect(recolor.getAttribute('aria-expanded')).toBe('false');
  });

  it('follows the status topic into read-only with no changed() call: every writing control is inert', () => {
    const kit = registerActions();
    const fake = createFakeEngine({ selection: inkSelection() });
    renderBar(fake);
    kit.setWritable(false);
    act(() => {
      fake.set('status', READ_ONLY_STATUS);
    });
    expect(barRect().y + BAR_H).toBe(BOX.y - GAP);
    for (const name of [
      t('selection.cut'),
      t('selection.copy'),
      t('selection.duplicate'),
      t('selection.recolor'),
      t('selection.convertToText'),
    ]) {
      expect(barButton(name).getAttribute('aria-disabled'), name).toBe('true');
    }
    openMore();
    for (const name of [
      t('selection.shareImage'),
      t('selection.moveToPage'),
      t('selection.moveHere'),
      t('selection.rotateLeft'),
      t('selection.rotateRight'),
      t('selection.delete'),
    ]) {
      expect(menuitem(name), name).toHaveProperty('disabled', true);
    }
    for (const b of within(stepper(t('selection.size'))).getAllByRole('button')) {
      expect(b.getAttribute('aria-disabled')).toBe('true');
    }
    // The stroke width Stepper is in the recolour row, which a read-only Recolor never opens (B3s-fix2 ruling 1).
    expect(screen.queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
  });

  it('disables Move in the page picker when selection.moveToPage turns off', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    openMore();
    fireEvent.click(menuitem(t('selection.moveToPage')));
    kit.setEnabled('selection.moveToPage', false);
    const dialog = screen.getByRole('dialog', { name: t('selection.moveToPageTitle') });
    const move = within(dialog).getByRole('button', { name: t('selection.moveToPageConfirm') });
    expect(move.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(move);
    expect(kit.run('selection.moveToPage')).not.toHaveBeenCalled();
  });
});

describe('SelectionActionBar More menu (rulings 13, 14 and 17)', () => {
  it('scales by SIZE_STEP_PCT steps relative to the size when More opened', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    openMore();
    const size = stepper(t('selection.size'));
    expect(within(size).getByText(t('selection.sizeValue', { value: 100 }))).toBeTruthy();
    fireEvent.click(stepButton(size, 'up'));
    fireEvent.click(stepButton(size, 'up'));
    expect(kit.run('selection.scale').mock.calls).toEqual([
      [MENU, { percent: near(110) }],
      [MENU, { percent: near((120 / 110) * 100) }],
    ]);
    expect(within(size).getByText(t('selection.sizeValue', { value: 120 }))).toBeTruthy();
  });

  it('puts the Size Stepper in the menu’s control group, which Q2b names Size (Q2 review A7, after ruling 17)', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const menu = openMore();
    // Q2b: the control group takes the Stepper's name instead of repeating the "Additional options" region's name.
    expect(screen.queryByRole('group', { name: t('a11y.menuControls') })).toBeNull();
    const [controls, size, ...extra] = screen.getAllByRole('group', { name: t('selection.size') });
    if (controls === undefined || size === undefined)
      throw new Error('expected the Size control group');
    expect(extra).toHaveLength(0);
    expect(menu.contains(controls)).toBe(false);
    expect(controls.contains(size)).toBe(true);
    expect(size).toBe(stepper(t('selection.size')));
    // B3s-fix2 ruling 1: the stroke width moved to the recolour row.
    expect(within(controls).queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
  });

  it('lists the rows in design order, the image rows titled by their owners', () => {
    const kit = registerActions(BAR_ACTION_IDS, {
      'image.bringForward': 'Forward one layer',
      'image.sendBackward': 'Back one layer',
    });
    renderBar(createFakeEngine({ selection: imageSelection() }));
    openMore();
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual([
      t('selection.shareImage'),
      t('selection.moveToPage'),
      t('selection.moveHere'),
      t('selection.rotateLeft'),
      t('selection.rotateRight'),
      t('selection.crop'),
      'Forward one layer',
      'Back one layer',
      t('selection.delete'),
    ]);
    fireEvent.click(menuitem(t('selection.rotateLeft')));
    expect(kit.run('selection.rotate90').mock.calls).toEqual([[MENU, { dir: 'left' }]]);
  });

  it('leaves out the image rows for ink and when their actions are not registered', () => {
    registerActions(BAR_ACTION_IDS.filter((id) => id !== 'image.bringForward'));
    const fake = createFakeEngine({ selection: inkSelection() });
    renderBar(fake);
    openMore();
    const ink = screen.getAllByRole('menuitem').map((b) => b.textContent);
    expect(ink).not.toContain(t('selection.crop'));
    expect(ink).not.toContain('image.sendBackward');
    act(() => {
      fake.set('selection', imageSelection());
    });
    openMore();
    const image = screen.getAllByRole('menuitem').map((b) => b.textContent);
    expect(image).toContain('image.sendBackward');
    expect(image).not.toContain('image.bringForward');
  });

  it('opens toward the side away from the writing hand', () => {
    registerActions();
    const right = renderBar(createFakeEngine({ selection: inkSelection() }), { hand: 'right' });
    openMore();
    const barRight = barRect().x + BAR_W;
    expect(parseFloat(moreAnchor().style.left) + MENU_W).toBe(barRight);
    right.unmount();
    renderBar(createFakeEngine({ selection: inkSelection() }), { hand: 'left' });
    openMore();
    expect(parseFloat(moreAnchor().style.left) + MENU_W).toBeGreaterThan(barRect().x + BAR_W);
  });

  it('never covers the bar or the box: with room on neither side it stays away from the box, capped, while that shows half of it', () => {
    registerActions();
    // A 600 pt window with the box 380 pt down: the bar sits above the box, 193 pt under the top chrome and 283 pt
    // above the bottom edge.
    const short = 600;
    const boxY = 380;
    setViewport(VIEWPORT.w, short);
    renderBar(createFakeEngine({ selection: inkSelection({ bounds: { ...BOX, y: boxY } }) }));
    openMore();
    const bar = barRect();
    expect(bar.y + bar.h).toBeLessThanOrEqual(boxY);
    const roomAbove = bar.y - SATELLITE_GAP - SAFE_TOP;
    const roomBelow = short - SIZE_PX.bottomSafeMin - (bar.y + bar.h + SATELLITE_GAP);
    expect(Math.max(roomAbove, roomBelow)).toBeLessThan(MENU_H);
    expect(roomBelow).toBeGreaterThan(roomAbove);
    expect(roomAbove).toBeGreaterThanOrEqual(MENU_H / 2);
    expect(parseFloat(moreAnchor().style.top)).toBe(SAFE_TOP);
    expect(parseFloat(moreAnchor().style.maxHeight)).toBe(roomAbove);
  });

  it('never covers the bar: with too little room away from the box it opens on the roomier side, capped to it', () => {
    registerActions();
    const short = 420; // a short window: the bar sits 85 pt down, so there is room for neither side's menu
    setViewport(VIEWPORT.w, short);
    renderBar(createFakeEngine({ selection: inkSelection() }));
    openMore();
    const menuBox = moreAnchor();
    const bar = barRect();
    const roomAbove = bar.y - SATELLITE_GAP - SAFE_TOP;
    const roomBelow = short - SIZE_PX.bottomSafeMin - (bar.y + bar.h + SATELLITE_GAP);
    expect(Math.max(roomAbove, roomBelow)).toBeLessThan(MENU_H);
    expect(roomAbove).toBeLessThan(MENU_H / 2);
    expect(roomBelow).toBeGreaterThan(roomAbove);
    expect(parseFloat(menuBox.style.top)).toBe(bar.y + bar.h + SATELLITE_GAP);
    expect(parseFloat(menuBox.style.maxHeight)).toBe(roomBelow);
  });

  it('moves the selection to the picked page, counted from the page topic', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    openMore();
    fireEvent.click(menuitem(t('selection.moveToPage')));
    expect(screen.queryByRole('menu', { name: t('selection.more') })).toBeNull();
    const dialog = screen.getByRole('dialog', { name: t('selection.moveToPageTitle') });
    const pages = within(dialog).getByRole('group', { name: t('selection.page') });
    expect(
      within(pages).getByText(t('editor.pageIndicator', { current: 2, total: 3 })),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: t('selection.moveToPageConfirm') }));
    expect(kit.run('selection.moveToPage').mock.calls).toEqual([[MENU, { pageId: 'p2' }]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('caps the page Stepper at the page total and disables Move on the selection’s own page', () => {
    const kit = registerActions();
    renderBar(
      createFakeEngine({
        selection: inkSelection(),
        page: { index: 0, total: 2, pageId: 'p1' },
      }),
    );
    openMore();
    fireEvent.click(menuitem(t('selection.moveToPage')));
    const dialog = screen.getByRole('dialog', { name: t('selection.moveToPageTitle') });
    const pages = within(dialog).getByRole('group', { name: t('selection.page') });
    expect(
      within(pages).getByText(t('editor.pageIndicator', { current: 2, total: 2 })),
    ).toBeTruthy();
    expect(stepButton(pages, 'up').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(stepButton(pages, 'down'));
    const move = within(dialog).getByRole('button', { name: t('selection.moveToPageConfirm') });
    expect(move.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(move);
    expect(kit.run('selection.moveToPage')).not.toHaveBeenCalled();
  });
});

describe('SelectionActionBar keyboard (D2.1)', () => {
  it('roves with the arrow keys, Home and End, keeping one tab stop', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const buttons = within(toolbar()).getAllByRole('button');
    const first = must(buttons[0]);
    const last = must(buttons[buttons.length - 1]);
    act(() => {
      first.focus();
    });
    fireEvent.keyDown(focused(), { key: 'ArrowRight' });
    expect(focused()).toBe(buttons[1]);
    fireEvent.keyDown(focused(), { key: 'End' });
    expect(focused()).toBe(last);
    fireEvent.keyDown(focused(), { key: 'ArrowRight' });
    expect(focused()).toBe(first);
    fireEvent.keyDown(focused(), { key: 'ArrowLeft' });
    expect(focused()).toBe(last);
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([last]);
    fireEvent.keyDown(focused(), { key: 'Home' });
    expect(focused()).toBe(first);
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([first]);
  });

  it('clears the selection on Escape', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const cut = barButton(t('selection.cut'));
    act(() => {
      cut.focus();
    });
    fireEvent.keyDown(cut, { key: 'Escape' });
    expect(kit.run('selection.clear').mock.calls).toEqual([[KEYBOARD, undefined]]);
  });

  it('closes the recolour row on Escape and returns focus to Recolor without clearing', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const row = openPalette();
    expect(row.contains(focused())).toBe(true);
    fireEvent.keyDown(focused(), { key: 'Escape' });
    expect(queryPalette()).toBeNull();
    expect(focused()).toBe(barButton(t('selection.recolor')));
    expect(kit.run('selection.clear')).not.toHaveBeenCalled();
  });

  it('shows the Move here prompt with Cancel, and Escape cancels', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection({ phase: 'moveHere' }) }));
    expect(within(toolbar()).getByText(t('selection.moveHerePrompt'))).toBeTruthy();
    expect(toolbar().className).not.toMatch(/faded/);
    const cancel = barButton(t('common.cancel'));
    fireEvent.click(cancel);
    expect(kit.run('selection.cancel').mock.calls).toEqual([[TOOLBAR, undefined]]);
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(kit.run('selection.cancel').mock.calls[1]).toEqual([KEYBOARD, undefined]);
    expect(kit.run('selection.clear')).not.toHaveBeenCalled();
  });
});

describe('SelectionActionBar recolour row with the stroke width (B3s-fix2 rulings 1 to 4)', () => {
  it('holds the swatches, a divider and the Stroke width Stepper in that order, while More keeps Size and Rotate', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection({ penWidth: 2 }) }));
    const row = openPalette();
    expect(row.children).toHaveLength(3);
    const [scroller, divider, width] = Array.from(row.children);
    expect(must(scroller).querySelectorAll('[aria-pressed]')).toHaveLength(PEN_PALETTE.length);
    expect(must(divider).getAttribute('aria-hidden')).toBe('true');
    expect(width).toBe(within(row).getByRole('group', { name: t('toolOptions.width') }));
    fireEvent.click(barButton(t('selection.recolor')));
    openMore();
    expect(screen.queryByRole('group', { name: t('toolOptions.width') })).toBeNull();
    expect(stepper(t('selection.size'))).toBeTruthy();
    expect(menuitem(t('selection.rotateLeft'))).toBeTruthy();
    expect(menuitem(t('selection.rotateRight'))).toBeTruthy();
  });

  it('makes the swatches one tab stop with roving focus, then the Stepper, with one pressed swatch', () => {
    registerActions();
    renderBar(
      createFakeEngine({ selection: inkSelection({ inkColor: COBALT.light.toLowerCase() }) }),
    );
    const row = openPalette();
    const list = swatches(row);
    const cobalt = within(row).getByRole('button', { name: t('color.cobalt') });
    // One aria-pressed model: every swatch is a toggle, and only the selection's ink is pressed; it takes focus.
    expect(list.filter((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([cobalt]);
    expect(list.filter((b) => b.getAttribute('aria-pressed') === 'false')).toHaveLength(
      list.length - 1,
    );
    expect(focused()).toBe(cobalt);
    const width = within(row).getByRole('group', { name: t('toolOptions.width') });
    const down = stepButton(width, 'down');
    const up = stepButton(width, 'up');
    const tabStops = (): HTMLElement[] =>
      Array.from(row.querySelectorAll<HTMLElement>('button')).filter((b) => b.tabIndex >= 0);
    expect(tabStops()).toEqual([cobalt, down, up]);
    const at = list.indexOf(cobalt);
    fireEvent.keyDown(cobalt, { key: 'ArrowRight' });
    expect(focused()).toBe(list[at + 1]);
    fireEvent.keyDown(focused(), { key: 'ArrowLeft' });
    expect(focused()).toBe(cobalt);
    const last = must(list[list.length - 1]);
    fireEvent.keyDown(focused(), { key: 'End' });
    expect(focused()).toBe(last);
    expect(tabStops()).toEqual([last, down, up]);
    const first = must(list[0]);
    fireEvent.keyDown(focused(), { key: 'Home' });
    expect(focused()).toBe(first);
    expect(tabStops()).toEqual([first, down, up]);
    // The arrows do not rove out of the Stepper.
    act(() => {
      down.focus();
    });
    fireEvent.keyDown(down, { key: 'ArrowLeft' });
    expect(focused()).toBe(down);
    fireEvent.keyDown(down, { key: 'ArrowRight' });
    expect(focused()).toBe(down);
  });

  it('shows the selection ink on the dot: the ring when mixed, the token for a palette ink, the stored colour otherwise', () => {
    registerActions();
    const fake = createFakeEngine({ selection: inkSelection({ inkColor: null }) });
    renderBar(fake);
    const dot = (): HTMLElement =>
      must(
        barButton(t('selection.recolor')).querySelector<HTMLElement>('[aria-hidden="true"]') ??
          undefined,
      );
    const pressed = (): HTMLElement[] =>
      swatches(palette()).filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(dot().className).toMatch(/swatchRing/);
    expect(dot().style.backgroundColor).toBe('');
    openPalette();
    expect(pressed()).toEqual([]);
    act(() => {
      fake.set('selection', inkSelection({ inkColor: COBALT.light }));
    });
    expect(dot().className).not.toMatch(/swatchRing/);
    expect(dot().style.backgroundColor).toBe('var(--ink-cobalt)');
    expect(pressed().map((b) => b.getAttribute('aria-label'))).toEqual([t('color.cobalt')]);
    act(() => {
      fake.set('selection', inkSelection({ inkColor: '#123456' }));
    });
    expect(dot().className).not.toMatch(/swatchRing/);
    expect(dot().style.backgroundColor).toMatch(/^(#123456|rgb\(18, 52, 86\))$/);
    expect(pressed()).toEqual([]);
  });

  it('keeps the bar still while the row opens and closes, above or below the box', () => {
    registerActions();
    const fake = createFakeEngine({ selection: inkSelection({ bounds: LOW_BOX }) });
    renderBar(fake);
    for (const bounds of [LOW_BOX, BOX, { x: 100, y: 60, w: 200, h: 100 }]) {
      act(() => {
        fake.set('selection', inkSelection({ bounds }));
      });
      const before = barRect();
      openPalette();
      expect(barRect(), JSON.stringify(bounds)).toEqual(before);
      fireEvent.click(barButton(t('selection.recolor')));
      expect(queryPalette()).toBeNull();
      expect(barRect(), JSON.stringify(bounds)).toEqual(before);
    }
  });

  it.each([
    ['375 pt (compact)', 375, 820, 'compact', SAFE_TOP_COMPACT],
    ['820 × 1180', 820, 1180, 'regular', SAFE_TOP],
    ['1180 × 820', 1180, 820, 'regular', SAFE_TOP],
  ] as const)(
    'keeps the open row inside the safe area at %s, clear of the bar, the box and its handles',
    (_name, w, h, widthClass, top) => {
      registerActions();
      setViewport(w, h);
      const boxes: Rect[] = [
        { x: 40, y: 420, w: 200, h: 100 },
        { x: 40, y: 150, w: 200, h: 100 },
        { x: 30, y: 190, w: 240, h: 60 },
        { x: w - 260, y: 600, w: 220, h: 120 },
      ];
      const fake = createFakeEngine({ selection: inkSelection({ bounds: must(boxes[0]) }) });
      renderBar(fake, { widthClass });
      openPalette();
      for (const bounds of boxes) {
        act(() => {
          fake.set('selection', inkSelection({ bounds }));
        });
        const label = JSON.stringify(bounds);
        const row = rowRect(palette());
        const bar = barRect();
        expect(row.x, label).toBeGreaterThanOrEqual(EDGE);
        expect(row.x + row.w, label).toBeLessThanOrEqual(w - EDGE);
        expect(row.y, label).toBeGreaterThanOrEqual(top);
        expect(row.y + row.h, label).toBeLessThanOrEqual(h - SIZE_PX.bottomSafeMin);
        expect(bar.y, label).toBeGreaterThanOrEqual(top);
        expect(overlaps(row, bar), label).toBe(false);
        expect(overlaps(row, bounds), label).toBe(false);
        for (const zone of handleZones(bounds)) expect(overlaps(row, zone), label).toBe(false);
        expect(swatchNames(palette())).toHaveLength(PEN_PALETTE.length);
        expect(within(palette()).getByRole('group', { name: t('toolOptions.width') })).toBeTruthy();
      }
    },
  );

  it('leaves a pre-prevented Escape alone: the row stays open and the selection stays (ruling 4)', () => {
    const kit = registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    const prevent = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', prevent, true);
    try {
      openPalette();
      fireEvent.keyDown(focused(), { key: 'Escape' });
      expect(queryPalette()).not.toBeNull();
      expect(kit.run('selection.clear')).not.toHaveBeenCalled();
      fireEvent.click(barButton(t('selection.recolor')));
      expect(queryPalette()).toBeNull();
      const cut = barButton(t('selection.cut'));
      act(() => {
        cut.focus();
      });
      fireEvent.keyDown(cut, { key: 'Escape' });
      expect(kit.run('selection.clear')).not.toHaveBeenCalled();
      expect(toolbar()).toBeTruthy();
    } finally {
      window.removeEventListener('keydown', prevent, true);
    }
    // Without the earlier handler, the same Escape clears.
    fireEvent.keyDown(barButton(t('selection.cut')), { key: 'Escape' });
    expect(kit.run('selection.clear').mock.calls).toEqual([[KEYBOARD, undefined]]);
  });
});

describe('SelectionActionBar on a narrow window, and the More menu room (C6b T14o and T14p)', () => {
  // B3e's Save as Element joins the bar for ink: seven controls before More, as the editor registers them.
  const WITH_SAVE: readonly string[] = [...BAR_ACTION_IDS, 'selection.saveAsElement'];
  // Split View at 320 pt, the compact width class.
  const SLIM = { w: 320, h: 800 } as const;

  function barNames(): (string | null)[] {
    return within(toolbar())
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
  }

  function rowNames(): (string | null)[] {
    return screen.getAllByRole('menuitem').map((b) => b.textContent);
  }

  /** The More menu's scroll container: the ContextMenu root inside the positioned anchor. */
  function moreScroller(): HTMLElement {
    const el = moreAnchor().firstElementChild;
    if (!(el instanceof HTMLElement)) throw new Error('no More scroller');
    return el;
  }

  /** Stubs the bar's computed border: Increase Contrast draws it 2 pt wide. */
  function contrastBorder(width: string): void {
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo);
      if (!(el instanceof HTMLElement) || el.getAttribute('role') !== 'toolbar') return style;
      return new Proxy(style, {
        get: (target, prop) => {
          if (prop === 'borderInlineStartWidth') return width;
          const value: unknown = Reflect.get(target, prop, target);
          return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
        },
      });
    });
  }

  it('at 320 pt moves Save as Element to the top of More with its label, icon and action, Duplicate staying', () => {
    const kit = registerActions(WITH_SAVE);
    setViewport(SLIM.w, SLIM.h);
    renderBar(createFakeEngine({ selection: inkSelection() }), { widthClass: 'compact' });
    expect(barNames()).toEqual([
      t('selection.cut'),
      t('selection.copy'),
      t('selection.duplicate'),
      t('selection.recolor'),
      t('selection.convertToText'),
      t('selection.more'),
    ]);
    openMore();
    expect(rowNames()).toEqual([
      t('selection.addToElements'),
      t('selection.shareImage'),
      t('selection.moveToPage'),
      t('selection.moveHere'),
      t('selection.rotateLeft'),
      t('selection.rotateRight'),
      t('selection.delete'),
    ]);
    // Its own group, ahead of the first divider.
    const save = menuitem(t('selection.addToElements'));
    const firstDivider = screen.getAllByRole('separator')[0];
    expect(
      firstDivider !== undefined &&
        Boolean(save.compareDocumentPosition(firstDivider) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    fireEvent.click(save);
    expect(kit.run('selection.saveAsElement').mock.calls).toEqual([[MENU, undefined]]);
  });

  it('lists the moved controls with the bar’s own labels and icons, Save as Element first', () => {
    registerActions(WITH_SAVE);
    const noop = (): void => undefined;
    const groups = moreMenuGroups(services.actions, inkSelection(), noop, [
      'edit.duplicate',
      'saveElement',
    ]);
    expect(groups[0]?.id).toBe('overflow');
    expect(groups[0]?.items.map((i) => [i.label, i.icon])).toEqual([
      [t('selection.addToElements'), 'sticker'],
      [t('selection.duplicate'), 'layers'],
    ]);
    expect(moreMenuGroups(services.actions, inkSelection(), noop).map((g) => g.id)).not.toContain(
      'overflow',
    );
  });

  it('at 320 pt roves over the controls that stay, keeping one tab stop', () => {
    registerActions(WITH_SAVE);
    setViewport(SLIM.w, SLIM.h);
    renderBar(createFakeEngine({ selection: inkSelection() }), { widthClass: 'compact' });
    const buttons = within(toolbar()).getAllByRole('button');
    expect(buttons.map((b) => b.dataset.roving)).toEqual([
      'edit.cut',
      'edit.copy',
      'edit.duplicate',
      'recolor',
      'convert',
      'more',
    ]);
    act(() => {
      must(buttons[0]).focus();
    });
    fireEvent.keyDown(focused(), { key: 'End' });
    expect(focused()).toBe(barButton(t('selection.more')));
    fireEvent.keyDown(focused(), { key: 'ArrowLeft' });
    expect(focused()).toBe(barButton(t('selection.convertToText')));
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([
      barButton(t('selection.convertToText')),
    ]);
  });

  it('at 320 pt with Increase Contrast moves Duplicate too, after Save as Element', () => {
    const kit = registerActions(WITH_SAVE);
    contrastBorder('2px');
    setViewport(SLIM.w, SLIM.h);
    renderBar(createFakeEngine({ selection: inkSelection() }), { widthClass: 'compact' });
    expect(barNames()).toEqual([
      t('selection.cut'),
      t('selection.copy'),
      t('selection.recolor'),
      t('selection.convertToText'),
      t('selection.more'),
    ]);
    openMore();
    expect(rowNames().slice(0, 3)).toEqual([
      t('selection.addToElements'),
      t('selection.duplicate'),
      t('selection.shareImage'),
    ]);
    fireEvent.click(menuitem(t('selection.duplicate')));
    expect(kit.run('edit.duplicate').mock.calls).toEqual([[MENU, undefined]]);
  });

  it('keeps every control on the bar at 507 and 1180 pt, and brings them back when the window widens', () => {
    registerActions(WITH_SAVE);
    const full = [
      t('selection.cut'),
      t('selection.copy'),
      t('selection.duplicate'),
      t('selection.recolor'),
      t('selection.convertToText'),
      t('selection.addToElements'),
      t('selection.more'),
    ];
    for (const [w, widthClass] of [
      [507, 'medium'],
      [1180, 'regular'],
    ] as const) {
      setViewport(w, SLIM.h);
      const view = renderBar(createFakeEngine({ selection: inkSelection() }), { widthClass });
      expect(barNames(), String(w)).toEqual(full);
      openMore();
      expect(rowNames()[0], String(w)).toBe(t('selection.shareImage'));
      expect(rowNames(), String(w)).not.toContain(t('selection.addToElements'));
      view.unmount();
    }
    setViewport(SLIM.w, SLIM.h);
    renderBar(createFakeEngine({ selection: inkSelection() }), { widthClass: 'compact' });
    expect(barNames()).not.toContain(t('selection.addToElements'));
    setViewport(400, SLIM.h);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(barNames()).toEqual(full);
  });

  it('gives More its own class, which lifts the menus’ shared height cap, and leaves Move here alone', () => {
    registerActions(WITH_SAVE);
    const fake = createFakeEngine({ selection: inkSelection() });
    renderBar(fake);
    openMore();
    expect(moreScroller().className).toContain(styles.moreMenu);
    act(() => {
      fake.set('selection', inkSelection({ phase: 'moveHere' }));
    });
    expect(barNames()).toEqual([t('common.cancel')]);
  });

  it('marks the menu edges that hide rows (data-fade) as it scrolls, and only those', () => {
    registerActions();
    renderBar(createFakeEngine({ selection: inkSelection() }));
    openMore();
    const scroller = moreScroller();
    // jsdom lays nothing out: no scrolling, no fade.
    expect(scroller.dataset.fade).toBe('');
    const scrollTo = (top: number, clientHeight = 400, scrollHeight = 550): void => {
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: clientHeight });
      Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: scrollHeight });
      Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: top });
      fireEvent.scroll(scroller);
    };
    scrollTo(0);
    expect(scroller.dataset.fade).toBe('bottom');
    scrollTo(60);
    expect(scroller.dataset.fade).toBe('both');
    scrollTo(150);
    expect(scroller.dataset.fade).toBe('top');
    // Room for every row: nothing fades.
    scrollTo(0, 550, 550);
    expect(scroller.dataset.fade).toBe('');
  });

  it('scrolls the row focused by the arrow keys, Home and End into view, clear of the fades', () => {
    registerActions();
    const calls: { readonly el: Element; readonly arg: unknown }[] = [];
    const origDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: function (this: Element, arg?: unknown): void {
        calls.push({ el: this, arg });
      },
    });
    try {
      renderBar(createFakeEngine({ selection: inkSelection() }));
      const menu = openMore();
      const items = within(menu).getAllByRole('menuitem');
      const first = must(items[0]);
      const last = must(items[items.length - 1]);
      act(() => {
        first.focus();
      });
      fireEvent.keyDown(focused(), { key: 'End' });
      expect(focused()).toBe(last);
      expect(calls.at(-1)).toEqual({ el: last, arg: { block: 'nearest', inline: 'nearest' } });
      fireEvent.keyDown(focused(), { key: 'ArrowDown' });
      expect(focused()).toBe(first);
      expect(calls.at(-1)).toEqual({ el: first, arg: { block: 'nearest', inline: 'nearest' } });
      fireEvent.keyDown(focused(), { key: 'ArrowDown' });
      expect(calls.at(-1)?.el).toBe(items[1]);
      // Every row is reached.
      const reached = new Set<Element>();
      for (const _row of items) {
        fireEvent.keyDown(focused(), { key: 'ArrowDown' });
        reached.add(focused());
      }
      expect(reached.size).toBe(items.length);
    } finally {
      if (origDesc !== undefined) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', origDesc);
      } else {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      }
    }
  });
});
