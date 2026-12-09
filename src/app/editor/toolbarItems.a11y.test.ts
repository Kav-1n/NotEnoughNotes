// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ActionRegistry } from '@/engine/actions';
import { toolbarItems } from './toolbarItems';

function stubActions(): ActionRegistry {
  const map = new Map<
    string,
    {
      readonly id: string;
      readonly title: string;
      readonly enabled: () => boolean;
      readonly checked: () => boolean;
    }
  >();
  for (const [id, title] of [
    ['tool.select:pen', 'Pen'],
    ['tool.select:highlighter', 'Highlighter'],
    ['tool.select:eraser', 'Eraser'],
    ['tool.select:shape', 'Shapes'],
    ['tool.select:lasso', 'Lasso'],
    ['tool.select:text', 'Text'],
    ['edit.undo', 'Undo'],
  ] as const) {
    map.set(id, {
      id,
      title,
      enabled: () => true,
      checked: () => id === 'tool.select:pen',
    });
  }
  return {
    get: (id: string) => map.get(id),
  } as unknown as ActionRegistry;
}

describe('[TOOL-1] Q2 toolbarItems aria-expanded regression (KNOWN_ISSUES:197)', () => {
  it('sets expanded=false on popover-bearing tool buttons when closed and expanded=true on the open tool slot', () => {
    const actions = stubActions();

    const closed = toolbarItems(actions, { mounted: true, openToolPopoverId: null });
    const closedPen = closed.items.find((i) => i.slot === 'pen');
    const closedHl = closed.items.find((i) => i.slot === 'highlighter');
    const closedUndo = closed.items.find((i) => i.slot === 'undo');
    expect(closedPen?.expanded).toBe(false);
    expect(closedHl?.expanded).toBe(false);
    expect(closedUndo?.expanded).toBeUndefined();

    const penOpen = toolbarItems(actions, { mounted: true, openToolPopoverId: 'ballpoint' });
    expect(penOpen.items.find((i) => i.slot === 'pen')?.expanded).toBe(true);
    expect(penOpen.items.find((i) => i.slot === 'highlighter')?.expanded).toBe(false);

    const shapesOpen = toolbarItems(actions, { mounted: true, openToolPopoverId: 'shape' });
    expect(shapesOpen.items.find((i) => i.slot === 'shapes')?.expanded).toBe(true);
    expect(shapesOpen.items.find((i) => i.slot === 'pen')?.expanded).toBe(false);
  });
});
