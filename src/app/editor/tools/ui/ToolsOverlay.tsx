/**
 * B3 `editor.overlay` slot fills (`b3.toolsUi` and `b3.radial`; B3 items 10–15).
 *
 * - `ToolsUiOverlay` (`b3.toolsUi`): registers UI actions (`tool.options`, `palette.colors`,
 *   `view.focusToggle`, `toolbar.dockOptions`), wires the >20-item Clear Page Dialog confirm,
 *   dismisses popovers on pen-down in the same frame, handles pipette color picking via
 *   `HitTestApi`, and renders ToolOptionsPopover, DockPopover, Preset ContextMenu & Dialogs.
 * - `RadialOverlay` (`b3.radial`): registers `palette.radial` and renders `RadialQuickMenu`.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type JSX,
} from 'react';
import {
  DEFAULT_RADIAL_SLOTS,
  DEFAULT_TOOL_LOCKS,
  getToolsRuntime,
  parseToolbarPrefs,
  type PenToolId,
  type ToolbarDock,
} from '@/engine/tools';
import { isTransientToolId } from '@/engine/tools/toolsState';
import type { Engine } from '@/engine';
import { useViewportSize, type WidthClass } from '@/app/layout';
import { useServices } from '@/app/services';
import { showToast } from '@/app/status';
import { useAnnounce } from '@/ui/a11y';
import {
  computePopoverPosition,
  ContextMenu,
  Dialog,
  getOverlayStack,
  type AnchorRect,
  type WritingHand,
} from '@/ui/overlays';
import { Button, TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { barPresetCapacity, findDuplicatePresetIndex } from '../presets';
import { toolsUiStore, useToolsUiStore } from '../store';
import { DockPopover, type PuckCornerSetting } from './DockPopover';
import { RadialQuickMenu } from './RadialQuickMenu';
import { ToolOptionsPopover, buildPresetValueFromCurrent } from './ToolOptionsPopover';
import styles from './ToolsUi.module.css';

// src: B3 choice (pipette hit tolerance in page pt)
const PIPETTE_HIT_TOLERANCE_PT = 12;

export interface EditorOverlayProps {
  readonly engine: Engine;
  readonly notebookId: string;
  readonly widthClass: WidthClass;
  readonly hand: WritingHand;
}

function pointToAnchor(
  pt: { readonly x: number; readonly y: number } | undefined,
): AnchorRect | null {
  if (!pt) return null;
  return {
    left: pt.x - 22,
    top: pt.y - 22,
    right: pt.x + 22,
    bottom: pt.y + 22,
    width: 44,
    height: 44,
  };
}

/** Max animation frames to wait for the DOM to show a preset change before the fallback focus. */
const PRESET_FOCUS_MAX_FRAMES = 10;

interface PendingPresetFocus {
  readonly kind: 'save' | 'remove';
  /** One-based slot of the new preset (save) or zero-based index of the removed one (remove). */
  readonly slot: number;
  /** `presetDomSignature()` taken before the prefs change; the hand-off waits until it differs. */
  readonly before: string;
}

/** What the toolbar currently shows for filled preset slots (their accessible names, in order). */
function presetDomSignature(): string {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="toolbar"] [data-preset-kind="filled"], [role="toolbar"] [data-preset-kind="add"]',
    ),
  )
    .map(
      (el) => `${el.getAttribute('data-preset-kind') ?? ''}:${el.getAttribute('aria-label') ?? ''}`,
    )
    .join('|');
}

function applyPresetSaveFocus(newOneBasedIndex: number): void {
  const newSlot = document.querySelector<HTMLElement>(
    `[role="toolbar"] [data-item-id="preset${String(newOneBasedIndex)}"][data-preset-kind="filled"]`,
  );
  if (newSlot && !newSlot.hasAttribute('disabled')) {
    newSlot.focus();
    return;
  }
  const roving = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="toolbar"] [data-roving-item]:not([disabled]):not([aria-disabled="true"])',
    ),
  );
  const prevPreset =
    newOneBasedIndex > 1
      ? document.querySelector<HTMLElement>(
          `[role="toolbar"] [data-item-id="preset${String(newOneBasedIndex - 1)}"]`,
        )
      : null;
  if (prevPreset && !prevPreset.hasAttribute('disabled')) {
    prevPreset.focus();
    return;
  }
  const penBtn = document.querySelector<HTMLElement>('[role="toolbar"] [data-item-id="pen"]');
  (penBtn ?? roving[0])?.focus();
}

