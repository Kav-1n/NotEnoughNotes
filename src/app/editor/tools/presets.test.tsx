/**
 * Unit tests for U2 preset slot model, accessible label builder, duplicate detection,
 * `preset.saveCurrent` action, and ToolbarCapsule filled/add slot rendering.
 */
import { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/ui/strings/registerEditor';
import { createActionRegistry } from '@/engine/actions';
import { installTools, type StoredPreset } from '@/engine/tools';
import type { Engine, ToolId } from '@/engine';
import { TOOL } from '@/ink';
import { ServicesProvider } from '@/app/services';
import { getActiveToast, resetToasts } from '@/app/status';
import { createTestServices } from '@/test/services';
import { LiveRegion } from '@/ui/a11y';
import { OverlayHost } from '@/ui/overlays';
import { MoreMenu, ToolbarCapsule, overflowFor } from '@/ui/toolbar';
import { toolbarItems } from '../toolbarItems';
import { ToolbarPresetsSection } from './settings';
import {
  PRESET_SLOTS,
  barPresetCapacity,
  buildPresetAriaLabel,
  buildPresetMoreDetail,
  buildPresetShortLabel,
  findDuplicatePresetIndex,
  formatPresetWidth,
  penTypeIcon,
  presetColorName,
  presetIcon,
  presetToolName,
  presetsEqual,
  resolvePresetSlots,
} from './presets';
import { toolsUiStore } from './store';
import { ToolsUiOverlay } from './ui/ToolsOverlay';

function makePreset(index: number, overrides: Partial<StoredPreset> = {}): StoredPreset {
  return {
    id: `p-${String(index)}`,
    order: `a${String(index)}`,
    tool: TOOL.ballpoint,
    color: '#191820FF',
    width: 1.5 + index * 0.5,
    stabiliser: 20,
    ...overrides,
  };
}

const WIDTH_FOR_K: Readonly<Record<number, number>> = {
  0: 375,
  1: 661,
  2: 776,
  3: 1000,
  4: 1366,
};

afterEach(() => {
  cleanup();
  toolsUiStore.reset();
  resetToasts();
});

describe('U2 preset slot model — resolvePresetSlots & overflowFor', () => {
  it('satisfies exact bar and More rules for every k in 0..4 and P in 0..5', () => {
    const actions = createActionRegistry();
    actions.register({
      id: 'tool.select:pen',
      group: 'tools',
      title: 'Pen',
      enabled: () => true,
      run: () => undefined,
    });
    actions.register({
      id: 'preset.saveCurrent',
      group: 'presets',
      title: 'Save current pen as preset',
      icon: 'plus',
      enabled: () => true,
      run: () => undefined,
    });
    for (let n = 1; n <= 9; n++) {
      actions.register({
        id: `preset.apply:${String(n)}`,
        group: 'presets',
        title: `Apply preset ${String(n)}`,
        enabled: () => true,
        run: () => undefined,
      });
    }

    for (let k = 0; k <= 4; k++) {
      const width = WIDTH_FOR_K[k] ?? 1366;
      for (let p = 0; p <= 5; p++) {
        const presets = Array.from({ length: p }, (_, i) => makePreset(i + 1));
        const plan = resolvePresetSlots(k, presets);

        const expectedBarPresets = Math.min(k, Math.min(p, 4));
        const expectedBarAdd = p < 4 && p < k;
        const expectedMorePresets = Math.min(p, 4) - expectedBarPresets;
        const expectedMoreAdd = p < 4 && !expectedBarAdd;

        const tag = `k=${String(k)} P=${String(p)}`;
        expect(plan.barPresets.length, `${tag} barPresets`).toBe(expectedBarPresets);
        expect(plan.barHasAdd, `${tag} barHasAdd`).toBe(expectedBarAdd);
        expect(plan.morePresets.length, `${tag} morePresets`).toBe(expectedMorePresets);
        expect(plan.moreHasAdd, `${tag} moreHasAdd`).toBe(expectedMoreAdd);
        // Never more than one add slot anywhere
        expect(Number(plan.barHasAdd) + Number(plan.moreHasAdd)).toBe(p < 4 ? 1 : 0);

        // Verify parity through toolbarItems + overflowFor
        const { items } = toolbarItems(actions, {
          mounted: true,
          toolSettings: {
            activeId: 'ballpoint',
            previousId: null,
            penType: 'ballpoint',
            styles: {},
            presets,
            customColors: [],
          },
        });
        const layout = overflowFor(width, items);
        const barPresetEntries = layout.center.filter(
          (e) => e.kind === 'item' && PRESET_SLOTS.includes(e.item.slot),
        );
        const barFilled = barPresetEntries.filter(
          (e) => e.kind === 'item' && e.item.presetKind === 'filled',
        );
        const barAdds = barPresetEntries.filter(
          (e) => e.kind === 'item' && e.item.presetKind === 'add',
        );
        const morePresetItems = layout.moreItems.filter((it) => PRESET_SLOTS.includes(it.slot));
        const moreFilled = morePresetItems.filter((it) => it.presetKind === 'filled');
        const moreAdds = morePresetItems.filter((it) => it.presetKind === 'add');

        expect(barFilled.length, `overflow ${tag} barFilled`).toBe(expectedBarPresets);
        expect(barAdds.length, `overflow ${tag} barAdds`).toBe(expectedBarAdd ? 1 : 0);
        expect(moreFilled.length, `overflow ${tag} moreFilled`).toBe(expectedMorePresets);
        expect(moreAdds.length, `overflow ${tag} moreAdds`).toBe(expectedMoreAdd ? 1 : 0);
      }
    }
  });
});

describe('U2 preset label builder & duplicate detection', () => {
  it('builds accessible labels with default name, custom name, palette colours, Okabe-Ito, and custom colour', () => {
    expect(
      buildPresetAriaLabel(
        makePreset(1, { tool: TOOL.ballpoint, color: '#191820FF', width: 1.5 }),
        1,
      ),
    ).toBe('Preset 1: Ballpoint, Obsidian, 1.5 points');

    expect(
      buildPresetAriaLabel(
        makePreset(2, {
          name: 'Headers',
          tool: TOOL.fountain,
          color: '#7151B8FF',
          width: 2.5,
        }),
        2,
      ),
    ).toBe('Headers: Fountain, Lavender, 2.5 points');

    expect(
      buildPresetAriaLabel(
        makePreset(3, { tool: TOOL.fineliner, color: '#B84900FF', width: 2.0 }),
        3,
      ),
    ).toBe('Preset 3: Fineliner, Vermilion, 2.0 points');

    expect(
      buildPresetAriaLabel(
        makePreset(4, { tool: TOOL.highlighter, color: '#FCE87AFF', width: 16 }),
        4,
      ),
    ).toBe('Preset 4: Highlighter, Sunbeam Yellow, 16.0 points');

    expect(
      buildPresetAriaLabel(
        makePreset(5, { tool: TOOL.ballpoint, color: '#123456FF', width: 3.5 }),
        5,
      ),
    ).toBe('Preset 5: Ballpoint, custom color, 3.5 points');

    expect(presetColorName('#1D5EC4FF', TOOL.ballpoint)).toBe('Cobalt Blue');
    expect(formatPresetWidth(1.5)).toBe('1.5');
    expect(presetIcon({ tool: TOOL.fountain })).toBe('fountain-pen');
    expect(presetIcon({ tool: TOOL.highlighter })).toBe('highlighter');
    // Graphite Pencil uses Lucide pencil-line in every tool-to-icon map (G1 wiring check, nit 7).
    expect(presetIcon({ tool: TOOL.pencil })).toBe('pencil-line');
    expect(presetToolName({ tool: TOOL.pencil })).toBe('Pencil');
    expect(penTypeIcon('pencil')).toBe('pencil-line');
    // B3x re-check 2 m6: the Pencil name reaches the accessible label and the More-menu detail.
    expect(
      buildPresetAriaLabel(makePreset(6, { tool: TOOL.pencil, color: '#191820FF', width: 1.5 }), 6),
    ).toBe('Preset 6: Pencil, Obsidian, 1.5 points');
    expect(buildPresetMoreDetail(makePreset(6, { tool: TOOL.pencil, width: 1.5 }))).toBe(
      'Pencil · 1.5',
    );
    expect(buildPresetShortLabel(makePreset(1), 1)).toBe('Preset 1');
    expect(buildPresetShortLabel(makePreset(1, { name: 'Headers' }), 1)).toBe('Headers');
    expect(buildPresetMoreDetail(makePreset(1, { tool: TOOL.ballpoint, width: 1.5 }))).toBe(
      'Ballpoint · 1.5',
    );
    expect(barPresetCapacity(375, 820, 'top')).toBe(0);
    expect(barPresetCapacity(661, 820, 'top')).toBe(1);
    expect(barPresetCapacity(776, 820, 'top')).toBe(2);
    expect(barPresetCapacity(1000, 820, 'top')).toBe(3);
    expect(barPresetCapacity(1366, 820, 'top')).toBe(4);
  });

  it('omits the add slot when preset.saveCurrent is not registered (Nit 11)', () => {
    const actions = createActionRegistry();
    actions.register({
      id: 'tool.select:pen',
      group: 'tools',
      title: 'Pen',
      enabled: () => true,
      run: () => undefined,
    });
    const { items } = toolbarItems(actions, { mounted: true });
    expect(items.some((it) => it.presetKind === 'add')).toBe(false);
  });

  it('detects duplicates across tool, colour, width, stabiliser and fountain nibAngle', () => {
    const ballpoint = makePreset(1, {
      tool: TOOL.ballpoint,
      color: '#191820FF',
      width: 2.0,
      stabiliser: 30,
    });
    const fountain = makePreset(2, {
      tool: TOOL.fountain,
      color: '#7151B8FF',
      width: 2.5,
      stabiliser: 35,
      nibAngle: 45,
    });

    expect(
      presetsEqual(ballpoint, {
        tool: TOOL.ballpoint,
        color: '#191820ff',
        width: 2.0,
        stabiliser: 30,
      }),
    ).toBe(true);
    expect(
      presetsEqual(ballpoint, {
        tool: TOOL.ballpoint,
        color: '#191820FF',
        width: 2.5,
        stabiliser: 30,
      }),
    ).toBe(false);
    expect(
      presetsEqual(ballpoint, {
        tool: TOOL.ballpoint,
        color: '#191820FF',
        width: 2.0,
        stabiliser: 40,
      }),
    ).toBe(false);
    expect(
      presetsEqual(fountain, {
        tool: TOOL.fountain,
        color: '#7151B8FF',
        width: 2.5,
        stabiliser: 35,
        nibAngle: 60,
      }),
    ).toBe(false);
    expect(
      presetsEqual(fountain, {
        tool: TOOL.fountain,
        color: '#7151B8FF',
        width: 2.5,
        stabiliser: 35,
        nibAngle: 45,
      }),
    ).toBe(true);

    expect(findDuplicatePresetIndex([ballpoint, fountain], fountain)).toBe(1);
    expect(
      findDuplicatePresetIndex([ballpoint, fountain], {
        tool: TOOL.fineliner,
        color: '#191820FF',
        width: 2.0,
        stabiliser: 30,
      }),
    ).toBe(-1);
  });
});

describe('U2 preset.saveCurrent action & ToolbarCapsule rendering', () => {
  it('registers preset.saveCurrent, announces save & duplicate, respects read-only, and renders width badge & dashed well', async () => {
    const handle = await createTestServices();
    let activeId: ToolId = 'ballpoint';
    let readOnly = false;
    const listeners = new Map<string, Set<() => void>>();
    const emit = (topic: string): void => {
      for (const fn of listeners.get(topic) ?? []) fn();
    };
    const installed = installTools({
      tools: {
        register: () => () => undefined,
        get: () => undefined,
        ids: () => [],
        subscribe: () => () => undefined,
        activeId: () => activeId,
        select: (id) => {
          activeId = id;
          return true;
        },
      },
      actions: handle.services.actions,
      history: {} as never,
      hit: {} as never,
      overlay: {} as never,
      wet: {} as never,
      camera: {} as never,
      pages: {
        currentId: () => null,
        page: () => null,
        pageAt: () => null,
        edit: () => null,
      } as never,
      prefs: handle.services.prefs.accessor,
      device: {
        oneFingerMode: 'scroll',
        palm: {},
        hoverPreview: true,
        handedness: 'right',
        penSeen: false,
        markPenSeen: () => undefined,
        subscribe: () => () => undefined,
        edgeProtection: 'bottom',
      },
      ids: handle.services.ids,
      hlc: handle.services.hlc,
      clock: handle.services.clock,
      strings: {
        pageUnavailable: 'Unavailable',
        undo: 'Undo',
        redo: 'Redo',
        none: 'None',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomFit: 'Fit',
        zoom100: '100%',
        pageNext: 'Next',
        pagePrev: 'Prev',
        canvasLabel: 'Canvas',
        pageInkLabel: 'Ink',
        strokeLabel: 'Stroke',
        pageLabel: () => '1/1',
        undoAnnounce: () => 'Undid',
        redoAnnounce: () => 'Redid',
        historyTyping: 'Typing',
        pen: 'Pen',
        ballpoint: 'Ballpoint',
        fountain: 'Fountain',
        fineliner: 'Fineliner',
        highlighter: 'Highlighter',
        eraser: 'Eraser',
        shapes: 'Shapes',
        previousTool: 'Previous',
        toggleEraser: 'Toggle eraser',
        widthDecrease: 'Decrease',
        widthIncrease: 'Increase',
        nextPreset: 'Next',
        clearPage: 'Clear',
        eraseLabel: 'Erase',
        shapeLabel: 'Shape',
        applyPreset: (n) => `Preset ${String(n)}`,
      },
      status: { readOnly: () => readOnly },
      emit,
      select: (id) => {
        activeId = id;
        emit('tool');
        return true;
      },
      activeId: () => activeId,
    });
    if (!installed) throw new Error('installTools returned null');

    const fakeEngine = {
      getSnapshot: (topic: string) => {
        if (topic === 'tool') return { activeId, previousId: null };
        if (topic === 'toolSettings') return installed.settings.snapshot();
        return { mounted: true, readOnly, localEditCount: 0, pageUnavailable: false };
      },
      subscribe: (topic: string, fn: () => void) => {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(fn);
        return () => {
          set.delete(fn);
        };
      },
    } as unknown as Engine;

    try {
      Object.defineProperty(window, 'innerWidth', { value: 1366, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 820, configurable: true });
      render(
        <>
          <LiveRegion />
          <ServicesProvider services={handle.services}>
            <OverlayHost>
              <ToolsUiOverlay
                engine={fakeEngine}
                notebookId="nb1"
                widthClass="regular"
                hand="right"
              />
            </OverlayHost>
          </ServicesProvider>
        </>,
      );

      const saveAction = handle.services.actions.get('preset.saveCurrent');
      expect(saveAction).toBeDefined();
      expect(saveAction?.title).toBe('Save current pen as preset');
      expect(saveAction?.enabled({ screen: 'editor', source: 'toolbar' })).toBe(true);

      // Save first preset (in bar at 1366): announces in live region, no toast
      await act(async () => {
        await handle.services.actions.invoke('preset.saveCurrent', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(installed.settings.snapshot().presets?.length).toBe(1);
      expect(toolsUiStore.getSnapshot().presetFeedback?.kind).toBe('enter');
      expect(screen.getByRole('status').textContent).toContain('Saved as preset 1');
      expect(getActiveToast()).toBeNull();

      // Duplicate save (in bar): announces in live region, flashes highlight, no toast
      await act(async () => {
        await handle.services.actions.invoke('preset.saveCurrent', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(installed.settings.snapshot().presets?.length).toBe(1);
      expect(toolsUiStore.getSnapshot().presetFeedback?.kind).toBe('highlight');
      expect(screen.getByRole('status').textContent).toContain('Already saved as preset 1');
      expect(getActiveToast()).toBeNull();

      // Off-bar target (375 pt compact, k = 0): duplicate shows a visible toast instead of hidden-only announce
      Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true });
      fireEvent(window, new Event('resize'));
      await act(async () => {
        await handle.services.actions.invoke('preset.saveCurrent', {
          screen: 'editor',
          source: 'menu',
        });
      });
      expect(getActiveToast()?.message).toBe('Already saved as preset 1');
      resetToasts();

      // Ruling 2 (fix2): Focus Mode sets barPresetCapacity to 0 and shows a toast for radial saves even at 1366 pt
      Object.defineProperty(window, 'innerWidth', { value: 1366, configurable: true });
      fireEvent(window, new Event('resize'));
      expect(barPresetCapacity(1366, 820, 'top')).toBe(4);
      act(() => {
        toolsUiStore.toggleFocus();
      });
      expect(barPresetCapacity(1366, 820, 'top')).toBe(0);
      installed.settings.setPenType?.('fountain');
      await act(async () => {
        await handle.services.actions.invoke('preset.saveCurrent', {
          screen: 'editor',
          source: 'radial',
        });
      });
      expect(getActiveToast()?.message).toBe('Saved as preset 2');
      resetToasts();
      act(() => {
        toolsUiStore.toggleFocus();
      });
      expect(barPresetCapacity(1366, 820, 'top')).toBe(4);
      // Restore ballpoint as active so Preset 1 remains active for ToolbarCapsule assertion below
      installed.settings.setPenType?.('ballpoint');

      // Render ToolbarCapsule with the saved preset + add slot
      const { items } = toolbarItems(handle.services.actions, {
        mounted: true,
        toolSettings: installed.settings.snapshot(),
        presetFeedback: toolsUiStore.getSnapshot().presetFeedback,
      });
      const layout = overflowFor(1366, items);
      const onActivate = vi.fn();
      render(<ToolbarCapsule entries={layout.center} onActivate={onActivate} />);

      const addBtn = screen.getByRole('button', { name: 'Save current pen as preset' });
      expect(addBtn.getAttribute('data-preset-kind')).toBe('add');

      const filledBtn = screen.getByRole('button', {
        name: /Preset 1: Ballpoint, Obsidian, \d+\.\d points/,
      });
      expect(filledBtn.getAttribute('data-preset-kind')).toBe('filled');
      expect(filledBtn.getAttribute('aria-pressed')).toBe('true');
      expect(filledBtn.textContent).toMatch(/^\d+\.\d$/);
      fireEvent.click(filledBtn);
      expect(onActivate).toHaveBeenCalledWith('preset.apply:1', expect.any(Object));

      // Read-only disables preset.saveCurrent
      readOnly = true;
      expect(saveAction?.enabled({ screen: 'editor', source: 'toolbar' })).toBe(false);
    } finally {
      installed.destroy();
      await handle.dispose();
    }
  });

  it('renaming a preset in real ToolbarPresetsSection updates the real MoreMenu row label and accessible name (Ruling 3)', async () => {
    const handle = await createTestServices();
    let activeId: ToolId = 'ballpoint';
    const settingsListeners = new Set<() => void>();
    const installed = installTools({
      tools: {
        register: () => () => undefined,
        get: () => undefined,
        ids: () => [],
        subscribe: () => () => undefined,
        activeId: () => activeId,
        select: (id) => {
          activeId = id;
          return true;
        },
      },
      actions: handle.services.actions,
      status: { readOnly: () => false },
      emit: (topic) => {
        if (topic === 'toolSettings') {
          for (const fn of settingsListeners) fn();
        }
      },
      history: {} as never,
      hit: {} as never,
      overlay: {} as never,
      wet: {} as never,
      camera: {} as never,
      pages: {
        currentId: () => null,
        page: () => null,
        pageAt: () => null,
        edit: () => null,
      } as never,
      prefs: handle.services.prefs.accessor,
      device: {
        oneFingerMode: 'scroll',
        palm: {},
        hoverPreview: true,
        handedness: 'right',
        penSeen: false,
        markPenSeen: () => undefined,
        subscribe: () => () => undefined,
        edgeProtection: 'bottom',
      },
      ids: handle.services.ids,
      hlc: handle.services.hlc,
      clock: handle.services.clock,
      strings: {
        pageUnavailable: 'Unavailable',
        undo: 'Undo',
        redo: 'Redo',
        none: 'None',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomFit: 'Fit',
        zoom100: '100%',
        pageNext: 'Next',
        pagePrev: 'Prev',
        canvasLabel: 'Canvas',
        pageInkLabel: 'Ink',
        strokeLabel: 'Stroke',
        pageLabel: () => '1/1',
        undoAnnounce: () => 'Undid',
        redoAnnounce: () => 'Redid',
        historyTyping: 'Typing',
        pen: 'Pen',
        ballpoint: 'Ballpoint',
        fountain: 'Fountain',
        fineliner: 'Fineliner',
        highlighter: 'Highlighter',
        eraser: 'Eraser',
        shapes: 'Shapes',
        previousTool: 'Previous',
        toggleEraser: 'Toggle eraser',
        widthDecrease: 'Decrease',
        widthIncrease: 'Increase',
        nextPreset: 'Next',
        clearPage: 'Clear',
        eraseLabel: 'Erase',
        shapeLabel: 'Shape',
        applyPreset: (n) => `Preset ${String(n)}`,
      },
    });
    if (!installed) throw new Error('installTools returned null');
    const toolsInstalled = installed;
    handle.services.prefs.accessor.setPreset('c-p1', {
      tool: TOOL.fountain,
      color: '#7151B8FF',
      width: 2.5,
      stabiliser: 35,
    });

    function SettingsAndMoreHarness() {
      const [toolSettings, setToolSettings] = useState(() => toolsInstalled.settings.snapshot());
      useEffect(() => {
        const onChange = (): void => {
          setToolSettings(toolsInstalled.settings.snapshot());
        };
        settingsListeners.add(onChange);
        return () => {
          settingsListeners.delete(onChange);
        };
      }, []);

      const { items } = toolbarItems(handle.services.actions, {
        mounted: true,
        toolSettings,
      });
      const layout = overflowFor(375, items);

      return (
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolbarPresetsSection />
            <MoreMenu
              open
              compact
              onClose={() => undefined}
              items={layout.moreItems}
              onActivate={() => undefined}
            />
          </OverlayHost>
        </ServicesProvider>
      );
    }

    try {
      render(<SettingsAndMoreHarness />);
      expect(
        screen.getByRole('menuitem', { name: 'Preset 1: Fountain, Lavender, 2.5 points' }),
      ).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
      const input = screen.getByRole('textbox', { name: 'Rename' });
      fireEvent.change(input, { target: { value: 'Compact Ink' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      const renamedRow = screen.getByRole('menuitem', {
        name: 'Compact Ink: Fountain, Lavender, 2.5 points',
      });
      expect(renamedRow.textContent).toContain('Compact Ink');
      expect(renamedRow.getAttribute('aria-label')).toBe(
        'Compact Ink: Fountain, Lavender, 2.5 points',
      );
    } finally {
      toolsInstalled.destroy();
      await handle.dispose();
    }
  });

  it('switches preset.saveCurrent title and bar add well aria-label live when toggling highlighter (Kavin, 2026-12-08)', async () => {
    const handle = await createTestServices();
    let activeId: ToolId = 'ballpoint';
    const listeners = new Map<string, Set<() => void>>();
    const emit = (topic: string): void => {
      for (const fn of listeners.get(topic) ?? []) fn();
    };
    const installed = installTools({
      tools: {
        register: () => () => undefined,
        get: () => undefined,
        ids: () => [],
        subscribe: () => () => undefined,
        activeId: () => activeId,
        select: (id) => {
          activeId = id;
          return true;
        },
      },
      actions: handle.services.actions,
      history: {} as never,
      hit: {} as never,
      overlay: {} as never,
      wet: {} as never,
      camera: {} as never,
      pages: {
        currentId: () => null,
        page: () => null,
        pageAt: () => null,
        edit: () => null,
      } as never,
      prefs: handle.services.prefs.accessor,
      device: {
        oneFingerMode: 'scroll',
        hoverPreview: true,
        handedness: 'right',
        penSeen: false,
        markPenSeen: () => undefined,
        subscribe: () => () => undefined,
        edgeProtection: 'bottom',
        palm: {},
      },
      ids: handle.services.ids,
      hlc: handle.services.hlc,
      clock: handle.services.clock,
      strings: {
        pageUnavailable: 'Unavailable',
        undo: 'Undo',
        redo: 'Redo',
        none: 'None',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomFit: 'Fit',
        zoom100: '100%',
        pageNext: 'Next',
        pagePrev: 'Prev',
        canvasLabel: 'Canvas',
        pageInkLabel: 'Ink',
        strokeLabel: 'Stroke',
        pageLabel: () => '1/1',
        undoAnnounce: () => 'Undid',
        redoAnnounce: () => 'Redid',
        historyTyping: 'Typing',
        pen: 'Pen',
        ballpoint: 'Ballpoint',
        fountain: 'Fountain',
        fineliner: 'Fineliner',
        highlighter: 'Highlighter',
        eraser: 'Eraser',
        shapes: 'Shapes',
        previousTool: 'Previous',
        toggleEraser: 'Toggle eraser',
        widthDecrease: 'Decrease',
        widthIncrease: 'Increase',
        nextPreset: 'Next',
        clearPage: 'Clear',
        eraseLabel: 'Erase',
        shapeLabel: 'Shape',
        applyPreset: (n) => `Preset ${String(n)}`,
      },
      status: { readOnly: () => false },
      emit,
      select: (id) => {
        activeId = id;
        emit('tool');
        return true;
      },
      activeId: () => activeId,
    });
    if (!installed) throw new Error('installTools returned null');
    const toolsInstalled = installed;

    const fakeEngine = {
      getSnapshot: (topic: string) => {
        if (topic === 'tool') return { activeId, previousId: null };
        if (topic === 'toolSettings') return toolsInstalled.settings.snapshot();
        return { mounted: true, readOnly: false, localEditCount: 0, pageUnavailable: false };
      },
      subscribe: (topic: string, fn: () => void) => {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(fn);
        return () => {
          set.delete(fn);
        };
      },
    } as unknown as Engine;

    function LiveCapsuleHarness() {
      const [, setTick] = useState(0);
      useEffect(() => {
        const bump = (): void => {
          setTick((n) => n + 1);
        };
        const offActions = handle.services.actions.subscribe(bump);
        const offSettings = fakeEngine.subscribe('toolSettings', bump);
        bump();
        return () => {
          offActions();
          offSettings();
        };
      }, []);

      const { items } = toolbarItems(handle.services.actions, {
        mounted: true,
        toolSettings: toolsInstalled.settings.snapshot(),
      });
      const layout = overflowFor(1366, items);

      return (
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolsUiOverlay
              engine={fakeEngine}
              notebookId="nb1"
              widthClass="regular"
              hand="right"
            />
            <ToolbarCapsule entries={layout.center} onActivate={() => undefined} />
          </OverlayHost>
        </ServicesProvider>
      );
    }

    try {
      render(<LiveCapsuleHarness />);

      // Default pen active -> pen label
      expect(handle.services.actions.get('preset.saveCurrent')?.title).toBe(
        'Save current pen as preset',
      );
      expect(handle.services.actions.list().find((a) => a.id === 'preset.saveCurrent')?.title).toBe(
        'Save current pen as preset',
      );
      const penWell = screen.getByRole('button', { name: 'Save current pen as preset' });
      expect(penWell.getAttribute('title')).toBe('Save current pen as preset');

      // Switch to highlighter -> label switches immediately without remounting
      await act(async () => {
        await handle.services.actions.invoke('tool.select:highlighter', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(handle.services.actions.get('preset.saveCurrent')?.title).toBe(
        'Save current highlighter as preset',
      );
      expect(handle.services.actions.list().find((a) => a.id === 'preset.saveCurrent')?.title).toBe(
        'Save current highlighter as preset',
      );
      const hlWell = screen.getByRole('button', { name: 'Save current highlighter as preset' });
      expect(hlWell.getAttribute('title')).toBe('Save current highlighter as preset');

      // Switch to eraser -> non-highlighter keeps pen label
      await act(async () => {
        await handle.services.actions.invoke('tool.select:eraser', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(handle.services.actions.get('preset.saveCurrent')?.title).toBe(
        'Save current pen as preset',
      );

      // Switch back to pen -> pen label restored
      await act(async () => {
        await handle.services.actions.invoke('tool.select:pen', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      expect(handle.services.actions.get('preset.saveCurrent')?.title).toBe(
        'Save current pen as preset',
      );
      const restoredWell = screen.getByRole('button', { name: 'Save current pen as preset' });
      expect(restoredWell.getAttribute('title')).toBe('Save current pen as preset');
    } finally {
      toolsInstalled.destroy();
      await handle.dispose();
    }
  });

  it('orders the add row first in More presets while keeping bar order unchanged (Kavin, 2026-12-08)', () => {
    const actions = createActionRegistry();
    actions.register({
      id: 'tool.select:pen',
      group: 'tools',
      title: 'Pen',
      enabled: () => true,
      run: () => undefined,
    });
    actions.register({
      id: 'preset.saveCurrent',
      group: 'presets',
      title: 'Save current pen as preset',
      icon: 'plus',
      enabled: () => true,
      run: () => undefined,
    });
    for (let n = 1; n <= 9; n++) {
      actions.register({
        id: `preset.apply:${String(n)}`,
        group: 'presets',
        title: `Apply preset ${String(n)}`,
        enabled: () => true,
        run: () => undefined,
      });
    }
    const presets = [makePreset(1), makePreset(2), makePreset(3)];
    const { items } = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        activeId: 'ballpoint',
        previousId: null,
        penType: 'ballpoint',
        styles: {},
        presets,
        customColors: [],
      },
    });

    // 1366 pt bar: filled presets come before the add slot (unchanged)
    const barLayout = overflowFor(1366, items);
    const barPresetIds = barLayout.center
      .filter((e) => e.kind === 'item' && PRESET_SLOTS.includes(e.item.slot))
      .map((e) => (e.kind === 'item' ? e.item.id : ''));
    expect(barPresetIds).toEqual([
      'preset.apply:1',
      'preset.apply:2',
      'preset.apply:3',
      'preset.saveCurrent',
    ]);

    // 375 pt More: add row appears before Preset 1..3
    const compactLayout = overflowFor(375, items);
    const { unmount } = render(
      <MoreMenu
        open
        compact
        onClose={() => undefined}
        items={compactLayout.moreItems}
        onActivate={() => undefined}
      />,
    );
    const compactMenuItems = screen.getAllByRole('menuitem').map((el) => el.textContent);
    const addIdx375 = compactMenuItems.findIndex((txt) =>
      txt.includes('Save current pen as preset'),
    );
    const p1Idx375 = compactMenuItems.findIndex((txt) => txt.includes('Preset 1'));
    const p2Idx375 = compactMenuItems.findIndex((txt) => txt.includes('Preset 2'));
    const p3Idx375 = compactMenuItems.findIndex((txt) => txt.includes('Preset 3'));
    expect(addIdx375).toBeGreaterThanOrEqual(0);
    expect(p1Idx375).toBe(addIdx375 + 1);
    expect(p2Idx375).toBe(addIdx375 + 2);
    expect(p3Idx375).toBe(addIdx375 + 3);
    unmount();

    // 776 pt overflow (k=2, P=3): bar has Preset 1 & 2; More has add row before Preset 3
    const midLayout = overflowFor(776, items);
    render(
      <MoreMenu
        open
        compact={false}
        onClose={() => undefined}
        items={midLayout.moreItems}
        onActivate={() => undefined}
      />,
    );
    const midMenuItems = screen.getAllByRole('menuitem').map((el) => el.textContent);
    const addIdx776 = midMenuItems.findIndex((txt) => txt.includes('Save current pen as preset'));
    const p3Idx776 = midMenuItems.findIndex((txt) => txt.includes('Preset 3'));
    expect(addIdx776).toBeGreaterThanOrEqual(0);
    expect(p3Idx776).toBe(addIdx776 + 1);
  });
});

describe('U2 ruling 3 — focus hand-off waits for the DOM to show the preset change', () => {
  type Frame = () => void;

  async function setup(presetCount: number) {
    const handle = await createTestServices();
    let activeId: ToolId = 'ballpoint';
    const listeners = new Map<string, Set<() => void>>();
    const emit = (topic: string): void => {
      for (const fn of listeners.get(topic) ?? []) fn();
    };
    const installed = installTools({
      tools: {
        register: () => () => undefined,
        get: () => undefined,
        ids: () => [],
        subscribe: () => () => undefined,
        activeId: () => activeId,
        select: (id: ToolId) => {
          activeId = id;
          return true;
        },
      },
      actions: handle.services.actions,
      history: {} as never,
      hit: {} as never,
      overlay: {} as never,
      wet: {} as never,
      camera: {} as never,
      pages: {
        currentId: () => null,
        page: () => null,
        pageAt: () => null,
        edit: () => null,
      } as never,
      prefs: handle.services.prefs.accessor,
      device: {
        oneFingerMode: 'scroll',
        palm: {},
        hoverPreview: true,
        handedness: 'right',
        penSeen: false,
        markPenSeen: () => undefined,
        subscribe: () => () => undefined,
        edgeProtection: 'bottom',
      },
      ids: handle.services.ids,
      hlc: handle.services.hlc,
      clock: handle.services.clock,
      strings: {
        pageUnavailable: 'Unavailable',
        undo: 'Undo',
        redo: 'Redo',
        none: 'None',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomFit: 'Fit',
        zoom100: '100%',
        pageNext: 'Next',
        pagePrev: 'Prev',
        canvasLabel: 'Canvas',
        pageInkLabel: 'Ink',
        strokeLabel: 'Stroke',
        pageLabel: () => '1/1',
        undoAnnounce: () => 'Undid',
        redoAnnounce: () => 'Redid',
        historyTyping: 'Typing',
        pen: 'Pen',
        ballpoint: 'Ballpoint',
        fountain: 'Fountain',
        fineliner: 'Fineliner',
        highlighter: 'Highlighter',
        eraser: 'Eraser',
        shapes: 'Shapes',
        previousTool: 'Previous',
        toggleEraser: 'Toggle eraser',
        widthDecrease: 'Decrease',
        widthIncrease: 'Increase',
        nextPreset: 'Next',
        clearPage: 'Clear',
        eraseLabel: 'Erase',
        shapeLabel: 'Shape',
        applyPreset: (n: number) => `Preset ${String(n)}`,
      },
      status: { readOnly: () => false },
      emit,
      select: (id: ToolId) => {
        activeId = id;
        emit('tool');
        return true;
      },
      activeId: () => activeId,
    });
    if (!installed) throw new Error('installTools returned null');
    const toolsInstalled = installed;
    for (let i = 1; i <= presetCount; i += 1) {
      handle.services.prefs.accessor.setPreset(`p-${String(i)}`, {
        tool: TOOL.ballpoint,
        color: '#191820FF',
        width: 1.5 + i * 0.5,
        stabiliser: 20,
      });
    }
    const fakeEngine = {
      getSnapshot: (topic: string) => {
        if (topic === 'tool') return { activeId, previousId: null };
        if (topic === 'toolSettings') return toolsInstalled.settings.snapshot();
        return { mounted: true, readOnly: false, localEditCount: 0, pageUnavailable: false };
      },
      subscribe: (topic: string, fn: () => void) => {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(fn);
        return () => {
          set.delete(fn);
        };
      },
    } as unknown as Engine;

    // Prefs notifications reach the components only when the test flushes them, so the toolbar
    // DOM stays stale across animation frames (WebKit under load).
    const realObserve = handle.services.prefs.accessor.observe.bind(handle.services.prefs.accessor);
    const deferred: (() => void)[] = [];
    handle.services.prefs.accessor.observe = (fn) =>
      realObserve((change) => {
        deferred.push(() => {
          fn(change);
        });
      });
    const flushPrefs = (): void => {
      act(() => {
        for (const fn of deferred.splice(0)) fn();
      });
    };

    const frames: Frame[] = [];
    const ids: number[] = [];
    let nextId = 1;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextId;
      nextId += 1;
      ids.push(id);
      frames.push(() => {
        cb(0);
      });
      return id;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      const at = ids.indexOf(id);
      if (at === -1) return;
      ids.splice(at, 1);
      frames.splice(at, 1);
    });
    const runFrame = (): void => {
      ids.shift();
      const fn = frames.shift();
      if (fn) act(fn);
    };
    const drain = (): void => {
      for (let i = 0; i < 20 && frames.length > 0; i += 1) runFrame();
    };

    function Harness() {
      const [, setTick] = useState(0);
      useEffect(() => {
        const bump = (): void => {
          setTick((n) => n + 1);
        };
        const offActions = handle.services.actions.subscribe(() => {
          deferred.push(bump);
        });
        const offPrefs = handle.services.prefs.accessor.observe(bump);
        bump();
        return () => {
          offActions();
          offPrefs();
        };
      }, []);
      const { items } = toolbarItems(handle.services.actions, {
        mounted: true,
        toolSettings: toolsInstalled.settings.snapshot(),
      });
      const layout = overflowFor(1366, items);
      return (
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolsUiOverlay
              engine={fakeEngine}
              notebookId="nb1"
              widthClass="regular"
              hand="right"
            />
            <ToolbarCapsule entries={layout.center} onActivate={() => undefined} />
          </OverlayHost>
        </ServicesProvider>
      );
    }
    Object.defineProperty(window, 'innerWidth', { value: 1366, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 820, configurable: true });
    render(<Harness />);
    flushPrefs();
    drain();
    return { handle, flushPrefs, runFrame, drain, rafSpy, cancelSpy, frames };
  }

  const slot = (n: number): HTMLElement => {
    const el = document.querySelector<HTMLElement>(`[data-item-id="preset${String(n)}"]`);
    if (!el) throw new Error(`no preset${String(n)}`);
    return el;
  };

  async function removeVia(
    ctx: Awaited<ReturnType<typeof setup>>,
    n: number,
    settle = true,
    prior?: HTMLElement,
  ): Promise<void> {
    (prior ?? slot(n)).focus();
    act(() => {
      toolsUiStore.openPresetMenu(n - 1, `p-${String(n)}`, {
        left: 0,
        top: 0,
        right: 44,
        bottom: 44,
        width: 44,
        height: 44,
      });
    });
    if (settle) {
      ctx.flushPrefs();
      ctx.drain();
    }
    fireEvent.click(await screen.findByRole('menuitem', { name: /remove/i }));
  }

  it('focuses the add slot after removing the last preset when the update lands after the first frame', async () => {
    const ctx = await setup(3);
    try {
      expect(slot(3).getAttribute('data-preset-kind')).toBe('filled');
      await removeVia(ctx, 3);
      ctx.runFrame(); // first frame: DOM still shows the stale filled preset3
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(3).getAttribute('data-preset-kind')).toBe('add');
      expect(document.activeElement).toBe(slot(3));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('focuses the replacement after removing an earlier preset when the update lands after the first frame', async () => {
    const ctx = await setup(3);
    try {
      await removeVia(ctx, 1);
      ctx.runFrame();
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(1).getAttribute('data-preset-kind')).toBe('filled');
      expect(slot(3).getAttribute('data-preset-kind')).toBe('add');
      expect(document.activeElement).toBe(slot(1));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('focuses the new slot after a save from the bar when the update lands after the first frame', async () => {
    const ctx = await setup(2);
    try {
      expect(slot(3).getAttribute('data-preset-kind')).toBe('add');
      slot(3).focus();
      await act(async () => {
        await ctx.handle.services.actions.invoke('preset.saveCurrent', {
          screen: 'editor',
          source: 'toolbar',
        });
      });
      ctx.runFrame();
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(3).getAttribute('data-preset-kind')).toBe('filled');
      expect(document.activeElement).toBe(slot(3));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('falls back after at most 10 frames and leaves no frame running after unmount', async () => {
    const ctx = await setup(3);
    try {
      await removeVia(ctx, 3);
      for (let i = 0; i < 10; i += 1) ctx.runFrame();
      expect(ctx.frames.length).toBe(0); // gave up (today's fallback), no loop left behind
      ctx.flushPrefs();
      ctx.drain();
      await removeVia(ctx, 1);
      expect(ctx.frames.length).toBeGreaterThan(0);
      cleanup();
      ctx.drain();
      expect(ctx.frames.length).toBe(0);
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('does not steal focus a user moved to another slot before a late frame fires (U1)', async () => {
    const ctx = await setup(3);
    try {
      await removeVia(ctx, 1);
      ctx.flushPrefs(); // DOM now shows the change, frames not yet run
      slot(3).focus();
      ctx.drain();
      expect(document.activeElement).toBe(slot(3));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('gives a second request inside the wait window a fresh 10-frame budget (U2)', async () => {
    const ctx = await setup(3);
    try {
      await removeVia(ctx, 3);
      for (let i = 0; i < 8; i += 1) ctx.runFrame(); // first request has used 8 frames
      await removeVia(ctx, 2, false);
      for (let i = 0; i < 9; i += 1) ctx.runFrame(); // old shared counter would give up at frame 2
      expect(ctx.frames.length).toBe(1); // still waiting
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(2).getAttribute('data-preset-kind')).toBe('add');
      expect(document.activeElement).toBe(slot(2));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('drops the hand-off when focus moves away and back before the frames drain (U1)', async () => {
    const ctx = await setup(3);
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      await removeVia(ctx, 1);
      ctx.flushPrefs();
      slot(3).focus(); // away: cancels the hand-off for good
      slot(1).focus(); // back on the invoker slot
      focusSpy.mockClear();
      ctx.drain();
      expect(focusSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(slot(1));
    } finally {
      focusSpy.mockRestore();
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  const penButton = (): HTMLElement => {
    const el = document.querySelector<HTMLElement>('[role="toolbar"] [data-item-id="pen"]');
    if (!el) throw new Error('no pen button');
    return el;
  };

  it('hands focus to the replacement after a pointer-opened Remove with prior focus on slot 4 (R2-1)', async () => {
    const ctx = await setup(4);
    try {
      await removeVia(ctx, 1, true, slot(4)); // long-press on preset 1 while preset 4 had focus
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(4).getAttribute('data-preset-kind')).toBe('add');
      expect(slot(1).getAttribute('data-preset-kind')).toBe('filled');
      expect(document.activeElement).toBe(slot(1));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('hands focus to the add slot after a pointer-opened Remove of the last preset with prior focus on Pen (R2-1)', async () => {
    const ctx = await setup(3);
    try {
      await removeVia(ctx, 3, true, penButton());
      ctx.flushPrefs();
      ctx.drain();
      expect(slot(3).getAttribute('data-preset-kind')).toBe('add');
      expect(document.activeElement).toBe(slot(3));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });

  it('lets the menu focus return pass only once; a later move elsewhere still cancels (R2-1)', async () => {
    const ctx = await setup(4);
    try {
      await removeVia(ctx, 1, true, slot(4));
      expect(document.activeElement).toBe(slot(4)); // the menu's single return
      expect(ctx.frames.length).toBe(1); // hand-off survived it
      ctx.flushPrefs();
      slot(2).focus(); // a second move: cancels
      expect(ctx.frames.length).toBe(0);
      ctx.drain();
      expect(document.activeElement).toBe(slot(2));
    } finally {
      ctx.rafSpy.mockRestore();
      ctx.cancelSpy.mockRestore();
    }
  });
});

// region C6
describe('C6 line style in presets (item 10)', () => {
  it('names the line style in the accessible label and the More detail, and leaves solid presets as before', () => {
    expect(
      buildPresetAriaLabel(
        makePreset(1, { tool: TOOL.fineliner, color: '#191820FF', width: 2, lineStyle: 'dashed' }),
        1,
      ),
    ).toBe('Preset 1: Fineliner, Dashed, Obsidian, 2.0 points');
    expect(
      buildPresetAriaLabel(
        makePreset(2, {
          name: 'Margins',
          tool: TOOL.ballpoint,
          color: '#1D5EC4FF',
          width: 1.5,
          lineStyle: 'dotted',
        }),
        2,
      ),
    ).toBe('Margins: Ballpoint, Dotted, Cobalt Blue, 1.5 points');
    expect(
      buildPresetAriaLabel(
        makePreset(3, { tool: TOOL.ballpoint, color: '#191820FF', width: 1.5 }),
        3,
      ),
    ).toBe('Preset 3: Ballpoint, Obsidian, 1.5 points');

    expect(
      buildPresetMoreDetail(makePreset(1, { tool: TOOL.fineliner, width: 2, lineStyle: 'dashed' })),
    ).toBe('Fineliner · Dashed · 2.0');
    expect(
      buildPresetMoreDetail(
        makePreset(2, { tool: TOOL.ballpoint, width: 1.5, lineStyle: 'dotted' }),
      ),
    ).toBe('Ballpoint · Dotted · 1.5');
    expect(buildPresetMoreDetail(makePreset(3, { tool: TOOL.ballpoint, width: 1.5 }))).toBe(
      'Ballpoint · 1.5',
    );
  });

  it('tells presets apart by line style, with an absent style equal to solid', () => {
    const solid = makePreset(1, { tool: TOOL.fineliner, width: 2 });
    const dashed = makePreset(2, { tool: TOOL.fineliner, width: 2, lineStyle: 'dashed' });
    const dotted = makePreset(3, { tool: TOOL.fineliner, width: 2, lineStyle: 'dotted' });

    expect(presetsEqual(solid, dashed)).toBe(false);
    expect(presetsEqual(dashed, solid)).toBe(false);
    expect(presetsEqual(dashed, dotted)).toBe(false);
    expect(presetsEqual(dotted, { ...dotted })).toBe(true);
    expect(presetsEqual(solid, { ...solid, lineStyle: undefined })).toBe(true);

    expect(findDuplicatePresetIndex([solid, dashed], { ...dotted })).toBe(-1);
    expect(findDuplicatePresetIndex([solid, dashed], { ...dashed })).toBe(1);
    expect(findDuplicatePresetIndex([dashed, solid], { ...solid })).toBe(1);
  });

  it('marks the ink bar of a dashed or dotted preset with its pattern and leaves a solid one plain', () => {
    const actions = createActionRegistry();
    for (let n = 1; n <= 3; n++) {
      actions.register({
        id: `preset.apply:${String(n)}`,
        group: 'presets',
        title: `Apply preset ${String(n)}`,
        enabled: () => true,
        run: () => undefined,
      });
    }
    const presets = [
      makePreset(1, { tool: TOOL.fineliner, lineStyle: 'dashed' }),
      makePreset(2, { tool: TOOL.ballpoint, lineStyle: 'dotted' }),
      makePreset(3, { tool: TOOL.ballpoint }),
    ];
    const { items } = toolbarItems(actions, {
      mounted: true,
      toolSettings: {
        activeId: 'ballpoint',
        previousId: null,
        penType: 'ballpoint',
        styles: {},
        presets,
        customColors: [],
      },
    });
    const filled = items.filter((item) => item.presetKind === 'filled');

    expect(filled.map((item) => item.inkLineStyle)).toEqual(['dashed', 'dotted', undefined]);
    expect(filled.map((item) => 'inkLineStyle' in item)).toEqual([true, true, false]);

    render(
      <ToolbarCapsule
        entries={filled.map((item) => ({ kind: 'item' as const, item }))}
        onActivate={() => undefined}
        label="Writing tools"
      />,
    );
    const bars = filled.map((item) =>
      screen.getByRole('button', { name: item.label }).querySelector('[class*="presetInkBar"]'),
    );
    expect(bars.every((bar) => bar !== null)).toBe(true);
    expect(bars.map((bar) => bar?.getAttribute('data-line-style') ?? null)).toEqual([
      'dashed',
      'dotted',
      null,
    ]);
  });
});
// endregion C6
