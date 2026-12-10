/**
 * The selection's fill and line style actions (C6 item 11, extension `c6.fillDash`) on the real action registry, with
 * the selection controller and the two selection ops stubbed: the four actions and their ids, titles, icons and group;
 * when each is enabled and checked; what each run asks `fillSelection` and `lineStyleSelection` for (one call, so one
 * Undo step); the empty, read-only and busy guards; the engine stub without a controller or an env; and `destroy`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineStyle } from '@/ink';
import { createActionRegistry } from '@/engine/actions/registry';
import type { ActionContext, ActionRegistry } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { t } from '@/ui/strings';
import {
  FILL_ACTION_ID,
  FILL_DASH_EXTENSION_ID,
  LINE_STYLES,
  createFillDashExtension,
  lineStyleActionId,
  lineStyleActionTitle,
} from './fillDash';

const mocks = vi.hoisted(() => ({
  controllerFor: vi.fn(),
  fillSelection: vi.fn(),
  lineStyleSelection: vi.fn(),
}));

vi.mock('@/engine/selection/state', () => ({ controllerFor: mocks.controllerFor }));
vi.mock('@/engine/selection/ops', () => ({
  fillSelection: mocks.fillSelection,
  lineStyleSelection: mocks.lineStyleSelection,
}));

/** The part of a selection snapshot the extension reads. */
interface Snapshot {
  readonly empty: boolean;
  readonly fill?: 'none' | 'some' | 'all' | null;
  readonly lineStyle?: LineStyle | 'mixed' | null;
}

const CTX: ActionContext = { screen: 'editor', source: 'menu' };
const STYLE_IDS = [
  'selection.lineStyle:solid',
  'selection.lineStyle:dashed',
  'selection.lineStyle:dotted',
];

interface Rig {
  readonly registry: ActionRegistry;
  readonly ext: EngineExtension;
  readonly env: object;
  readonly ctrl: object;
  readonly history: { busy: boolean };
  snapshot: Snapshot;
  readOnly: boolean;
  enabled(id: string): boolean;
  checked(id: string): boolean;
}

function rig(
  snapshot: Snapshot,
  { controller = true, env: bound = true }: { controller?: boolean; env?: boolean } = {},
): Rig {
  const registry = createActionRegistry();
  const history = { busy: false };
  const state = {
    snapshot,
    readOnly: false,
  };
  const env = { status: { readOnly: () => state.readOnly } };
  const ctrl = { api: { get: () => state.snapshot }, env: () => (bound ? env : null) };
  const selection = { kind: 'selection api' };
  mocks.controllerFor.mockImplementation((api: unknown) =>
    controller && api === selection ? ctrl : undefined,
  );
  const ctx = { selection, history, actions: registry } as unknown as EngineExtensionContext;
  const ext = createFillDashExtension(ctx);
  const get = (id: string) => {
    const action = registry.get(id);
    if (action === undefined) throw new Error(`no action ${id}`);
    return action;
  };
  return Object.assign(state, {
    registry,
    ext,
    env,
    ctrl,
    history,
    enabled: (id: string) => get(id).enabled(CTX),
    checked: (id: string) => get(id).checked?.(CTX) ?? false,
  });
}

beforeEach(() => {
  mocks.controllerFor.mockReset();
  mocks.fillSelection.mockReset();
  mocks.lineStyleSelection.mockReset();
});

