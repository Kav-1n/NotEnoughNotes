import { describe, expect, it, vi } from 'vitest';
import type { PencilPreferredAction } from '@/platform';
import { createFakeBridge } from '@/platform/testing';
import type { GestureEvent, GestureSnapshot } from '../types';
import { CHIP_KINDS, isChipKind, subscribeGestureEvents } from './events';
import { pencilActionId, subscribePencil } from './pencil';
import { PENCIL_ACTIONS, type PencilAction, type PencilPrefs } from './prefs';

describe('[GEST-2] pencilActionId', () => {
  it.each([
    ['switchEraser', 'tool.toggleEraser'],
    ['switchPrevious', 'tool.previous'],
    ['showColorPalette', 'palette.colors'],
    ['showInkAttributes', 'tool.options'],
    ['showContextualPalette', 'palette.radial'],
    ['ignore', null],
    ['runSystemShortcut', null],
  ] as const)('runs the system preference %s as %s', (preferred, id) => {
    expect(pencilActionId('system', preferred)).toBe(id);
  });

  it.each([
    ['eraserToggle', 'tool.toggleEraser'],
    ['previousTool', 'tool.previous'],
    ['colorPalette', 'palette.colors'],
    ['radialPalette', 'palette.radial'],
    ['off', null],
  ] as const)('overrides any system preference with %s', (choice, id) => {
    expect(pencilActionId(choice, 'ignore')).toBe(id);
    expect(pencilActionId(choice, 'switchEraser')).toBe(id);
  });

  it('covers every Settings choice', () => {
    expect(PENCIL_ACTIONS).toEqual([
      'system',
      'eraserToggle',
      'previousTool',
      'colorPalette',
      'radialPalette',
      'off',
    ]);
  });
});

describe('[GEST-2] subscribePencil', () => {
  function setup(prefs: PencilPrefs, lastPen: { x: number; y: number } | null = null) {
    const bridge = createFakeBridge();
    const invoke = vi.fn(() => Promise.resolve(true));
    let current = prefs;
    const off = subscribePencil({
      bridge,
      actions: { invoke },
      prefs: () => current,
      lastPenPoint: () => lastPen,
      viewportCentre: () => ({ x: 400, y: 300 }),
    });
    return {
      bridge,
      invoke,
      off,
      setPrefs: (next: PencilPrefs) => {
        current = next;
      },
    };
  }

  const pose = { x: 12, y: 34, altitude: 1, azimuth: 0, roll: 0, zOffset: 0.2 };

  it('runs double-tap with the hover pose, else the last pen point, else the viewport centre', () => {
    const { bridge, invoke } = setup({ doubleTap: 'system', squeeze: 'system' });
    bridge.emitPencilTap({ preferredAction: 'switchEraser', hoverPose: pose });
    bridge.emitPencilTap({ preferredAction: 'switchPrevious' });
    expect(invoke.mock.calls).toEqual([
      ['tool.toggleEraser', { screen: 'editor', source: 'pencil', point: { x: 12, y: 34 } }],
      ['tool.previous', { screen: 'editor', source: 'pencil', point: { x: 400, y: 300 } }],
    ]);
    const withPen = setup({ doubleTap: 'colorPalette', squeeze: 'system' }, { x: 5, y: 6 });
    withPen.bridge.emitPencilTap({ preferredAction: 'ignore' });
    expect(withPen.invoke).toHaveBeenCalledWith('palette.colors', {
      screen: 'editor',
      source: 'pencil',
      point: { x: 5, y: 6 },
    });
  });

  it('acts on a squeeze only when it begins, and reads the prefs at each event', () => {
    const { bridge, invoke, setPrefs } = setup({ doubleTap: 'off', squeeze: 'radialPalette' });
    for (const phase of ['changed', 'ended', 'cancelled'] as const) {
      bridge.emitPencilSqueeze({ preferredAction: 'showContextualPalette', phase });
    }
    expect(invoke).not.toHaveBeenCalled();
    bridge.emitPencilSqueeze({ preferredAction: 'ignore', phase: 'began' });
    expect(invoke).toHaveBeenCalledWith(
      'palette.radial',
      expect.objectContaining({ source: 'pencil' }),
    );
    bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    expect(invoke).toHaveBeenCalledTimes(1);
    setPrefs({ doubleTap: 'system', squeeze: 'off' });
    bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    bridge.emitPencilSqueeze({ preferredAction: 'switchEraser', phase: 'began' });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('runs nothing for system preferences without an action, and nothing after unsubscribe', () => {
    const { bridge, invoke, off } = setup({ doubleTap: 'system', squeeze: 'system' });
    const ignored: PencilPreferredAction[] = ['ignore', 'runSystemShortcut'];
    for (const preferredAction of ignored) bridge.emitPencilTap({ preferredAction });
    expect(invoke).not.toHaveBeenCalled();
    off();
    bridge.emitPencilTap({ preferredAction: 'switchEraser' });
    bridge.emitPencilSqueeze({ preferredAction: 'switchEraser', phase: 'began' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('types every choice', () => {
    const choices: readonly PencilAction[] = PENCIL_ACTIONS;
    expect(choices).toHaveLength(6);
  });
});

describe('[GEST-2][GEST-3] gesture events', () => {
  it('knows the seven Test Pad chips in display order', () => {
    expect(CHIP_KINDS).toEqual([
      'undo2',
      'redo3',
      'scroll1',
      'longPress1',
      'palm',
      'scribbleErase',
      'holdShape',
    ]);
    expect(isChipKind('palm')).toBe(true);
    expect(isChipKind('pinch')).toBe(false);
  });

  it('hands each new event over once, by sequence number', () => {
    let snapshot: GestureSnapshot = { seq: 3, last: { kind: 'undo2', at: 1 } };
    const listeners = new Set<() => void>();
    const engine = {
      getSnapshot: () => snapshot,
      subscribe: (_topic: 'gesture', cb: () => void) => {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
    } as unknown as Parameters<typeof subscribeGestureEvents>[0];
    const seen: GestureEvent[] = [];
    const off = subscribeGestureEvents(engine, (event) => {
      seen.push(event);
    });
    const emit = (next: GestureSnapshot): void => {
      snapshot = next;
      for (const cb of listeners) cb();
    };
    // The event that was current before subscribing is not new.
    emit(snapshot);
    emit({ seq: 4, last: { kind: 'palm', at: 2 } });
    emit({ seq: 4, last: { kind: 'palm', at: 2 } });
    emit({ seq: 5, last: null });
    emit({ seq: 6, last: { kind: 'scroll1', at: 3 } });
    expect(seen.map((event) => event.kind)).toEqual(['palm', 'scroll1']);
    off();
    emit({ seq: 7, last: { kind: 'redo3', at: 4 } });
    expect(seen).toHaveLength(2);
  });
});
