/**
 * Adaptive Elements picker (B3e §4–§6):
 * - Renders inside U1 `Popover` at `medium+` (>= 507 pt, 3-column grid) and U1 bottom `Sheet` at
 *   `compact` (320–506 pt, 2-column grid).
 * - Supports 1-tap/keyboard stamp, drag-to-canvas stamp, inline rename, Move earlier/later (WCAG
 *   2.5.7), Delete (never touches already-stamped page strokes), and Original / Active color mode.
 */
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { Engine } from '@/engine';
import type { ActionContext } from '@/engine/actions/types';
import type { PaperMode } from '@/ink';
import { orderBetween, type ElementRecord } from '@/model';
import type { WidthClass } from '@/app/layout';
import { useServices } from '@/app/services/context';
import { announce } from '@/ui/a11y';
import {
  ContextMenu,
  EmptyState,
  Popover,
  type AnchorRect,
  type ContextMenuItem,
  type WritingHand,
} from '@/ui/overlays';
import { Button, IconButton, SegmentedControl } from '@/ui/primitives';
import { t } from '@/ui/strings';
import styles from './ElementsPopover.module.css';
import {
  closeElementsPopover,
  setElementsColorMode,
  setElementsRenamingId,
  useElementsUiState,
  type ElementColorMode,
} from './store';
import { elementsText } from './strings';
import { renderElementThumbnailCanvas } from './thumbnail';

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
    readonly left: number;
    readonly top: number;
  } | null>(null);
  const [draftName, setDraftName] = useState('');
  const [prevRenamingId, setPrevRenamingId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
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
  useEffect(() => {
    if (!ui.open || ui.renamingId === null) {
      return;
    }
    const raf = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [ui.open, ui.renamingId]);

  if (!ui.open) {
    return null;
  }

  const readOnly = status.readOnly;
  const canSaveSelection = !readOnly && selection.hasInk;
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
    if (readOnly) return;
    setMenuState(null);
    void services.actions.invoke('elements.stamp', POPOVER_CTX, {
      elementId,
      point: point ?? ui.anchorPoint ?? undefined,
      colorMode: ui.colorMode,
    });
    closeElementsPopover();
  };

  const commitRename = (id: string): void => {
    const trimmed = draftName.trim();
    if (trimmed.length > 0) {
      services.library.accessor.elements.update(id, { name: trimmed });
    }
    setElementsRenamingId(null);
  };

  const handleMove = (index: number, delta: -1 | 1): void => {
    const target = elements[index];
    if (!target) return;
    const dest = index + delta;
    if (dest < 0 || dest >= elements.length) return;
    const prevOrder =
      delta === -1 ? (elements[dest - 1]?.order ?? null) : (elements[dest]?.order ?? null);
    const nextOrder =
      delta === -1 ? (elements[dest]?.order ?? null) : (elements[dest + 1]?.order ?? null);
    const nextKey = orderBetween(prevOrder, nextOrder);
    services.library.accessor.elements.move(target.id, nextKey);
    setMenuState(null);
  };

  const handleDelete = (el: ElementRecord): void => {
    setMenuState(null);
    services.library.accessor.elements.delete(el.id);
    announce(t('elements.deletedAnnounce', { name: el.name }));
  };

  const handleCardDragEnd = (el: ElementRecord, event: DragEvent<HTMLButtonElement>): void => {
    if (readOnly) return;
    const { clientX, clientY } = event;
    if (clientX > 0 || clientY > 0) {
      handleStamp(el.id, { x: clientX, y: clientY });
    }
  };

  const openMenuEl =
    menuState !== null ? (elements.find((e) => e.id === menuState.id) ?? null) : null;
  const openMenuIdx = openMenuEl !== null ? elements.indexOf(openMenuEl) : -1;

  const menuItems: ContextMenuItem[] =
    openMenuEl === null
      ? []
      : [
          ...(!readOnly
            ? [
                {
                  id: 'elements.stamp',
                  label: t('elements.stamp'),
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
            disabled: readOnly,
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
            disabled: readOnly || openMenuIdx <= 0,
            onSelect: () => {
              handleMove(openMenuIdx, -1);
            },
          },
          {
            id: 'elements.moveDown',
            label: elementsText('elements.moveDown'),
            icon: 'arrow-down' as const,
            disabled: readOnly || openMenuIdx < 0 || openMenuIdx >= elements.length - 1,
            onSelect: () => {
              handleMove(openMenuIdx, 1);
            },
          },
          {
            id: 'elements.delete',
            label: elementsText('elements.delete'),
            icon: 'trash' as const,
            danger: true,
            disabled: readOnly,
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
      <div className={styles.body} data-testid="elements-body">
        {elements.length === 0 ? (
          <EmptyState
            icon="sticker"
            title={elementsText('elements.emptyTitle')}
            body={elementsText('elements.emptyBody')}
          />
        ) : (
          <div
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
                    aria-disabled={readOnly ? 'true' : undefined}
                    draggable={!readOnly && !isRenaming}
                    onDragEnd={(ev) => {
                      handleCardDragEnd(el, ev);
                    }}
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
                  <div className={styles.cardFooter}>
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        className={styles.renameInput}
                        aria-label={elementsText('elements.renameTitle')}
                        value={draftName}
                        maxLength={80}
                        onChange={(ev) => {
                          setDraftName(ev.target.value);
                        }}
                        onBlur={() => {
                          commitRename(el.id);
                        }}
                        onKeyDown={(ev: KeyboardEvent<HTMLInputElement>) => {
                          if (ev.key === 'Enter') {
                            ev.preventDefault();
                            commitRename(el.id);
                          } else if (ev.key === 'Escape') {
                            ev.preventDefault();
                            ev.stopPropagation();
                            setElementsRenamingId(null);
                          }
                        }}
                      />
                    ) : (
                      <span className={styles.cardName} title={el.name}>
                        {el.name}
                      </span>
                    )}
                    <div className={styles.menuAnchor}>
                      <IconButton
                        icon="ellipsis"
                        label={elementsText('elements.cardOptions', { name: el.name })}
                        aria-haspopup="menu"
                        aria-expanded={menuState?.id === el.id}
                        onClick={(ev) => {
                          const rect = ev.currentTarget.getBoundingClientRect();
                          setMenuState((prev) =>
                            prev?.id === el.id
                              ? null
                              : {
                                  id: el.id,
                                  left: Math.max(16, Math.min(window.innerWidth - 220, rect.left)),
                                  top: Math.max(
                                    16,
                                    Math.min(window.innerHeight - 240, rect.bottom + 4),
                                  ),
                                },
                          );
                        }}
                      />
                    </div>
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
          document.body,
        )}
    </Popover>
  );
}
