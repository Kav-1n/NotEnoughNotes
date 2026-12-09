import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HIGHLIGHTER_PALETTE, PEN_PALETTE, TOOL } from '@/ink';
import {
  DEFAULT_ERASER_OPTIONS,
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_PEN_COLOR,
  DEFAULT_PEN_STYLE,
  DEFAULT_TOOLBAR_PREFS,
  DEFAULT_TOOLS_STATE,
  ERASER_SIZE_RANGE,
  HIGHLIGHTER_WIDTH_RANGE,
  PEN_WIDTH_RANGE,
  PRESET_TOOL_CODES,
  parsePresets,
  parseToolbarPrefs,
  parseToolsState,
} from './prefs';
import * as toolsState from './toolsState';

describe('engine/tools/prefs validators', () => {
  it('parsePresets accepts valid entries, drops garbage, and clamps ranges', () => {
    const parsed = parsePresets([
      {
        id: 'p1',
        order: 'a0',
        value: {
          name: '  Header Pen  ',
          tool: TOOL.fountain,
          color: '#7151b8',
          width: 3,
          stabiliser: 40,
          nibAngle: 45,
        },
      },
      {
        id: 'p2',
        order: 'a1',
        value: {
          tool: TOOL.highlighter,
          color: '#FCE87AFF',
          width: 999,
          stabiliser: -5,
        },
      },
      { id: '', order: 'a2', value: { tool: 1, color: '#191820FF', width: 2, stabiliser: 0 } },
      {
        id: 'bad-tool',
        order: 'a3',
        value: { tool: 99, color: '#191820FF', width: 2, stabiliser: 0 },
      },
      { id: 'bad-color', order: 'a4', value: { tool: 1, color: 'nope', width: 2, stabiliser: 0 } },
      {
        id: 'bad-width',
        order: 'a5',
        value: { tool: 1, color: '#191820FF', width: 0, stabiliser: 0 },
      },
      null,
      42,
    ]);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      id: 'p1',
      order: 'a0',
      name: 'Header Pen',
      tool: TOOL.fountain,
      color: '#7151B8FF',
      width: 3,
      stabiliser: 40,
      nibAngle: 45,
    });
    expect(parsed[1]).toEqual({
      id: 'p2',
      order: 'a1',
      tool: TOOL.highlighter,
      color: '#FCE87AFF',
      width: HIGHLIGHTER_WIDTH_RANGE.max,
      stabiliser: 0,
    });
  });

  it('parseToolbarPrefs validates dock, deduplicates order/hidden, and validates 6 radialSlots', () => {
    expect(parseToolbarPrefs(null)).toEqual(DEFAULT_TOOLBAR_PREFS);
    expect(parseToolbarPrefs('garbage')).toEqual(DEFAULT_TOOLBAR_PREFS);

    const parsed = parseToolbarPrefs({
      dock: 'left',
      order: ['eraser', 'pen', 'eraser', '', 123],
      hidden: ['shapes', 'shapes'],
      radialSlots: [
        { actionId: 'tool.select:pen' },
        { actionId: 'tool.select:highlighter' },
        { actionId: 'tool.select:eraser', args: { mode: 'stroke' } },
        { actionId: 'tool.select:lasso' },
        { actionId: 'history.undo' },
        { actionId: 'preset.next' },
      ],
    });
    expect(parsed.dock).toBe('left');
    expect(parsed.order).toEqual(['eraser', 'pen']);
    expect(parsed.hidden).toEqual(['shapes']);
    expect(parsed.radialSlots).toHaveLength(6);

    const badRadial = parseToolbarPrefs({ dock: 'invalid', radialSlots: [{ actionId: 'a' }] });
    expect(badRadial.dock).toBe('top');
    expect(badRadial.radialSlots).toBeUndefined();
  });

  it('parseToolsState falls back to defaults on garbage and enforces previousId !== activeId', () => {
    expect(parseToolsState(undefined)).toEqual(DEFAULT_TOOLS_STATE);
    const parsed = parseToolsState({
      activeId: 'fountain',
      previousId: 'fountain',
      penType: 'fountain',
      styles: {
        fountain: { color: '#7151B8', width: 50, stabiliser: 200, dashed: true, nibAngle: 30 },
      },
      eraser: { mode: 'precise', size: 100, highlighterOnly: true, autoDeselect: true },
      highlighterStraight: false,
      shapeAngleLock: false,
    });
    expect(parsed.activeId).toBe('fountain');
    expect(parsed.previousId).toBeNull();
    expect(parsed.penType).toBe('fountain');
    expect(parsed.styles.fountain).toEqual({
      color: '#7151B8FF',
      width: PEN_WIDTH_RANGE.max,
      stabiliser: 100,
      dashed: true,
      nibAngle: 30,
    });
    expect(parsed.eraser).toEqual({
      mode: 'precise',
      size: ERASER_SIZE_RANGE.max,
      highlighterOnly: true,
      autoDeselect: true,
    });
    expect(parsed.highlighterStraight).toBe(false);
    expect(parsed.shapeAngleLock).toBe(false);
  });

  it('pins toolsState literal defaults to PEN_PALETTE, HIGHLIGHTER_PALETTE, and TOOL (B3-fix ruling 5)', () => {
    const obsidian = PEN_PALETTE.find((s) => s.id === 'obsidian');
    const yellow = HIGHLIGHTER_PALETTE.find((s) => s.id === 'yellow');
    expect(obsidian).toBeDefined();
    expect(yellow).toBeDefined();
    if (!obsidian || !yellow) throw new Error('missing palette defaults');
    expect(DEFAULT_PEN_COLOR).toBe(`${obsidian.light.toUpperCase()}FF`);
    expect(DEFAULT_HIGHLIGHTER_COLOR).toBe(`${yellow.light.toUpperCase()}FF`);
    expect(toolsState.DEFAULT_PEN_STYLE.color).toBe(DEFAULT_PEN_COLOR);
    expect(toolsState.DEFAULT_HIGHLIGHTER_STYLE.color).toBe(DEFAULT_HIGHLIGHTER_COLOR);
    expect(PRESET_TOOL_CODES).toEqual([
      TOOL.ballpoint,
      TOOL.fountain,
      TOOL.fineliner,
      TOOL.highlighter,
      TOOL.pencil, // B3x named exception 1
    ]);
  });

  it('fast-check: validators never throw on arbitrary values and preserve valid values', () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(() => parsePresets(value)).not.toThrow();
        expect(() => parseToolbarPrefs(value)).not.toThrow();
        expect(() => parseToolsState(value)).not.toThrow();
      }),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(
        fc.constantFrom<'ballpoint' | 'fountain' | 'fineliner'>(
          'ballpoint',
          'fountain',
          'fineliner',
        ),
        fc.double({ min: PEN_WIDTH_RANGE.min, max: PEN_WIDTH_RANGE.max, noNaN: true }),
        fc.integer({ min: 0, max: 100 }),
        fc.boolean(),
        fc.boolean(),
        (penType, width, stabiliser, highlighterStraight, shapeAngleLock) => {
          const input = {
            activeId: penType,
            previousId: 'eraser',
            penType,
            styles: {
              [penType]: { ...DEFAULT_PEN_STYLE, width, stabiliser },
            },
            eraser: DEFAULT_ERASER_OPTIONS,
            highlighterStraight,
            shapeAngleLock,
          };
          const out = parseToolsState(input);
          expect(out.penType).toBe(penType);
          expect(out.styles[penType]?.width).toBeCloseTo(width, 6);
          expect(out.styles[penType]?.stabiliser).toBe(stabiliser);
          expect(out.highlighterStraight).toBe(highlighterStraight);
          expect(out.shapeAngleLock).toBe(shapeAngleLock);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('[APP-4] parseToolsState maps stored transient activeId to default pen and previousId to null', () => {
    expect(toolsState.TRANSIENT_TOOL_IDS.has('laser')).toBe(true);
    expect(toolsState.isTransientToolId('laser')).toBe(true);
    expect(toolsState.isTransientToolId('ballpoint')).toBe(false);

    const fromTransientActive = parseToolsState({
      activeId: 'laser',
      previousId: 'highlighter',
      penType: 'fountain',
    });
    expect(fromTransientActive.activeId).toBe('ballpoint');
    expect(fromTransientActive.previousId).toBe('highlighter');
    expect(fromTransientActive.penType).toBe('fountain');

    const fromTransientPrev = parseToolsState({
      activeId: 'highlighter',
      previousId: 'laser',
      penType: 'ballpoint',
    });
    expect(fromTransientPrev.activeId).toBe('highlighter');
    expect(fromTransientPrev.previousId).toBeNull();
  });

  it('[INK-5] parseToolsState round-trips toolLocks, defaults corrupt inputs, and syncs eraser.autoDeselect', () => {
    const parsed = parseToolsState({
      toolLocks: { eraser: true, text: true, shape: false, elements: true },
    });
    expect(parsed.toolLocks).toEqual({
      eraser: true,
      text: true,
      shape: false,
      elements: true,
    });
    expect(parsed.eraser.autoDeselect).toBe(false);

    const fromAutoDeselect = parseToolsState({
      eraser: { mode: 'stroke', size: 24, highlighterOnly: false, autoDeselect: false },
    });
    expect(fromAutoDeselect.toolLocks.eraser).toBe(true);

    const corrupt = parseToolsState({
      toolLocks: { eraser: 'yes', text: 123, shape: null, elements: {} },
    });
    expect(corrupt.toolLocks).toEqual({
      eraser: false,
      text: false,
      shape: true,
      elements: false,
    });
  });
});