describe('selection fill and line style actions (C6 item 11)', () => {
  it('names the extension, its actions and their More menu titles', () => {
    expect(FILL_DASH_EXTENSION_ID).toBe('c6.fillDash');
    expect(FILL_ACTION_ID).toBe('selection.fill');
    expect(LINE_STYLES).toEqual(['solid', 'dashed', 'dotted']);
    expect(LINE_STYLES.map(lineStyleActionId)).toEqual(STYLE_IDS);
    expect(LINE_STYLES.map(lineStyleActionTitle)).toEqual([
      t('selection.lineSolid'),
      t('selection.lineDashed'),
      t('selection.lineDotted'),
    ]);
    expect(new Set(LINE_STYLES.map(lineStyleActionTitle)).size).toBe(3);
  });

  it('registers the fill toggle and the three line styles in the edit group, without shortcuts', () => {
    const r = rig({ empty: false, fill: 'none', lineStyle: 'solid' });
    const fill = r.registry.get(FILL_ACTION_ID);
    expect(fill).toMatchObject({ group: 'edit', title: t('selection.fill'), icon: 'paint-bucket' });
    expect(fill?.shortcuts).toBeUndefined();
    LINE_STYLES.forEach((style, i) => {
      const action = r.registry.get(STYLE_IDS[i] ?? '');
      expect(action).toMatchObject({
        group: 'edit',
        title: lineStyleActionTitle(style),
        icon: 'square-dashed',
      });
      expect(action?.shortcuts).toBeUndefined();
    });
    expect(r.registry.list().map((a) => a.id)).toEqual([FILL_ACTION_ID, ...STYLE_IDS]);
  });

  it('enables fill only while the selection has a fillable shape, and checks it when all are filled', () => {
    const r = rig({ empty: false, fill: null, lineStyle: null });
    expect(r.enabled(FILL_ACTION_ID)).toBe(false);
    for (const fill of ['none', 'some', 'all'] as const) {
      r.snapshot = { empty: false, fill, lineStyle: null };
      expect(r.enabled(FILL_ACTION_ID)).toBe(true);
      expect(r.checked(FILL_ACTION_ID)).toBe(fill === 'all');
    }
    // A snapshot without the member (an older selection install) counts as nothing to fill.
    r.snapshot = { empty: false };
    expect(r.enabled(FILL_ACTION_ID)).toBe(false);
    expect(r.checked(FILL_ACTION_ID)).toBe(false);
  });

  it('enables the line styles only while the selection has a dashable stroke, and checks the one all of them draw', () => {
    const r = rig({ empty: false, fill: null, lineStyle: null });
    for (const id of STYLE_IDS) expect(r.enabled(id)).toBe(false);
    for (const style of LINE_STYLES) {
      r.snapshot = { empty: false, fill: null, lineStyle: style };
      for (const [i, id] of STYLE_IDS.entries()) {
        expect(r.enabled(id)).toBe(true);
        expect(r.checked(id)).toBe(LINE_STYLES[i] === style);
      }
    }
    r.snapshot = { empty: false, fill: null, lineStyle: 'mixed' };
    for (const id of STYLE_IDS) {
      expect(r.enabled(id)).toBe(true);
      expect(r.checked(id)).toBe(false);
    }
  });

  it('disables every action on an empty selection, a read-only page and while history is busy', () => {
    const r = rig({ empty: false, fill: 'some', lineStyle: 'dashed' });
    const all = [FILL_ACTION_ID, ...STYLE_IDS];
    for (const id of all) expect(r.enabled(id)).toBe(true);

    r.snapshot = { empty: true, fill: 'some', lineStyle: 'dashed' };
    for (const id of all) expect(r.enabled(id)).toBe(false);
    r.snapshot = { empty: false, fill: 'some', lineStyle: 'dashed' };

    r.readOnly = true;
    for (const id of all) expect(r.enabled(id)).toBe(false);
    r.readOnly = false;

    r.history.busy = true;
    for (const id of all) expect(r.enabled(id)).toBe(false);
    r.history.busy = false;
    for (const id of all) expect(r.enabled(id)).toBe(true);
  });

  it('fills when not every shape is filled and clears when all are, unless the caller says which', async () => {
    const r = rig({ empty: false, fill: 'some', lineStyle: null });
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX)).toBe(true);
    expect(mocks.fillSelection).toHaveBeenLastCalledWith(r.env, r.ctrl, true, t('selection.fill'));

    r.snapshot = { empty: false, fill: 'none', lineStyle: null };
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX)).toBe(true);
    expect(mocks.fillSelection).toHaveBeenLastCalledWith(r.env, r.ctrl, true, t('selection.fill'));

    r.snapshot = { empty: false, fill: 'all', lineStyle: null };
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX)).toBe(true);
    expect(mocks.fillSelection).toHaveBeenLastCalledWith(r.env, r.ctrl, false, t('selection.fill'));

    // An explicit `on` wins over the toggle (the More menu's switch passes it).
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX, { on: true })).toBe(true);
    expect(mocks.fillSelection).toHaveBeenLastCalledWith(r.env, r.ctrl, true, t('selection.fill'));
    r.snapshot = { empty: false, fill: 'none', lineStyle: null };
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX, { on: false })).toBe(true);
    expect(mocks.fillSelection).toHaveBeenLastCalledWith(r.env, r.ctrl, false, t('selection.fill'));

    // One op call per run: each run is one Undo step.
    expect(mocks.fillSelection).toHaveBeenCalledTimes(5);
    expect(mocks.lineStyleSelection).not.toHaveBeenCalled();
  });

  it('sets each line style with its own title as the Undo label', async () => {
    const r = rig({ empty: false, fill: null, lineStyle: 'mixed' });
    for (const style of LINE_STYLES) {
      expect(await r.registry.invoke(lineStyleActionId(style), CTX)).toBe(true);
      expect(mocks.lineStyleSelection).toHaveBeenLastCalledWith(
        r.env,
        r.ctrl,
        style,
        lineStyleActionTitle(style),
      );
    }
    expect(mocks.lineStyleSelection).toHaveBeenCalledTimes(3);
    expect(mocks.fillSelection).not.toHaveBeenCalled();
  });

  it('runs nothing while disabled', async () => {
    const r = rig({ empty: false, fill: 'some', lineStyle: 'solid' });
    r.readOnly = true;
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX)).toBe(false);
    expect(await r.registry.invoke(lineStyleActionId('dashed'), CTX)).toBe(false);
    r.readOnly = false;
    r.history.busy = true;
    expect(await r.registry.invoke(FILL_ACTION_ID, CTX, { on: true })).toBe(false);
    expect(await r.registry.invoke(lineStyleActionId('dotted'), CTX)).toBe(false);
    expect(mocks.fillSelection).not.toHaveBeenCalled();
    expect(mocks.lineStyleSelection).not.toHaveBeenCalled();
  });

  it('registers nothing on the engine stub without a selection controller or before the env is bound', () => {
    for (const options of [{ controller: false }, { env: false }]) {
      const r = rig({ empty: false, fill: 'some', lineStyle: 'solid' }, options);
      expect(r.registry.list()).toHaveLength(0);
      expect(() => {
        r.ext.destroy();
      }).not.toThrow();
    }
  });

  it('unregisters all four actions on destroy', () => {
    const r = rig({ empty: false, fill: 'some', lineStyle: 'solid' });
    expect(r.registry.list()).toHaveLength(4);
    r.ext.destroy();
    expect(r.registry.list()).toHaveLength(0);
    expect(r.registry.get(FILL_ACTION_ID)).toBeUndefined();
  });
});