function applyPresetRemoveFocus(removedSlotIndex: number): void {
  const replacement = document.querySelector<HTMLElement>(
    `[role="toolbar"] [data-item-id="preset${String(removedSlotIndex + 1)}"][data-preset-kind="filled"]`,
  );
  if (replacement && !replacement.hasAttribute('disabled')) {
    replacement.focus();
    return;
  }
  const addSlot = document.querySelector<HTMLElement>(
    '[role="toolbar"] [data-preset-kind="add"]:not([disabled])',
  );
  if (addSlot) {
    addSlot.focus();
    return;
  }
  const penBtn = document.querySelector<HTMLElement>('[role="toolbar"] [data-item-id="pen"]');
  penBtn?.focus();
}

export function ToolsUiOverlay({ engine, widthClass, hand }: EditorOverlayProps): JSX.Element {
  const services = useServices();
  const announce = useAnnounce();
  const [, refresh] = useReducer((v: number) => v + 1, 0);
  const popover = useToolsUiStore((s) => s.popover);
  const presetMenu = useToolsUiStore((s) => s.presetMenu);
  const toolMenu = useToolsUiStore((s) => s.toolMenu);
  const pipetteActive = useToolsUiStore((s) => s.pipetteActive);
  const clearConfirm = useToolsUiStore((s) => s.clearConfirm);
  const [renamingPresetId, setRenamingPresetId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const toolMenuRef = useRef<HTMLDivElement>(null);
  const [toolMenuSize, setToolMenuSize] = useState<{ readonly w: number; readonly h: number }>({
    w: 256,
    h: 102,
  });

  useLayoutEffect(() => {
    if (toolMenu === null) return;
    const el = toolMenuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setToolMenuSize((prev) =>
        Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
          ? prev
          : { w: rect.width, h: rect.height },
      );
    }
  }, [toolMenu]);

  // Keyboard hand-off after a preset save/remove (U2 ruling 3). The request waits (at most
  // PRESET_FOCUS_MAX_FRAMES frames) until the toolbar DOM differs from what it showed before the
  // change, then focuses, so the query never sees the stale toolbar that React is about to replace
  // and the context menu's own focus return cannot win.
  const pendingFocusRef = useRef<PendingPresetFocus | null>(null);
  const focusFrameRef = useRef<number | null>(null);
  const framesRef = useRef(0);
  const disarmRef = useRef<(() => void) | null>(null);

  /** Drops the pending hand-off: frame cancelled, request cleared, focusin listener removed. */
  const cancelPresetFocus = useCallback((): void => {
    pendingFocusRef.current = null;
    if (focusFrameRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(focusFrameRef.current);
    }
    focusFrameRef.current = null;
    disarmRef.current?.();
    disarmRef.current = null;
  }, []);

  useLayoutEffect(() => cancelPresetFocus, [cancelPresetFocus]);

  const requestPresetFocus = useCallback(
    (request: PendingPresetFocus): void => {
      cancelPresetFocus();
      const runNow = (): void => {
        if (request.kind === 'save') applyPresetSaveFocus(request.slot);
        else applyPresetRemoveFocus(request.slot);
      };
      if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
        runNow();
        return;
      }
      // Focus the hand-off may expect to find: the page itself, the closing menu, and the exact
      // invoker element (the slot the menu returns focus to, or the add slot a bar save started
      // from). Focus anywhere else means the user or a test moved on: never steal it back.
      const invokers = new Set<Element>();
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('[role="menu"]') === null) {
        invokers.add(active);
      }
      if (request.kind === 'remove') {
        const slotEl = document.querySelector(
          `[role="toolbar"] [data-item-id="preset${String(request.slot + 1)}"]`,
        );
        if (slotEl) invokers.add(slotEl);
      }
      // The open menu returns focus once, to whatever OverlayHost recorded as its invoker: with a
      // pointer-opened menu (long-press, right-click) that is the previously focused element, not
      // the slot. Let that single return pass; every later move elsewhere still cancels.
      let menuReturnTo: Element | null =
        request.kind === 'remove' ? (getOverlayStack().at(-1)?.returnFocusTo ?? null) : null;
      const onFocusIn = (ev: FocusEvent): void => {
        const target = ev.target;
        if (!(target instanceof Element)) return;
        if (target === document.body || target === document.documentElement) return;
        if (target.closest('[role="menu"]') !== null) return;
        if (menuReturnTo !== null && target === menuReturnTo) {
          menuReturnTo = null;
          return;
        }
        if (invokers.has(target)) return;
        cancelPresetFocus();
      };
      document.addEventListener('focusin', onFocusIn, true);
      disarmRef.current = () => {
        document.removeEventListener('focusin', onFocusIn, true);
      };
      pendingFocusRef.current = request;
      framesRef.current = 0;
      const tick = (): void => {
        focusFrameRef.current = null;
        const pending = pendingFocusRef.current;
        if (pending === null) return;
        framesRef.current += 1;
        const settled = presetDomSignature() !== pending.before;
        if (!settled && framesRef.current < PRESET_FOCUS_MAX_FRAMES) {
          focusFrameRef.current = window.requestAnimationFrame(tick);
          return;
        }
        // Settle first, so our own focus() below cannot trip the listener.
        cancelPresetFocus();
        if (pending.kind === 'save') applyPresetSaveFocus(pending.slot);
        else applyPresetRemoveFocus(pending.slot);
      };
      focusFrameRef.current = window.requestAnimationFrame(tick);
    },
    [cancelPresetFocus],
  );

  const saveCurrentPreset = useCallback(
    (fromBar: boolean): void => {
      if (engine.getSnapshot('status').readOnly) return;
      const curSnapshot = engine.getSnapshot('toolSettings');
      const active = engine.getSnapshot('tool').activeId ?? 'ballpoint';
      const val = buildPresetValueFromCurrent(curSnapshot, active);
      const existingPresets = curSnapshot.presets ?? [];
      const dock = parseToolbarPrefs(services.prefs.accessor.get('toolbar')).dock;
      const vw = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 768;
      const capacity = barPresetCapacity(vw, vh, dock);

      const dupIdx = findDuplicatePresetIndex(existingPresets, val);
      if (dupIdx !== -1) {
        const dup = existingPresets[dupIdx];
        const n = dupIdx + 1;
        if (dupIdx < capacity) {
          if (dup) toolsUiStore.flashPresetFeedback(dup.id, 'highlight');
          announce(t('toolOptions.presetDuplicateAnnounce', { n }));
        } else {
          showToast({ key: 'toolOptions.presetDuplicateAnnounce', params: { n } });
        }
        return;
      }

      const newId = services.ids.newId();
      const newIdx = existingPresets.length;
      const nextNum = newIdx + 1;
      const domBefore = presetDomSignature();
      services.prefs.accessor.setPreset(newId, val);
      if (fromBar) {
        requestPresetFocus({ kind: 'save', slot: nextNum, before: domBefore });
      }
      if (newIdx < capacity) {
        toolsUiStore.flashPresetFeedback(newId, 'enter');
        announce(t('toolOptions.presetSavedAnnounce', { n: nextNum }));
      } else {
        showToast({ key: 'toolOptions.presetSavedAnnounce', params: { n: nextNum } });
      }
    },
    [announce, engine, requestPresetFocus, services],
  );

  // Reset ephemeral Focus Mode & popovers when mounting a notebook editor.
  useEffect(() => {
    toolsUiStore.reset();
    return () => {
      toolsUiStore.reset();
    };
  }, [engine]);

  // Subscribe to engine toolSettings, prefs, and device puckCorner.
  useEffect(() => {
    const unsubSettings = engine.subscribe('toolSettings', refresh);
    const unsubTool = engine.subscribe('tool', refresh);
    const unsubPrefs = services.prefs.accessor.observe(refresh);
    const unsubPuck = services.device.subscribe('toolbar.puckCorner', refresh);
    return () => {
      unsubSettings();
      unsubTool();
      unsubPrefs();
      unsubPuck();
    };
  }, [engine, services]);

  // Wire UI actions and >20-item clear confirmation.
  useEffect(() => {
    const runtime = getToolsRuntime(services.actions);
    runtime?.setClearPageConfirm((count) => toolsUiStore.requestClearConfirm(count));

    const activeNotTransient = (): boolean =>
      !isTransientToolId(engine.getSnapshot('tool').activeId ?? 'ballpoint');

    const cleanups = [
      services.actions.register({
        id: 'tool.options',
        group: 'tools',
        title: t('editor.toolOptions'),
        enabled: activeNotTransient,
        run: (ctx) => {
          const active = engine.getSnapshot('tool').activeId ?? 'ballpoint';
          toolsUiStore.openToolPopover(active, pointToAnchor(ctx.point), false);
        },
      }),
      services.actions.register({
        id: 'palette.colors',
        group: 'tools',
        title: t('editor.colorPalette'),
        icon: 'palette',
        enabled: activeNotTransient,
        run: (ctx) => {
          const active = engine.getSnapshot('tool').activeId ?? 'ballpoint';
          toolsUiStore.openToolPopover(active, pointToAnchor(ctx.point), true);
        },
      }),
      services.actions.register({
        id: 'view.focusToggle',
        group: 'view',
        title: t('editor.focusMode'),
        icon: 'focus-mode',
        inEditable: true,
        shortcuts: [{ key: '.', mod: true }],
        enabled: () => true,
        checked: () => toolsUiStore.getSnapshot().focusMode,
        run: () => {
          toolsUiStore.toggleFocus();
          services.actions.changed();
        },
      }),
      services.actions.register({
        id: 'toolbar.dockOptions',
        group: 'view',
        title: t('editor.dockToolbar'),
        icon: 'dock',
        enabled: () => true,
        run: (ctx) => {
          toolsUiStore.openDockPopover(pointToAnchor(ctx.point));
        },
      }),
    ];

    return () => {
      runtime?.setClearPageConfirm(null);
      for (const cleanup of cleanups.reverse()) cleanup();
    };
  }, [engine, services]);

  const isHighlighter = engine.getSnapshot('tool').activeId === 'highlighter';

  // Register preset.saveCurrent separately so toggling highlighter invalidates actions.list()
  // immediately while the getter keeps action.title synchronous before effects flush (Kavin, 2026-12-08).
  useEffect(() => {
    return services.actions.register({
      id: 'preset.saveCurrent',
      group: 'presets',
      get title(): string {
        return engine.getSnapshot('tool').activeId === 'highlighter'
          ? t('toolOptions.presetAddHighlighter')
          : t('toolOptions.presetAdd');
      },
      icon: 'plus',
      enabled: () => !engine.getSnapshot('status').readOnly,
      run: (ctx) => {
        const fromBar =
          ctx.source === 'toolbar' &&
          typeof document !== 'undefined' &&
          document.activeElement?.closest('[role="toolbar"]') !== null;
        saveCurrentPreset(fromBar);
      },
    });
  }, [engine, isHighlighter, saveCurrentPreset, services]);

  // Flush debounced tools.state on pagehide and visibilitychange to hidden (B3-fix nit 17).
  useEffect(() => {
    const flushState = (): void => {
      getToolsRuntime(services.actions)?.settings.flush();
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flushState();
    };
    window.addEventListener('pagehide', flushState);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushState);
      document.removeEventListener('visibilitychange', onVisibility);
      flushState();
    };
  }, [services]);

  // Zero-blocking ink rule: pen-down on canvas dismisses open popovers in the same frame;
  // also handles pipette tap via HitTestApi.
  useEffect(() => {
    const main = document.getElementById('nen-main');
    if (!main) return;
    const onPointerDown = (ev: PointerEvent): void => {
      if (toolsUiStore.getSnapshot().pipetteActive) {
        ev.preventDefault();
        ev.stopPropagation();
        const runtime = getToolsRuntime(services.actions);
        if (runtime) {
          const pageAt = runtime.env.pages.pageAt({ x: ev.clientX, y: ev.clientY });
          if (pageAt) {
            const ids = runtime.env.hit.strokesAt(
              pageAt.pageId,
              pageAt.at,
              PIPETTE_HIT_TOLERANCE_PT,
            );
            const topId = ids[0];
            if (topId) {
              const stroke = runtime.env.hit.stroke(pageAt.pageId, topId);
              if (stroke) {
                const active = engine.getSnapshot('tool').activeId ?? 'ballpoint';
                const target =
                  active === 'highlighter' ? 'highlighter' : runtime.settings.state.penType;
                runtime.settings.setStyle(target, { color: stroke.style.color });
              }
            }
          }
        }
        toolsUiStore.setPipetteActive(false);
        return;
      }
      toolsUiStore.dismissOnPenDown();
    };
    main.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      main.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [engine, services]);

  const snapshot = engine.getSnapshot('toolSettings');
  const runtime = getToolsRuntime(services.actions);
  const toolbarPrefs = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
  const puckCorner = services.device.get('toolbar.puckCorner');
  const gestures = services.prefs.accessor.get('gestures');
  const compact = widthClass === 'compact';

  const handleDockChange = (dock: ToolbarDock): void => {
    const current = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
    services.prefs.accessor.set('toolbar', { ...current, dock });
  };

  const handlePuckCornerChange = (corner: PuckCornerSetting): void => {
    void services.device.set('toolbar.puckCorner', corner).catch((err: unknown) => {
      console.error('[tools] failed to save puckCorner', err);
    });
  };

  const handleSavePreset = (): void => {
    saveCurrentPreset(false);
  };

  const handleReorderPreset = (id: string, newOrder: string): void => {
    const existing = (snapshot.presets ?? []).find((p) => p.id === id);
    if (!existing) return;
    services.prefs.accessor.setPreset(
      id,
      {
        tool: existing.tool,
        color: existing.color,
        width: existing.width,
        stabiliser: existing.stabiliser,
        ...(existing.nibAngle !== undefined ? { nibAngle: existing.nibAngle } : {}),
        // region C6
        ...(existing.lineStyle !== undefined ? { lineStyle: existing.lineStyle } : {}),
        // endregion C6
        ...(existing.name !== undefined ? { name: existing.name } : {}),
      },
      newOrder,
    );
  };

  const handleDeletePreset = (id: string): void => {
    services.prefs.accessor.deletePreset(id);
  };

  const handleUpdatePresetFromCurrent = (id: string): void => {
    const existing = (snapshot.presets ?? []).find((p) => p.id === id);
    if (!existing) return;
    const active = engine.getSnapshot('tool').activeId ?? 'ballpoint';
    const val = buildPresetValueFromCurrent(snapshot, active);
    services.prefs.accessor.setPreset(
      id,
      { ...val, ...(existing.name !== undefined ? { name: existing.name } : {}) },
      existing.order,
    );
  };

  const handleCommitRename = (): void => {
    if (!renamingPresetId) return;
    const existing = (snapshot.presets ?? []).find((p) => p.id === renamingPresetId);
    if (existing) {
      const trimmed = renameDraft.trim();
      services.prefs.accessor.setPreset(
        existing.id,
        {
          tool: existing.tool,
          color: existing.color,
          width: existing.width,
          stabiliser: existing.stabiliser,
          ...(existing.nibAngle !== undefined ? { nibAngle: existing.nibAngle } : {}),
          // region C6
          ...(existing.lineStyle !== undefined ? { lineStyle: existing.lineStyle } : {}),
          // endregion C6
          ...(trimmed.length > 0 ? { name: trimmed } : {}),
        },
        existing.order,
      );
    }
    setRenamingPresetId(null);
  };

  const clearPageAction = services.actions.get('page.clear');
  const canClearPage = clearPageAction?.enabled({ screen: 'editor', source: 'menu' }) ?? false;

  return (
    <>
      {popover?.kind === 'tool' && (
        <ToolOptionsPopover
          open
          onClose={() => {
            runtime?.settings.flush();
            toolsUiStore.closePopover();
          }}
          toolId={popover.toolId}
          anchorRect={popover.anchorRect}
          hand={hand}
          compact={compact}
          snapshot={snapshot}
          snapEnabled={gestures['snap.enabled']}
          onPenTypeChange={(penType: PenToolId) => {
            runtime?.settings.setPenType?.(penType);
            runtime?.selectTool(penType);
          }}
          onStyleChange={(tid, patch) => {
            runtime?.settings.setStyle(tid, patch);
          }}
          onEraserChange={(patch) => {
            runtime?.settings.setEraser?.(patch);
          }}
          onHighlighterStraightChange={(enabled) => {
            runtime?.settings.setHighlighterStraight?.(enabled);
          }}
          onShapeHoldSnapChange={(enabled) => {
            services.prefs.accessor.setGesture('snap.enabled', enabled);
          }}
          onShapeAngleLockChange={(enabled) => {
            runtime?.settings.setShapeAngleLock?.(enabled);
          }}
          // region C6
          onShapeAutoFillChange={(enabled) => {
            runtime?.settings.setShapeAutoFill?.(enabled);
          }}
          onLineStyleChange={(tid, lineStyle) => {
            runtime?.settings.setLineStyle?.(tid, lineStyle);
          }}
          // endregion C6
          onShapeLockChange={(locked) => {
            runtime?.settings.setToolLocked?.('shape', locked);
          }}
          onSavePreset={handleSavePreset}
          onReorderPreset={handleReorderPreset}
          onDeletePreset={handleDeletePreset}
          onAddCustomColor={(hex6) => {
            services.prefs.accessor.setPaletteColor(services.ids.newId(), { hex: hex6 });
          }}
          onDeleteCustomColor={(id) => {
            services.prefs.accessor.deletePaletteColor(id);
          }}
          onStartPipette={() => {
            toolsUiStore.setPipetteActive(true);
          }}
          onClearPage={() => {
            void services.actions.invoke('page.clear', { screen: 'editor', source: 'menu' });
          }}
          canClearPage={canClearPage}
        />
      )}

      {popover?.kind === 'dock' && (
        <DockPopover
          open
          onClose={() => {
            toolsUiStore.closePopover();
          }}
          anchorRect={popover.anchorRect}
          hand={hand}
          compact={compact}
          dock={toolbarPrefs.dock}
          onDockChange={handleDockChange}
          puckCorner={puckCorner}
          onPuckCornerChange={handlePuckCornerChange}
        />
      )}

      {presetMenu !== null && (
        <ContextMenu
          open
          onClose={() => {
            toolsUiStore.closePresetMenu();
          }}
          label={t('toolOptions.presetLabel', { n: presetMenu.slotIndex + 1 })}
          groups={[
            {
              id: 'preset-actions',
              items: [
                {
                  id: 'update',
                  label: t('toolOptions.presetUpdate'),
                  icon: 'refresh-cw',
                  onSelect: () => {
                    handleUpdatePresetFromCurrent(presetMenu.presetId);
                    toolsUiStore.closePresetMenu();
                  },
                },
                {
                  id: 'rename',
                  label: t('toolOptions.presetRename'),
                  icon: 'pencil',
                  onSelect: () => {
                    const existing = (snapshot.presets ?? []).find(
                      (p) => p.id === presetMenu.presetId,
                    );
                    setRenameDraft(existing?.name ?? '');
                    setRenamingPresetId(presetMenu.presetId);
                    toolsUiStore.closePresetMenu();
                  },
                },
                {
                  id: 'remove',
                  label: t('toolOptions.presetRemove'),
                  icon: 'trash',
                  danger: true,
                  onSelect: () => {
                    const removedIdx = presetMenu.slotIndex;
                    const domBefore = presetDomSignature();
                    handleDeletePreset(presetMenu.presetId);
                    toolsUiStore.closePresetMenu();
                    requestPresetFocus({ kind: 'remove', slot: removedIdx, before: domBefore });
                  },
                },
              ],
            },
          ]}
        />
      )}

      {toolMenu !== null &&
        (() => {
          const vw = window.innerWidth || 1024;
          const vh = window.innerHeight || 768;
          const m = 12;
          const { w, h } = toolMenuSize;
          const dock = toolbarPrefs.dock;
          const clamp = (v: number, hi: number): number => Math.max(m, Math.min(hi, v));
          const a = toolMenu.anchorRect;
          let left: number;
          let top: number;
          if ((dock === 'left' || dock === 'right') && vw >= 744) {
            left = clamp(dock === 'left' ? a.right + 8 : a.left - w - 8, vw - w - m);
            top = clamp(a.top, vh - h - m);
          } else {
            const pos = computePopoverPosition(a, hand, vw, vh, w, 'auto', h);
            const rawTop =
              pos.insetBlockEnd !== undefined
                ? vh - Number.parseFloat(String(pos.insetBlockEnd)) - h
                : Number.parseFloat(String(pos.insetBlockStart ?? a.bottom + 8));
            left = clamp(Number.parseFloat(String(pos.insetInlineStart ?? a.left)), vw - w - m);
            top = clamp(rawTop, vh - h - m);
          }
          const tid = toolMenu.toolId;
          const slotId = tid === 'shape' ? 'shapes' : tid;
          const returnFocusTo = document.querySelector<HTMLElement>(
            `[data-nen-toolbar="writing"] [data-item-id="${slotId}"]`,
          );
          const locked =
            runtime?.settings.isToolLocked?.(tid) ??
            snapshot.toolLocks?.[tid] ??
            DEFAULT_TOOL_LOCKS[tid];
          const labelKey =
            tid === 'eraser'
              ? 'editor.toolEraser'
              : tid === 'shape'
                ? 'editor.toolShapes'
                : tid === 'text'
                  ? 'editor.toolText'
                  : 'editor.elements';
          return (
            <div
              ref={toolMenuRef}
              style={{ position: 'fixed', left, top, zIndex: 'var(--z-popover)' }}
            >
              <ContextMenu
                open
                returnFocusTo={returnFocusTo}
                onClose={() => {
                  toolsUiStore.closeToolMenu();
                }}
                label={t(labelKey)}
                groups={[
                  {
                    id: 'tool-lock-actions',
                    items: [
                      {
                        id: 'toggle-lock',
                        label: t('editor.toggleToolLock'),
                        icon: 'pin',
                        checked: locked,
                        onSelect: () => {
                          void services.actions.invoke(
                            'tool.toggleLock',
                            { screen: 'editor', source: 'menu' },
                            { toolId: tid },
                          );
                        },
                      },
                      {
                        id: 'tool-options',
                        label: t('editor.toolOptions'),
                        icon: 'sliders-horizontal',
                        onSelect: () => {
                          runtime?.selectTool(tid);
                          toolsUiStore.openToolPopover(tid, a, false);
                        },
                      },
                    ],
                  },
                ]}
              />
            </div>
          );
        })()}

      {renamingPresetId !== null && (
        <Dialog
          open
          onClose={() => {
            setRenamingPresetId(null);
          }}
          onConfirm={handleCommitRename}
          title={t('toolOptions.presetRename')}
          confirmLabel={t('common.save')}
          body={
            <TextField
              label={t('toolOptions.presetRename')}
              value={renameDraft}
              onChange={(e) => {
                setRenameDraft(e.target.value);
              }}
            />
          }
        />
      )}

      {clearConfirm !== null && (
        <Dialog
          open
          destructive
          onClose={() => {
            toolsUiStore.resolveClearConfirm(false);
          }}
          onConfirm={() => {
            toolsUiStore.resolveClearConfirm(true);
          }}
          title={t('toolOptions.clearPageConfirmTitle')}
          body={t('toolOptions.clearPageConfirmBody')}
          confirmLabel={t('toolOptions.clearPage')}
        />
      )}

      {pipetteActive && (
        <div className={styles.pipetteBanner} role="status">
          <span>{t('toolOptions.pipette')}</span>
          <Button
            variant="ghost"
            onClick={() => {
              toolsUiStore.setPipetteActive(false);
            }}
          >
            {t('common.cancel')}
          </Button>
        </div>
      )}
    </>
  );
}

