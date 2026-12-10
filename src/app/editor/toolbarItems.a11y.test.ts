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

  it('computes preset lowContrastLight and lowContrastDark via @/ink contrastRatio with strict #RRGGBB validation (Minor 8 & Nit 14)', () => {
    const map = new Map<
      string,
      {
        readonly id: string;
        readonly title: string;
        readonly enabled: () => boolean;
        readonly checked: () => boolean;
      }
    >();
    for (let i = 1; i <= 4; i++) {
      map.set(`preset.apply:${String(i)}`, {
        id: `preset.apply:${String(i)}`,
        title: `Preset ${String(i)}`,
        enabled: () => true,
        checked: () => false,
      });
    }
    const actions = { get: (id: string) => map.get(id) } as unknown as ActionRegistry;

    const result = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        activeTool: 'ballpoint',
        pen: { kind: 'ballpoint', color: '#191820', width: 2 },
        highlighter: { color: '#FCE87A', width: 16, drawBehind: true },
        eraser: { mode: 'stroke', size: 16 },
        shape: { kind: 'rectangle', color: '#191820', width: 2, filled: false },
        presets: [
          { id: 'p-white', name: 'White', tool: 'pen', color: '#FFFFFF', width: 2 },
          { id: 'p-obs', name: 'Obsidian', tool: 'pen', color: '#191820', width: 2 },
          { id: 'p-hl', name: 'Yellow', tool: 'highlighter', color: '#FCE87A', width: 16 },
          { id: 'p-bad', name: 'Invalid', tool: 'pen', color: 'not-hex', width: 2 },
        ],
      } as never,
    });

    const pWhite = result.items.find((i) => i.slot === 'preset1');
    const pObs = result.items.find((i) => i.slot === 'preset2');
    const pHl = result.items.find((i) => i.slot === 'preset3');
    const pBad = result.items.find((i) => i.slot === 'preset4');

    expect(pWhite?.lowContrastLight).toBe(true);
    expect(pWhite?.lowContrastDark).toBeUndefined();
    expect(pObs?.lowContrastLight).toBeUndefined();
    expect(pObs?.lowContrastDark).toBe(true);
    expect(pHl?.lowContrastLight).toBe(true);
    expect(pHl?.lowContrastDark).toBeUndefined();
    expect(pBad?.lowContrastLight).toBeUndefined();
    expect(pBad?.lowContrastDark).toBeUndefined();

    // B9: pin the 3:1 boundary (~2.9:1 vs ~3.1:1) against both surfaces
    const boundary = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        activeTool: 'ballpoint',
        pen: { kind: 'ballpoint', color: '#191820', width: 2 },
        highlighter: { color: '#FCE87A', width: 16, drawBehind: true },
        eraser: { mode: 'stroke', size: 16 },
        shape: { kind: 'rectangle', color: '#191820', width: 2, filled: false },
        presets: [
          { id: 'b-l-lo', name: 'Light 2.96', tool: 'pen', color: '#949494', width: 2 },
          { id: 'b-l-hi', name: 'Light 3.15', tool: 'pen', color: '#8F8F8F', width: 2 },
          { id: 'b-d-lo', name: 'Dark 2.87', tool: 'pen', color: '#676767', width: 2 },
          { id: 'b-d-hi', name: 'Dark 3.04', tool: 'pen', color: '#6B6B6B', width: 2 },
        ],
      } as never,
    });
    expect(boundary.items.find((i) => i.slot === 'preset1')?.lowContrastLight).toBe(true);
    expect(boundary.items.find((i) => i.slot === 'preset1')?.lowContrastDark).toBeUndefined();
    expect(boundary.items.find((i) => i.slot === 'preset2')?.lowContrastLight).toBeUndefined();
    expect(boundary.items.find((i) => i.slot === 'preset2')?.lowContrastDark).toBeUndefined();
    expect(boundary.items.find((i) => i.slot === 'preset3')?.lowContrastLight).toBeUndefined();
    expect(boundary.items.find((i) => i.slot === 'preset3')?.lowContrastDark).toBe(true);
    expect(boundary.items.find((i) => i.slot === 'preset4')?.lowContrastLight).toBeUndefined();
    expect(boundary.items.find((i) => i.slot === 'preset4')?.lowContrastDark).toBeUndefined();

    // B9: pin #RRGGBBFF 8-digit preset hex slicing
    const rgba8 = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        activeTool: 'ballpoint',
        pen: { kind: 'ballpoint', color: '#191820', width: 2 },
        highlighter: { color: '#FCE87A', width: 16, drawBehind: true },
        eraser: { mode: 'stroke', size: 16 },
        shape: { kind: 'rectangle', color: '#191820', width: 2, filled: false },
        presets: [
          { id: 'r8-white', name: 'White8', tool: 'pen', color: '#FFFFFFFF', width: 2 },
          { id: 'r8-obs', name: 'Obsidian8', tool: 'pen', color: '#191820FF', width: 2 },
        ],
      } as never,
    });
    expect(rgba8.items.find((i) => i.slot === 'preset1')?.lowContrastLight).toBe(true);
    expect(rgba8.items.find((i) => i.slot === 'preset1')?.lowContrastDark).toBeUndefined();
    expect(rgba8.items.find((i) => i.slot === 'preset2')?.lowContrastLight).toBeUndefined();
    expect(rgba8.items.find((i) => i.slot === 'preset2')?.lowContrastDark).toBe(true);
  });

  it('[INK-5] C8 lockable toolbar slots expose menu=true, locked badge flag, and "{label}, locked" WCAG 2.5.3 name', () => {
    const actions = stubActions();
    const defaults = toolbarItems(actions, { mounted: true });
    expect(defaults.items.find((i) => i.slot === 'shapes')?.locked).toBe(true);
    expect(defaults.items.find((i) => i.slot === 'shapes')?.label).toBe('Shapes, locked');
    expect(defaults.items.find((i) => i.slot === 'shapes')?.menu).toBe(true);
    expect(defaults.items.find((i) => i.slot === 'text')?.locked).toBeUndefined();
    expect(defaults.items.find((i) => i.slot === 'text')?.label).toBe('Text');
    expect(defaults.items.find((i) => i.slot === 'text')?.menu).toBe(true);
    expect(defaults.items.find((i) => i.slot === 'eraser')?.locked).toBeUndefined();
    expect(defaults.items.find((i) => i.slot === 'eraser')?.menu).toBe(true);

    const lockedTextAndEraser = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        styles: {},
        eraser: { mode: 'stroke', size: 24, highlighterOnly: false, autoDeselect: false },
        toolLocks: { eraser: true, text: true, shape: false, elements: false },
      },
    });
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'text')?.locked).toBe(true);
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'text')?.label).toBe('Text, locked');
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'eraser')?.locked).toBe(true);
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'eraser')?.label).toBe(
      'Eraser, locked',
    );
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'shapes')?.locked).toBeUndefined();
    expect(lockedTextAndEraser.items.find((i) => i.slot === 'shapes')?.label).toBe('Shapes');
  });
});
