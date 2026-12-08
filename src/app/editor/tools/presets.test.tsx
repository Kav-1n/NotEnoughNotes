/**
 * Unit tests for U2 preset slot model, accessible label builder, duplicate detection,
 * `preset.saveCurrent` action, and ToolbarCapsule filled/add slot rendering.
 */
import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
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
  presetColorName,
  presetIcon,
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
      installed.settings.setPenType('fountain');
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
      installed.settings.setPenType('ballpoint');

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
    handle.services.prefs.accessor.setPreset('c-p1', {
      tool: TOOL.fountain,
      color: '#7151B8FF',
      width: 2.5,
      stabiliser: 35,
    });

    function SettingsAndMoreHarness(): JSX.Element {
      const [toolSettings, setToolSettings] = useState(() => installed.settings.snapshot());
      useEffect(() => {
        const onChange = (): void => {
          setToolSettings(installed.settings.snapshot());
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
              showTitle={false}
              title=""
              zoomPercent={100}
              onZoomOut={() => undefined}
              onZoomIn={() => undefined}
              onZoomReset={() => undefined}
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
      installed.destroy();
      await handle.dispose();
    }
  });
});
