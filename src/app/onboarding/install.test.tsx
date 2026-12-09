// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '@/engine/core/engine';
import {
  BALLPOINT_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createHighlighter,
  createToolsExtension,
  ERASER_ID,
  FINELINER_ID,
  HIGHLIGHTER_ID,
} from '@/engine/tools';
import { notebookDocId, notebookOf, pageDocId } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import { createEngineDeviceSettings } from '../editor/deviceSettingsAdapter';
import { engineStrings } from '../editor/engineStrings';
import { createLaserTool, LASER_ID } from '../editor/present';
import {
  closeShortcutOverlay,
  openShortcutOverlay,
  resetShortcutOverlay,
  toggleShortcutOverlay,
} from '../keyboard/shortcutOverlayState';
import { getActiveToast, resetToasts } from '../status';
import { syncSettingsLink } from '../sync/extensions';
import { getOnboardingEngineContext } from './engineBridge';
import { installOnboarding, isEditableKeyTarget } from './install';
import { TIP_QUIET_MS } from './tips';

/**
 * Fakes only the timers a tip's quiet-window wait (T11c) uses, so `performance.now()` (the 250 ms tool-pick
 * window) and the engine keep real time.
 */
function fakeTipTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

async function mountRealEngine(handle: Awaited<ReturnType<typeof createTestServices>>) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    createRecordingContext() as unknown as CanvasRenderingContext2D,
  );
  const nbId = 'nb-install-test';
  const pgId = 'pg-install-test';
  const nbDoc = await handle.services.docStore.open(notebookDocId(nbId));
  notebookOf(nbDoc, handle.services.model).pages.create({ id: pgId }, 'local');
  await handle.services.docStore.open(pageDocId(pgId));

  handle.services.tools.register(BALLPOINT_ID, createBallpoint);
  handle.services.tools.register(HIGHLIGHTER_ID, createHighlighter);
  handle.services.tools.register(ERASER_ID, createEraser);
  handle.services.tools.register(FINELINER_ID, createFineliner);
  handle.services.tools.register(LASER_ID, createLaserTool);
  handle.services.extensions.register('b3.tools', createToolsExtension);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const engine = createEngine({
    notebookId: nbId,
    container,
    docs: handle.services.docStore,
    model: handle.services.model,
    prefs: handle.services.prefs.accessor,
    device: createEngineDeviceSettings(handle.services.device),
    bridge: handle.services.bridge,
    scheduler: handle.services.scheduler,
    ids: handle.services.ids,
    hlc: handle.services.hlc,
    clock: handle.services.clock,
    strings: engineStrings(t),
    tools: handle.services.tools,
    backgrounds: handle.services.backgrounds,
    items: handle.services.items,
    actions: handle.services.actions,
    strokeFilters: handle.services.strokeFilters,
    extensions: handle.services.extensions,
    announce: () => undefined,
  });
  await engine.mount();
  return engine;
}

