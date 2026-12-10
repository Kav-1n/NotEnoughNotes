/**
 * C3 item 9: the More menu's Arrowheads row and the `c3.arrows` toggles, on fake registries. The selection ops behind
 * the toggles run for real in src/engine/selection/arrows.test.ts, and the whole menu in e2e/c3-arrows.spec.ts. The
 * first describe runs before the lazy arrow kit loads (ruling 3); the others load it first.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, ActionContext, ActionRegistry } from '@/engine/actions/types';
import type { EngineExtensionContext } from '@/engine/types';
import { SHAPE_KIND, arrowKit, loadArrowKit, type ShapeFit } from '@/ink';
import { withArrowheads } from '@/ink/shapes/arrow';
import '@/ui/strings/registerEditor';
import { t } from '@/ui/strings';
import { ArrowheadsRow, directionIcon, showArrowheads } from './ArrowheadsRow';
import { ARROW_END_ACTION, ARROW_START_ACTION, createArrowsExtension } from './arrows';

type Heads = { readonly start: boolean; readonly end: boolean } | null;

const fake = vi.hoisted(() => ({
  heads: null as { readonly start: boolean; readonly end: boolean } | null,
  readOnly: false,
  controller: true,
  setArrowhead: vi.fn<(...args: unknown[]) => boolean>(() => true),
  listeners: new Set<() => void>(),
  env: {},
  ctrl: {},
}));

vi.mock('@/engine/selection/ops', () => ({
  selectedArrowheads: (): Heads => fake.heads,
  setArrowhead: (...args: unknown[]): boolean => fake.setArrowhead(...args),
}));

vi.mock('@/engine/selection/state', () => ({
  controllerFor: () => (fake.controller ? fake.ctrl : undefined),
}));

const MENU: ActionContext = { screen: 'editor', source: 'menu' };
const END = { start: false, end: true } as const;
const LINE: ShapeFit = { kind: SHAPE_KIND.line, params: [100, 100, 300, 100] };
const DOWN_POLY: ShapeFit = { kind: SHAPE_KIND.polyline, params: [100, 100, 300, 100, 300, 260] };
const PEN = { hasPen: true, shape: LINE } as const;

/** A registry holding the two toggles, each with its own enabled, checked and run. */
function rowActions(o: { start?: Partial<Action>; end?: Partial<Action> } = {}) {
  const invoke = vi.fn<ActionRegistry['invoke']>(() => Promise.resolve(true));
  const make = (id: string, extra: Partial<Action> = {}): Action => ({
    id,
    title: id,
    group: 'edit',
    enabled: () => true,
    checked: () => false,
    run: () => undefined,
    ...extra,
  });
  const map = new Map<string, Action>([
    [ARROW_START_ACTION, make(ARROW_START_ACTION, o.start)],
    [ARROW_END_ACTION, make(ARROW_END_ACTION, o.end)],
  ]);
  return { get: (id: string) => map.get(id), invoke, map };
}

function iconOf(button: HTMLElement): string {
  const svg = button.querySelector('svg');
  const name = [...(svg?.classList ?? [])].find((c) => c.startsWith('lucide-'));
  return name?.slice('lucide-'.length) ?? '';
}

afterEach(() => {
  cleanup();
});

function withArrowKit(): void {
  beforeAll(async () => {
    expect(await loadArrowKit()).not.toBeNull();
  });
}

/** The `c3.arrows` extension on a fake engine context; `registered` holds its live actions. */
function extension(busy = false) {
  const registered = new Map<string, Action>();
  const changed = vi.fn();
  const ctx = {
    selection: {},
    history: { busy },
    actions: {
      register: (a: Action) => {
        registered.set(a.id, a);
        return () => registered.delete(a.id);
      },
      changed,
    },
  } as unknown as EngineExtensionContext;
  const ext = createArrowsExtension(ctx);
  const get = (id: string): Action => {
    const a = registered.get(id);
    if (a === undefined) throw new Error(`${id} not registered`);
    return a;
  };
  return { ext, registered, changed, get };
}

function resetFake(): void {
  fake.heads = null;
  fake.readOnly = false;
  fake.controller = true;
  fake.setArrowhead.mockClear();
  fake.listeners.clear();
  fake.env = { status: { readOnly: () => fake.readOnly } };
  fake.ctrl = {
    env: () => fake.env,
    api: {
      subscribe: (fn: () => void) => {
        fake.listeners.add(fn);
        return () => fake.listeners.delete(fn);
      },
    },
  };
}

