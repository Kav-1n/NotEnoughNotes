/**
 * Adaptive Elements picker (B3e §4–§6):
 * - Renders inside U1 `Popover` at `medium+` (>= 507 pt, 3-column grid) and U1 bottom `Sheet` at
 *   `compact` (320–506 pt, 2-column grid).
 * - Supports 1-tap/keyboard stamp, drag-to-canvas stamp, inline rename, Move earlier/later (WCAG
 *   2.5.7), Delete (never touches already-stamped page strokes), and Original / Active color mode.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { SIZE_PX } from '@/design/tokens';
import type { Engine } from '@/engine';
import type { ActionContext } from '@/engine/actions/types';
import type { PaperMode } from '@/ink';
import { orderBetween, ordersBetween, pageDocId, type ElementRecord } from '@/model';
import type { WidthClass } from '@/app/layout';
import { useServices } from '@/app/services/context';
import {
  ContextMenu,
  EmptyState,
  Popover,
  type AnchorRect,
  type ContextMenuItem,
  type WritingHand,
} from '@/ui/overlays';
import { Button, IconButton, SegmentedControl } from '@/ui/primitives';
import { ELEMENT_DRAG_MIME } from './extension';
import styles from './ElementsPopover.module.css';
import {
  closeElementsPopover,
  dismissSaveToast,
  setElementsColorMode,
  setElementsDraggingId,
  setElementsRenamingId,
  useElementsUiState,
  type ElementColorMode,
} from './store';
import { elementsText, showElementsToast } from './strings';
import { renderElementThumbnailCanvas } from './thumbnail';

/** Time after the arming pointer's `pointerup` before an unclaimed click suppressor clears (T11a fix round 1, issue 4). */
const CLICK_SUPPRESS_AFTER_UP_MS = 1_000;

interface CardMenuAnchor {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

function computeCardMenuPosition(
  anchor: CardMenuAnchor,
  menuSize: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  margin = SIZE_PX.edgeBand,
): { readonly left: number; readonly top: number } {
  const gap = 4;
  const maxLeft = Math.max(margin, viewport.width - margin - menuSize.width);
  const left = Math.max(margin, Math.min(maxLeft, anchor.left));
  const belowTop = anchor.bottom + gap;
  const maxTop = Math.max(margin, viewport.height - margin - menuSize.height);
  let top: number;
  if (belowTop + menuSize.height <= viewport.height - margin) {
    top = Math.max(margin, belowTop);
  } else {
    const aboveTop = anchor.top - gap - menuSize.height;
    if (aboveTop >= margin) {
      top = aboveTop;
    } else {
      top = Math.max(margin, Math.min(maxTop, belowTop));
    }
  }
  return { left, top };
}

const POPOVER_CTX: ActionContext = { screen: 'editor', source: 'palette' };

export interface ElementsPopoverProps {
  readonly engine: Engine;
  readonly widthClass: WidthClass;
  readonly hand: WritingHand;
}

function readThemeMode(): PaperMode {
  if (typeof document === 'undefined') {
    return 'light';
  }
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'dark' || attr === 'light') {
    return attr;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function useThemeMode(): PaperMode {
  const [mode, setMode] = useState<PaperMode>(readThemeMode);
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return;
    }
    const update = (): void => {
      setMode(readThemeMode());
    };
    const obs = new MutationObserver(update);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    mq?.addEventListener('change', update);
    return () => {
      obs.disconnect();
      mq?.removeEventListener('change', update);
    };
  }, []);
  return mode;
}

function ElementThumb({
  element,
  mode,
  colorOverride,
}: {
  readonly element: ElementRecord;
  readonly mode: PaperMode;
  readonly colorOverride: string | null;
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const dest = canvasRef.current;
    if (dest === null) return;
    const widthPx = 144;
    const heightPx = 108;
    const offscreen = renderElementThumbnailCanvas(element, widthPx, heightPx, mode, colorOverride);
    if (offscreen === null) return;
    dest.width = widthPx;
    dest.height = heightPx;
    const ctx = dest.getContext('2d');
    if (ctx === null) return;
    ctx.clearRect(0, 0, widthPx, heightPx);
    ctx.drawImage(offscreen, 0, 0);
  }, [element, mode, colorOverride]);

  return (
    <div className={styles.thumbWrap} aria-hidden="true">
      <canvas ref={canvasRef} className={styles.thumbCanvas} />
    </div>
  );
}