describe('[ONB-2] installOnboarding tip wiring (Ruling 6), Sync link (Ruling 14), and editable target filter (Ruling 17)', () => {
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    resetToasts();
    resetShortcutOverlay();
  });

  it('Ruling 6: three toolbar Undo taps show tipUndo once; listeners clean up on dispose', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    const dispose = installOnboarding(handle.services, { navigate }, window);

    const undoBtn = document.createElement('button');
    undoBtn.setAttribute('data-item-id', 'undo');
    document.body.appendChild(undoBtn);
    fakeTipTimers();

    try {
      undoBtn.click();
      undoBtn.click();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()).toBeNull();

      // T11c: the tip waits for the quiet window before it shows.
      undoBtn.click();
      expect(getActiveToast()).toBeNull();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()?.message).toBe(t('onboarding.tipUndo'));
      expect(handle.services.device.get('tips.shown')).toContain('tipUndo');
    } finally {
      vi.useRealTimers();
      dispose();
      await handle.dispose();
    }
  });

  it('Ruling 6: toolbar tool picks A-B-A-B show tipPreviousTool, three distinct picks show tipRadial, and auto-return or transient laser counts nothing', async () => {
    // Part 1: A-B-A-B triggers tipPreviousTool
    const handle1 = await createTestServices();
    const dispose1 = installOnboarding(handle1.services, { navigate: vi.fn() }, window);
    const engine1 = await mountRealEngine(handle1);

    const penBtn = document.createElement('button');
    penBtn.setAttribute('data-item-id', 'pen');
    const hlBtn = document.createElement('button');
    hlBtn.setAttribute('data-item-id', 'highlighter');
    document.body.append(penBtn, hlBtn);

    const ctx = { screen: 'editor' as const, source: 'toolbar' as const };
    fakeTipTimers();
    try {
      // Transient laser tool never counts
      hlBtn.click();
      getOnboardingEngineContext(engine1)?.tools.select(LASER_ID);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()).toBeNull();

      // Programmatic auto-return (no toolbar click) never counts
      await handle1.services.actions.invoke('tool.select:eraser', ctx);
      await handle1.services.actions.invoke('tool.select:ballpoint', ctx);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()).toBeNull();

      // Real user A-B-A-B toolbar picks
      hlBtn.click();
      await handle1.services.actions.invoke('tool.select:highlighter', ctx);
      penBtn.click();
      await handle1.services.actions.invoke('tool.select:ballpoint', ctx);
      hlBtn.click();
      await handle1.services.actions.invoke('tool.select:highlighter', ctx);
      penBtn.click();
      await handle1.services.actions.invoke('tool.select:ballpoint', ctx);

      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()?.message).toBe(t('onboarding.tipPreviousTool'));
    } finally {
      vi.useRealTimers();
      await engine1.destroy();
      dispose1();
      await handle1.dispose();
    }

    // Clear toasts for Part 2
    resetToasts();

    // Part 2: 3 distinct picks trigger tipRadial
    const handle2 = await createTestServices();
    const dispose2 = installOnboarding(handle2.services, { navigate: vi.fn() }, window);
    const engine2 = await mountRealEngine(handle2);

    const toolBtn = document.createElement('button');
    toolBtn.setAttribute('data-item-id', 'tool');
    document.body.appendChild(toolBtn);
    fakeTipTimers();

    try {
      toolBtn.click();
      await handle2.services.actions.invoke('tool.select:highlighter', ctx);
      toolBtn.click();
      await handle2.services.actions.invoke('tool.select:eraser', ctx);
      toolBtn.click();
      await handle2.services.actions.invoke('tool.select:fineliner', ctx);

      expect(getActiveToast()).toBeNull();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()?.message).toBe(t('onboarding.tipRadial'));
    } finally {
      vi.useRealTimers();
      await engine2.destroy();
      dispose2();
      await handle2.dispose();
    }
  });

  it('Ruling 14 & Ruling 17: Sync link opens #/settings/sync before Settings mounts; editable keydown is ignored', async () => {
    const handle = await createTestServices();
    const navigate = vi.fn();
    const dispose = installOnboarding(handle.services, { navigate }, window);
    fakeTipTimers();

    try {
      // Ruling 14: syncSettingsLink works before SettingsScreen ever mounts
      const openSync = syncSettingsLink.get();
      expect(openSync).not.toBeNull();
      await openSync?.();
      expect(navigate).toHaveBeenCalledWith({ kind: 'settings', section: 'sync' });

      // Ruling 17: keydown from an editable <input> is ignored
      const input = document.createElement('input');
      document.body.appendChild(input);
      expect(isEditableKeyTarget(input)).toBe(true);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()).toBeNull();
      expect(handle.services.device.get('tips.shown')).toEqual([]);
    } finally {
      vi.useRealTimers();
      dispose();
      await handle.dispose();
    }
  });

  it('T11c: opening Gestures & shortcuts drops the queued shortcuts tip with no toast, and the session tip stays free', async () => {
    const handle = await createTestServices();
    const dispose = installOnboarding(handle.services, { navigate: vi.fn() }, window);

    const undoBtn = document.createElement('button');
    undoBtn.setAttribute('data-item-id', 'undo');
    document.body.appendChild(undoBtn);
    fakeTipTimers();

    try {
      // The first hardware keypress queues the shortcuts tip; the overlay opens inside the quiet window (⌘/).
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
      toggleShortcutOverlay();
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS * 2);
      expect(getActiveToast()).toBeNull();

      closeShortcutOverlay();
      undoBtn.click();
      undoBtn.click();
      undoBtn.click();
      await vi.advanceTimersByTimeAsync(TIP_QUIET_MS);
      expect(getActiveToast()?.message).toBe(t('onboarding.tipUndo'));
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts', 'tipUndo']);
    } finally {
      vi.useRealTimers();
      dispose();
      await handle.dispose();
    }
  });

  it('T11c: an overlay already open when onboarding installs counts, and nothing is recorded after dispose', async () => {
    const handle = await createTestServices();
    openShortcutOverlay('touch');
    let dispose: (() => void) | null = installOnboarding(
      handle.services,
      { navigate: vi.fn() },
      window,
    );

    try {
      expect(handle.services.device.get('tips.shown')).toEqual(['tipShortcuts']);

      closeShortcutOverlay();
      dispose();
      dispose = null;
      await handle.services.device.set('tips.shown', []);
      openShortcutOverlay();
      expect(handle.services.device.get('tips.shown')).toEqual([]);
      expect(getActiveToast()).toBeNull();
    } finally {
      dispose?.();
      await handle.dispose();
    }
  });
});