describe('c3.arrows extension before the arrow kit loads (ruling 3)', () => {
  beforeEach(resetFake);

  it('registers no toggles until the kit loads, then both; one destroyed before then registers none', async () => {
    expect(arrowKit()).toBeNull();
    const early = extension();
    const gone = extension();
    gone.ext.destroy();
    expect(early.registered.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
    // Both extensions chained on this same import first, so their callbacks ran before this resumes.
    expect(await loadArrowKit()).not.toBeNull();
    expect([...early.registered.keys()].sort()).toEqual(
      [ARROW_END_ACTION, ARROW_START_ACTION].sort(),
    );
    expect(gone.registered.size).toBe(0);
    expect(fake.listeners.size).toBe(1);
    early.ext.destroy();
    expect(early.registered.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
  });
});

describe('showArrowheads: the row shows only for one pen line or polyline with both toggles registered', () => {
  it('shows for a line, a polyline and an arrow', () => {
    const actions = rowActions();
    expect(showArrowheads(actions, PEN)).toBe(true);
    expect(showArrowheads(actions, { hasPen: true, shape: DOWN_POLY })).toBe(true);
    expect(showArrowheads(actions, { hasPen: true, shape: withArrowheads(LINE, END, 2) })).toBe(
      true,
    );
  });

  it('hides for other shapes, no shape, no pen ink, or a toggle missing', () => {
    const actions = rowActions();
    const rect: ShapeFit = { kind: SHAPE_KIND.rectangle, params: [0, 0, 50, 40, 0] };
    expect(showArrowheads(actions, { hasPen: true, shape: rect })).toBe(false);
    expect(showArrowheads(actions, { hasPen: true, shape: null })).toBe(false);
    expect(showArrowheads(actions, { hasPen: false, shape: LINE })).toBe(false);
    actions.map.delete(ARROW_END_ACTION);
    expect(showArrowheads(actions, PEN)).toBe(false);
  });
});

describe('directionIcon: the nearest of the four move icons', () => {
  it('maps page directions (y down) and falls back without one', () => {
    expect(directionIcon(undefined, 'move-left')).toBe('move-left');
    expect(directionIcon({ x: 0, y: 0 }, 'move-right')).toBe('move-right');
    expect(directionIcon({ x: -1, y: 0.2 }, 'move-right')).toBe('move-left');
    expect(directionIcon({ x: 0.9, y: -0.4 }, 'move-left')).toBe('move-right');
    expect(directionIcon({ x: 0.3, y: -1 }, 'move-left')).toBe('move-up');
    expect(directionIcon({ x: -0.3, y: 1 }, 'move-left')).toBe('move-down');
    expect(directionIcon({ x: Math.SQRT1_2, y: Math.SQRT1_2 }, 'move-left')).toBe('move-right');
  });
});

describe('ArrowheadsRow', () => {
  withArrowKit();

  it('is a group named Arrowheads with two named toggles that expose their pressed state', () => {
    const actions = rowActions({ end: { checked: () => true } });
    render(<ArrowheadsRow actions={actions} snap={PEN} />);
    const group = screen.getByRole('group', { name: t('selection.arrowheads') });
    const start = within(group).getByRole('button', { name: t('selection.arrowStart') });
    const end = within(group).getByRole('button', { name: t('selection.arrowEnd') });
    expect(start.getAttribute('aria-pressed')).toBe('false');
    expect(end.getAttribute('aria-pressed')).toBe('true');
    expect(within(group).getAllByRole('button')).toHaveLength(2);
  });

  it('invokes the toggle with the menu context and takes keyboard focus', () => {
    const actions = rowActions();
    render(<ArrowheadsRow actions={actions} snap={PEN} />);
    const start = screen.getByRole('button', { name: t('selection.arrowStart') });
    fireEvent.click(start);
    expect(actions.invoke).toHaveBeenCalledWith(ARROW_START_ACTION, MENU);
    fireEvent.click(screen.getByRole('button', { name: t('selection.arrowEnd') }));
    expect(actions.invoke).toHaveBeenLastCalledWith(ARROW_END_ACTION, MENU);
    act(() => {
      start.focus();
    });
    expect(document.activeElement).toBe(start);
  });

  it('a disabled toggle (read-only page) stays visible but inert; a throwing checked reads as off', () => {
    const actions = rowActions({
      start: {
        enabled: () => false,
        checked: () => {
          throw new Error('gone');
        },
      },
    });
    render(<ArrowheadsRow actions={actions} snap={PEN} />);
    const start = screen.getByRole('button', { name: t('selection.arrowStart') });
    expect((start as HTMLButtonElement).disabled).toBe(true);
    expect(start.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(start);
    expect(actions.invoke).not.toHaveBeenCalled();
  });

  it('each toggle shows the direction its end points', () => {
    const actions = rowActions();
    const { rerender } = render(<ArrowheadsRow actions={actions} snap={PEN} />);
    const start = (): HTMLElement =>
      screen.getByRole('button', { name: t('selection.arrowStart') });
    const end = (): HTMLElement => screen.getByRole('button', { name: t('selection.arrowEnd') });
    expect([iconOf(start()), iconOf(end())]).toEqual(['move-left', 'move-right']);
    rerender(<ArrowheadsRow actions={actions} snap={{ hasPen: true, shape: DOWN_POLY }} />);
    expect([iconOf(start()), iconOf(end())]).toEqual(['move-left', 'move-down']);
    const up: ShapeFit = { kind: SHAPE_KIND.line, params: [100, 300, 100, 100] };
    rerender(<ArrowheadsRow actions={actions} snap={{ hasPen: true, shape: up }} />);
    expect([iconOf(start()), iconOf(end())]).toEqual(['move-down', 'move-up']);
  });
});

describe('c3.arrows extension: the two toggle actions', () => {
  withArrowKit();
  beforeEach(resetFake);

  it('registers both toggles: enabled for an arrow-able selection, checked per end', () => {
    const x = extension();
    expect([...x.registered.keys()].sort()).toEqual([ARROW_END_ACTION, ARROW_START_ACTION].sort());
    const start = x.get(ARROW_START_ACTION);
    const end = x.get(ARROW_END_ACTION);
    expect(start.title).toBe(t('selection.arrowStart'));
    expect(end.title).toBe(t('selection.arrowEnd'));
    expect(start.enabled(MENU)).toBe(false);
    fake.heads = END;
    expect(start.enabled(MENU)).toBe(true);
    expect(start.checked?.(MENU)).toBe(false);
    expect(end.checked?.(MENU)).toBe(true);
  });

  it('run turns that end over in one setArrowhead call', () => {
    const x = extension();
    fake.heads = END;
    void x.get(ARROW_START_ACTION).run(MENU, undefined);
    expect(fake.setArrowhead).toHaveBeenLastCalledWith(
      fake.env,
      fake.ctrl,
      'start',
      true,
      t('selection.arrowStart'),
    );
    void x.get(ARROW_END_ACTION).run(MENU, undefined);
    expect(fake.setArrowhead).toHaveBeenLastCalledWith(
      fake.env,
      fake.ctrl,
      'end',
      false,
      t('selection.arrowEnd'),
    );
    fake.heads = null;
    void x.get(ARROW_END_ACTION).run(MENU, undefined);
    expect(fake.setArrowhead).toHaveBeenCalledTimes(2);
  });

  it('a read-only page or a busy history disables the toggles; read-only still reports the heads', () => {
    const x = extension();
    fake.heads = END;
    fake.readOnly = true;
    const end = x.get(ARROW_END_ACTION);
    expect(end.enabled(MENU)).toBe(false);
    expect(end.checked?.(MENU)).toBe(true);
    void end.run(MENU, undefined);
    expect(fake.setArrowhead).not.toHaveBeenCalled();
    fake.readOnly = false;
    const busy = extension(true);
    expect(busy.get(ARROW_END_ACTION).enabled(MENU)).toBe(false);
  });

  it('selection changes refresh the toggles; destroy unregisters both and stops listening', () => {
    const x = extension();
    expect(fake.listeners.size).toBe(1);
    for (const fn of fake.listeners) fn();
    expect(x.changed).toHaveBeenCalledTimes(1);
    x.ext.destroy();
    expect(x.registered.size).toBe(0);
    expect(fake.listeners.size).toBe(0);
  });

  it('without an installed selection it registers nothing', () => {
    fake.controller = false;
    const x = extension();
    expect(x.registered.size).toBe(0);
    x.ext.destroy();
  });
});