export function ElementsPopover({
  engine,
  widthClass,
  hand,
}: ElementsPopoverProps): JSX.Element | null {
  const services = useServices();
  const ui = useElementsUiState();
  const compact = widthClass === 'compact';

  const selection = useSyncExternalStore(
    (cb) => engine.subscribe('selection', cb),
    () => engine.getSnapshot('selection'),
    () => engine.getSnapshot('selection'),
  );
  const status = useSyncExternalStore(
    (cb) => engine.subscribe('status', cb),
    () => engine.getSnapshot('status'),
    () => engine.getSnapshot('status'),
  );
  const pageSnap = useSyncExternalStore(
    (cb) => engine.subscribe('page', cb),
    () => engine.getSnapshot('page'),
    () => engine.getSnapshot('page'),
  );
  const toolSettings = useSyncExternalStore(
    (cb) => engine.subscribe('toolSettings', cb),
    () => engine.getSnapshot('toolSettings'),
    () => engine.getSnapshot('toolSettings'),
  );

  const [elements, setElements] = useState<readonly ElementRecord[]>(() =>
    services.library.accessor.elements.list(),
  );
  const [menuState, setMenuState] = useState<{
    readonly id: string;
    readonly anchor: CardMenuAnchor;
    readonly left: number;
    readonly top: number;
    readonly portalTarget: HTMLElement | null;
    readonly triggerEl: HTMLElement | null;
  } | null>(null);
  const menuFloatRef = useRef<HTMLDivElement>(null);
  const [draftName, setDraftName] = useState('');
  const [prevRenamingId, setPrevRenamingId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameHandledRef = useRef(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const themeMode = useThemeMode();

  if (prevRenamingId !== ui.renamingId) {
    setPrevRenamingId(ui.renamingId);
    if (ui.renamingId !== null) {
      const target = elements.find((e) => e.id === ui.renamingId);
      if (target !== undefined) {
        setDraftName(target.name);
      }
    }
  }

  useEffect(() => {
    return services.library.accessor.observe((change) => {
      if (
        change.elements.added.length > 0 ||
        change.elements.updated.length > 0 ||
        change.elements.removed.length > 0
      ) {
        setElements(services.library.accessor.elements.list());
      }
    });
  }, [services.library.accessor]);

  // Focus inline rename input when renamingId activates (e.g. from E3 toast Rename action or card menu).
  // RC4-1: dismiss pending B3e save toasts so they don't cover the field at 320 pt, and scroll the field into view.
  useEffect(() => {
    if (!ui.open || ui.renamingId === null) {
      return;
    }
    renameHandledRef.current = false;
    for (const el of services.library.accessor.elements.list()) {
      dismissSaveToast(el.id);
    }
    dismissSaveToast(ui.renamingId);
    const raf = requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (input === null) return;
      input.focus();
      input.select();
      if (typeof input.scrollIntoView === 'function') {
        input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [ui.open, ui.renamingId, services.library.accessor]);

  // RC4-3: claim Escape in the app keymap while the inline rename field is open so Escape cancels
  // only the rename instead of closing the whole popover or Sheet.
  useEffect(() => {
    if (!ui.open || ui.renamingId === null) return;
    return services.keymap.registerEscapeOwner(() => true);
  }, [ui.open, ui.renamingId, services.keymap]);

  const dragBackdropRef = useRef<HTMLElement | null>(null);

  const restoreDragBackdrop = (): void => {
    if (dragBackdropRef.current !== null) {
      dragBackdropRef.current.style.pointerEvents = '';
      dragBackdropRef.current = null;
    }
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-elements-dragging');
    }
  };

  useEffect(() => {
    return () => {
      restoreDragBackdrop();
    };
  }, []);

  // RC4-2: dismiss the transient card menu on viewport resize/rotation or Popover <-> Sheet switch
  // so it never stays off-screen, detached from its trigger, or behind a newly mounted Sheet scrim.
  const [prevCompact, setPrevCompact] = useState(compact);
  if (prevCompact !== compact) {
    setPrevCompact(compact);
    if (menuState !== null) {
      setMenuState(null);
    }
  }
  useEffect(() => {
    if (menuState === null) return;
    const onResize = (): void => {
      setMenuState(null);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, [menuState]);

  const clearClickSuppressRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      clearClickSuppressRef.current?.();
      clearClickSuppressRef.current = null;
    };
  }, []);

  // RC4-4 & T11a Issue 1/4: close the card menu on any pointerdown outside it (including inside the
  // popover/Sheet body or header). Inside the dialog, preventDefault stops focus moving to the
  // dialog container (ContextMenu's overlay-stack restore returns focus to "…"), and a one-shot
  // capture-phase click suppressor swallows the following click so the closing tap does not also
  // stamp another card or trigger another control.
  useEffect(() => {
    if (menuState === null) return;
    const onPointerDown = (ev: PointerEvent): void => {
      const target = ev.target as Node | null;
      if (target === null) return;
      if (menuFloatRef.current?.contains(target)) return;
      // Let the trigger button's own onClick toggle the menu closed without re-opening it.
      if (menuState.triggerEl?.contains(target)) return;
      const dialogEl = menuState.triggerEl?.closest('[role="dialog"]') ?? null;
      const insideDialog = dialogEl?.contains(target) ?? false;
      if (insideDialog) {
        ev.preventDefault();
        clearClickSuppressRef.current?.();
        const armingEvent = ev;
        const armingPointerId = ev.pointerId;
        let upTimer: ReturnType<typeof setTimeout> | null = null;
        const clear = (): void => {
          if (upTimer !== null) {
            clearTimeout(upTimer);
            upTimer = null;
          }
          document.removeEventListener('mousedown', suppressMouseDown, true);
          document.removeEventListener('click', swallowClick, true);
          document.removeEventListener('pointerup', onPointerUp, true);
          document.removeEventListener('pointercancel', clear, true);
          document.removeEventListener('pointerdown', onNextPointerDown, true);
          document.removeEventListener('keydown', clear, true);
          if (clearClickSuppressRef.current === clear) {
            clearClickSuppressRef.current = null;
          }
        };
        // Cheap guard: once pointerdown is cancelled, browsers send no compatibility mousedown for
        // that press, but iPadOS Safari might still send one after a cancelled touch pointerdown
        // (unverified; H1 checks it on an iPad).
        const suppressMouseDown = (mdEv: MouseEvent): void => {
          mdEv.preventDefault();
        };
        const swallowClick = (clickEv: MouseEvent): void => {
          clickEv.preventDefault();
          clickEv.stopPropagation();
          clear();
        };
        const onPointerUp = (upEv: PointerEvent): void => {
          if (upEv.pointerId !== armingPointerId) return;
          document.removeEventListener('pointerup', onPointerUp, true);
          upTimer = setTimeout(clear, CLICK_SUPPRESS_AFTER_UP_MS);
        };
        const onNextPointerDown = (nextEv: PointerEvent): void => {
          if (nextEv === armingEvent) return;
          clear();
        };
        document.addEventListener('mousedown', suppressMouseDown, true);
        document.addEventListener('click', swallowClick, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', clear, true);
        document.addEventListener('pointerdown', onNextPointerDown, true);
        document.addEventListener('keydown', clear, true);
        clearClickSuppressRef.current = clear;
      }
      setMenuState(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [menuState]);

  // RC3-1: measure the rendered card menu and clamp with the 20 pt edge band, flipping upward if needed.
  useLayoutEffect(() => {
    if (menuState === null) return;
    const el = menuFloatRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const next = computeCardMenuPosition(
      menuState.anchor,
      { width: rect.width, height: rect.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    if (Math.abs(next.left - menuState.left) > 0.5 || Math.abs(next.top - menuState.top) > 0.5) {
      setMenuState((prev) =>
        prev !== null && prev.id === menuState.id
          ? { ...prev, left: next.left, top: next.top }
          : prev,
      );
    }
  }, [menuState]);

  if (!ui.open) {
    return null;
  }

  const libReadOnly = services.model.isReadOnly('lib');
  const currentPageId = pageSnap.pageId;
  const pageReadOnly =
    status.readOnly ||
    (currentPageId !== null && services.model.isReadOnly(pageDocId(currentPageId)));
  const stampReadOnly = pageReadOnly || libReadOnly;
  const saveAction = services.actions.get('selection.saveAsElement');
  const canSaveSelection =
    !libReadOnly &&
    !status.readOnly &&
    selection.hasInk &&
    (saveAction === undefined || saveAction.enabled(POPOVER_CTX));
  const penType = toolSettings.penType ?? 'ballpoint';
  const activePenColor = toolSettings.styles[penType]?.color ?? null;
  const previewColorOverride = ui.colorMode === 'active' ? activePenColor : null;

  const anchorRect: AnchorRect | null =
    ui.anchorPoint !== null
      ? {
          left: ui.anchorPoint.x,
          top: ui.anchorPoint.y,
          right: ui.anchorPoint.x,
          bottom: ui.anchorPoint.y,
          width: 0,
          height: 0,
        }
      : null;

  const handleStamp = (
    elementId: string,
    point?: { readonly x: number; readonly y: number },
  ): void => {
    if (stampReadOnly) return;
    setMenuState(null);
    void services.actions.invoke('elements.stamp', POPOVER_CTX, {
      elementId,
      point: point ?? ui.stampPoint ?? undefined,
      colorMode: ui.colorMode,
    });
    closeElementsPopover();
  };

  const focusCardOptions = (id: string): void => {
    const btn = gridRef.current?.querySelector<HTMLButtonElement>(
      `[data-element-id="${CSS.escape(id)}"] button[aria-haspopup="menu"]`,
    );
    btn?.focus();
  };

  const commitRename = (id: string): void => {
    if (!libReadOnly) {
      const trimmed = draftName.trim();
      if (trimmed.length > 0) {
        services.library.accessor.elements.update(id, { name: trimmed });
      }
    }
    setElementsRenamingId(null);
  };

  const handleMove = (index: number, delta: -1 | 1): void => {
    if (libReadOnly) return;
    const target = elements[index];
    if (!target) return;
    const dest = index + delta;
    if (dest < 0 || dest >= elements.length) return;

    const reordered = [...elements];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(dest, 0, moved);

    const prevKey = reordered[dest - 1]?.order ?? null;
    const nextKey = reordered[dest + 1]?.order ?? null;
    if (prevKey === null || nextKey === null || prevKey < nextKey) {
      services.library.accessor.elements.move(target.id, orderBetween(prevKey, nextKey));
    } else {
      // Issue 4: neighbours share a tied order key. Rekey the contiguous tied run around `dest`
      // using strictly ordered keys from `ordersBetween(lo, hi, run.length)`.
      const tiedKey = prevKey;
      let start = dest;
      while (start > 0 && reordered[start - 1]?.order === tiedKey) {
        start -= 1;
      }
      let end = dest;
      while (end < reordered.length - 1 && reordered[end + 1]?.order === tiedKey) {
        end += 1;
      }
      const lo = reordered[start - 1]?.order ?? null;
      const hi = reordered[end + 1]?.order ?? null;
      const runLen = end - start + 1;
      const keys = ordersBetween(lo, hi, runLen);
      for (let i = 0; i < runLen; i++) {
        const rec = reordered[start + i];
        const key = keys[i];
        if (rec !== undefined && key !== undefined) {
          services.library.accessor.elements.move(rec.id, key);
        }
      }
    }
    setMenuState(null);
  };

  const handleDelete = (el: ElementRecord): void => {
    if (libReadOnly) return;
    setMenuState(null);
    const snapshot = {
      id: el.id,
      name: el.name,
      order: el.order,
      createdAt: { ms: el.createdAt.ms, counter: el.createdAt.counter },
      bounds: { w: el.bounds.w, h: el.bounds.h },
      strokes: el.strokes.map((s) => new Uint8Array(s)),
    };
    services.library.accessor.elements.delete(el.id);
    // N1: dismiss any queued "Saved … / Rename" toast for this deleted element so Undo shows promptly.
    dismissSaveToast(el.id);
    // Nit 14: Undo toast restores the exact record (same id, order, strokes, createdAt).
    showElementsToast({
      key: 'elements.deletedAnnounce',
      params: { name: el.name },
      action: {
        key: 'editor.undo',
        run: () => {
          if (!services.model.isReadOnly('lib')) {
            services.library.accessor.elements.importRecord(snapshot);
          }
        },
      },
    });
  };

  const handleCardDragStart = (el: ElementRecord, event: DragEvent<HTMLButtonElement>): void => {
    if (stampReadOnly) return;
    event.dataTransfer.setData(ELEMENT_DRAG_MIME, el.id);
    event.dataTransfer.effectAllowed = 'copy';
    setElementsDraggingId(el.id);
    document.documentElement.setAttribute('data-elements-dragging', 'true');
    // R1: synchronously let dragover/drop pass through the sibling popover backdrop (or parent
    // sheet scrim) to the canvas viewport while keeping the dialog itself interactive so dropping
    // back on the dialog cancels cleanly.
    const dialog = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
    if (dialog !== null) {
      const prev = dialog.previousElementSibling;
      const backdrop =
        prev instanceof HTMLElement && prev.getAttribute('aria-hidden') === 'true'
          ? prev
          : dialog.parentElement;
      if (backdrop instanceof HTMLElement) {
        backdrop.style.pointerEvents = 'none';
        dialog.style.pointerEvents = 'auto';
        dragBackdropRef.current = backdrop;
      }
    }
  };

  const handleCardDragEnd = (): void => {
    restoreDragBackdrop();
    setElementsDraggingId(null);
  };

  const openMenuEl =
    menuState !== null ? (elements.find((e) => e.id === menuState.id) ?? null) : null;
  const openMenuIdx = openMenuEl !== null ? elements.indexOf(openMenuEl) : -1;

  const menuItems: ContextMenuItem[] =
    openMenuEl === null
      ? []
      : [
          ...(!stampReadOnly
            ? [
                {
                  id: 'elements.stamp',
                  label: elementsText('elements.stamp'),
                  icon: 'sticker' as const,
                  onSelect: () => {
                    handleStamp(openMenuEl.id);
                  },
                },
              ]
            : []),
          {
            id: 'elements.rename',
            label: elementsText('elements.rename'),
            icon: 'pencil' as const,
            disabled: libReadOnly,
            onSelect: () => {
              setMenuState(null);
              setDraftName(openMenuEl.name);
              setElementsRenamingId(openMenuEl.id);
            },
          },
          {
            id: 'elements.moveUp',
            label: elementsText('elements.moveUp'),
            icon: 'arrow-up' as const,
            disabled: libReadOnly || openMenuIdx <= 0,
            onSelect: () => {
              handleMove(openMenuIdx, -1);
            },
          },
          {
            id: 'elements.moveDown',
            label: elementsText('elements.moveDown'),
            icon: 'arrow-down' as const,
            disabled: libReadOnly || openMenuIdx < 0 || openMenuIdx >= elements.length - 1,
            onSelect: () => {
              handleMove(openMenuIdx, 1);
            },
          },
          {
            id: 'elements.delete',
            label: elementsText('elements.delete'),
            icon: 'trash' as const,
            danger: true,
            disabled: libReadOnly,
            onSelect: () => {
              handleDelete(openMenuEl);
            },
          },
        ];

  const colorOptions: readonly { readonly value: ElementColorMode; readonly label: string }[] = [
    { value: 'original', label: elementsText('elements.colorOriginal') },
    { value: 'active', label: elementsText('elements.colorActivePreset') },
  ];

  return (
    <Popover
      open={ui.open}
      onClose={() => {
        setMenuState(null);
        closeElementsPopover();
      }}
      title={elementsText('elements.title')}
      anchorRect={anchorRect}
      hand={hand}
      compact={compact}
      width={340}
      showHeader={false}
      className={styles.popover ?? ''}
    >
      {!compact && (
        <div className={styles.header}>
          <h2 className={styles.title}>{elementsText('elements.title')}</h2>
          <IconButton
            icon="x"
            label={elementsText('elements.close')}
            onClick={() => {
              setMenuState(null);
              closeElementsPopover();
            }}
          />
        </div>
      )}
      <div className={styles.controls}>
        <SegmentedControl
          label={elementsText('elements.colorModeLabel')}
          options={colorOptions}
          value={ui.colorMode}
          onChange={(next) => {
            setElementsColorMode(next);
          }}
        />
        <div className={styles.controlsRow}>
          <Button
            variant="secondary"
            icon="sticker"
            disabled={!canSaveSelection}
            onClick={() => {
              void services.actions.invoke('selection.saveAsElement', POPOVER_CTX);
            }}
          >
            {elementsText('elements.saveSelection')}
          </Button>
        </div>
      </div>
      <div
        className={elements.length === 0 ? styles.bodyEmpty : styles.body}
        data-testid="elements-body"
      >
        {elements.length === 0 ? (
          <EmptyState
            icon="sticker"
            title={elementsText('elements.emptyTitle')}
            body={elementsText('elements.emptyBody')}
          />
        ) : (
          <div
            ref={gridRef}
            className={[styles.grid, compact ? styles.gridCompact : ''].filter(Boolean).join(' ')}
            data-testid="elements-grid"
          >
            {elements.map((el) => {
              const isRenaming = ui.renamingId === el.id;
              return (
                <div key={el.id} className={styles.card} data-element-id={el.id}>
                  <button
                    type="button"
                    className={styles.cardButton}
                    aria-label={el.name}
                    aria-disabled={stampReadOnly ? 'true' : undefined}
                    draggable={!stampReadOnly && !isRenaming}
                    onDragStart={(ev) => {
                      handleCardDragStart(el, ev);
                    }}
                    onDragEnd={handleCardDragEnd}
                    onClick={() => {
                      if (!isRenaming) {
                        handleStamp(el.id);
                      }
                    }}
                  >
                    <ElementThumb
                      element={el}
                      mode={themeMode}
                      colorOverride={previewColorOverride}
                    />
                  </button>
                  <div className={styles.menuCorner}>
                    <IconButton
                      icon="ellipsis"
                      label={elementsText('elements.cardOptions', { name: el.name })}
                      aria-haspopup="menu"
                      aria-expanded={menuState?.id === el.id}
                      onClick={(ev) => {
                        const rect = ev.currentTarget.getBoundingClientRect();
                        const anchor: CardMenuAnchor = {
                          left: rect.left,
                          top: rect.top,
                          bottom: rect.bottom,
                        };
                        const triggerEl = ev.currentTarget;
                        const dialogEl = triggerEl.closest<HTMLElement>('[role="dialog"]');
                        const portalTarget =
                          dialogEl?.getAttribute('aria-modal') === 'true'
                            ? dialogEl
                            : triggerEl.closest<HTMLElement>(
                                '[role="region"], main, aside, nav, header, footer',
                              );
                        const initial = computeCardMenuPosition(
                          anchor,
                          { width: 256, height: 240 },
                          { width: window.innerWidth, height: window.innerHeight },
                        );
                        setMenuState((prev) =>
                          prev?.id === el.id
                            ? null
                            : {
                                id: el.id,
                                anchor,
                                left: initial.left,
                                top: initial.top,
                                portalTarget,
                                triggerEl,
                              },
                        );
                      }}
                    />
                  </div>
                  <div className={styles.cardFooter}>
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        className={styles.renameInput}
                        aria-label={elementsText('elements.renameTitle')}
                        value={draftName}
                        onChange={(ev) => {
                          setDraftName(ev.target.value);
                        }}
                        onBlur={() => {
                          if (renameHandledRef.current) {
                            renameHandledRef.current = false;
                            return;
                          }
                          commitRename(el.id);
                        }}
                        onKeyDown={(ev: KeyboardEvent<HTMLInputElement>) => {
                          if (ev.key === 'Enter') {
                            ev.preventDefault();
                            renameHandledRef.current = true;
                            commitRename(el.id);
                            focusCardOptions(el.id);
                          } else if (ev.key === 'Escape') {
                            ev.preventDefault();
                            ev.stopPropagation();
                            renameHandledRef.current = true;
                            setElementsRenamingId(null);
                            focusCardOptions(el.id);
                          }
                        }}
                      />
                    ) : (
                      <span className={styles.cardName} title={el.name}>
                        {el.name}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {menuState !== null &&
        openMenuEl !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuFloatRef}
            className={styles.menuFloat}
            style={{
              insetInlineStart: `${String(menuState.left)}px`,
              insetBlockStart: `${String(menuState.top)}px`,
            }}
          >
            <ContextMenu
              open
              onClose={() => {
                setMenuState(null);
              }}
              label={elementsText('elements.cardOptions', { name: openMenuEl.name })}
              groups={[{ id: 'element-actions', items: menuItems }]}
            />
          </div>,
          menuState.portalTarget?.isConnected ? menuState.portalTarget : document.body,
        )}
    </Popover>
  );
}