export function RadialOverlay({ engine }: EditorOverlayProps): JSX.Element {
  const services = useServices();
  const viewport = useViewportSize();
  const radial = useToolsUiStore((s) => s.radial);
  const [, refresh] = useReducer((v: number) => v + 1, 0);

  useEffect(() => {
    const unsubPrefs = services.prefs.accessor.observe(refresh);
    const unsubActions = services.actions.subscribe(refresh);
    const unsubTools = engine.subscribe('toolSettings', refresh);
    const unreg = services.actions.register({
      id: 'palette.radial',
      group: 'tools',
      title: t('editor.radialPalette'),
      icon: 'palette',
      shortcuts: [{ key: 'r' }],
      enabled: () => true,
      run: (ctx) => {
        // Ruling 8 (J10): read ctx.point for every source; fall back to viewport centre only when absent.
        const pt = ctx.point ?? {
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        };
        toolsUiStore.openRadial(pt);
      },
    });
    return () => {
      unreg();
      unsubPrefs();
      unsubActions();
      unsubTools();
    };
  }, [engine, services]);

  const toolbarPrefs = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
  const slots = toolbarPrefs.radialSlots ?? DEFAULT_RADIAL_SLOTS;

  return (
    <RadialQuickMenu
      open={radial !== null}
      onClose={() => {
        toolsUiStore.closeRadial();
      }}
      point={radial?.point ?? { x: viewport.width / 2, y: viewport.height / 2 }}
      viewport={viewport}
      slots={slots}
      actions={services.actions}
      penType={engine.getSnapshot('toolSettings').penType ?? 'ballpoint'}
    />
  );
}
