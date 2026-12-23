import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { Engine, EngineExtensionContext } from '@/engine';
import type { PageEntry } from '@/model';
import { Icon } from '@/ui/icons';
import {
  ContextMenu,
  EmptyState,
  Sheet,
  computePopoverPosition,
  resolveMenuPortalTarget,
  useOverlayBehavior,
  useSheetMenuOpen,
  type AnchorRect,
  type ContextMenuGroup,
  type WritingHand,
} from '@/ui/overlays';
import { PaperPreview, type PaperTemplateId } from '@/ui/paper';
import {
  Button,
  IconButton,
  SegmentedControl,
  Stepper,
  TextField,
  type SegmentedOption,
} from '@/ui/primitives';
import { Badge } from '@/ui/primitives/Badge';
import { formatNumber, t } from '@/ui/strings';
import { getOutlineSources, subscribeOutlineSources, type OutlineEntry } from '../custom';
import {
  ensureThumbnailService,
  getActiveThumbnailService,
  subscribeThumbnailServiceReady,
} from '../runtime';
import { setBookmarkLabel } from '../operations';
import { resolvePaperId } from '../paper';
import { parseTemplateSpec } from '../procedural';
import type { NavigatorTab, TemplatesController } from '../state';
import styles from './Pages.module.css';

export interface PageNavigatorProps {
  readonly engine: Engine;
  readonly ctx: EngineExtensionContext;
  readonly controller: TemplatesController;
  readonly notebookId: string;
  readonly widthClass: 'compact' | 'medium' | 'regular' | 'expanded' | 'wide';
  readonly hand: WritingHand;
  readonly open: boolean;
  readonly tab: NavigatorTab;
  readonly gridOpen: boolean;
}

function previewKindOf(page: PageEntry): PaperTemplateId {
  const spec = parseTemplateSpec(page.template);
  if (spec.kind === 'custom') return 'blank';
  if (
    spec.kind === 'blank' ||
    spec.kind === 'lined' ||
    spec.kind === 'grid' ||
    spec.kind === 'dot' ||
    spec.kind === 'cornell'
  ) {
    return spec.kind;
  }
  if (spec.kind === 'isometric') return 'grid';
  return 'lined';
}

function noopSubscribe(): () => void {
  return () => undefined;
}

const PAGE_DRAG_MIME = 'application/x-nen-page-id';

function hasPageDragType(ev: DragEvent<HTMLElement>, hasActivePageDrag: boolean): boolean {
  const dt = ev.dataTransfer as DataTransfer | null | undefined;
  const types = dt?.types;
  if (!types) return hasActivePageDrag;
  const list = Array.from(types);
  if (list.length === 0) return hasActivePageDrag;
  return list.includes(PAGE_DRAG_MIME) || list.includes('text/plain');
}

function readTransferredPageId(ev: DragEvent<HTMLElement>): string {
  try {
    return ev.dataTransfer.getData(PAGE_DRAG_MIME) || ev.dataTransfer.getData('text/plain') || '';
  } catch {
    return '';
  }
}

function PageThumbnailCard({
  page,
  index,
  total,
  active,
  selectMode,
  selected,
  pinnedOffscreen,
  onToggleSelect,
  onSelectPage,
  onOpenMenu,
  onDragStart,
  onDragEnd,
  onDropOnCard,
}: {
  readonly page: PageEntry;
  readonly index: number;
  readonly total: number;
  readonly active: boolean;
  readonly selectMode: boolean;
  readonly selected: boolean;
  readonly pinnedOffscreen?: boolean;
  readonly onToggleSelect: (pageId: string) => void;
  readonly onSelectPage: (pageId: string) => void;
  readonly onOpenMenu: (page: PageEntry, index: number, ev: MouseEvent<HTMLButtonElement>) => void;
  readonly onDragStart: (pageId: string, ev: DragEvent<HTMLElement>) => void;
  readonly onDragEnd: () => void;
  readonly onDropOnCard: (
    targetPageId: string,
    targetIndex: number,
    after: boolean,
    ev: DragEvent<HTMLElement>,
  ) => void;
}): JSX.Element {
  const service = useSyncExternalStore(
    subscribeThumbnailServiceReady,
    getActiveThumbnailService,
    getActiveThumbnailService,
  );

  useEffect(() => {
    if (service) {
      service.requestPage(page);
    } else {
      void ensureThumbnailService();
    }
  }, [service, page]);

  const thumb = useSyncExternalStore(
    (cb) => (service ? service.subscribe(page.id, cb) : noopSubscribe()),
    () => (service ? service.get(page.id) : null),
    () => null,
  );

  const pageNum = index + 1;
  const numStr = formatNumber(pageNum);
  const baseLabel = t('editor.pageIndicator', { current: numStr, total: formatNumber(total) });
  const cardLabel = page.bookmarked
    ? page.bookmarkLabel && page.bookmarkLabel.length > 0
      ? t('pages.cardLabelBookmarkedNamed', { page: baseLabel, label: page.bookmarkLabel })
      : t('pages.cardLabelBookmarked', { page: baseLabel })
    : baseLabel;

  return (
    <div
      role="listitem"
      aria-setsize={total}
      aria-posinset={pageNum}
      aria-hidden={pinnedOffscreen ? true : undefined}
      inert={pinnedOffscreen ? true : undefined}
      style={
        pinnedOffscreen
          ? {
              position: 'fixed',
              top: -9999,
              left: -9999,
              width: 1,
              height: 1,
              opacity: 0,
              pointerEvents: 'none',
              overflow: 'hidden',
            }
          : undefined
      }
      className={[
        styles.thumbCard,
        active ? styles.thumbCardActive : '',
        selected ? styles.thumbCardSelected : '',
      ]
        .filter(Boolean)
        .join(' ')}
      draggable={!selectMode && total > 1}
      onDragStart={(ev) => {
        onDragStart(page.id, ev);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(ev) => {
        // Cancel dragover even for foreign types (A5) so dropping a file on a card cannot open it in the tab.
        ev.preventDefault();
      }}
      onDrop={(ev) => {
        const rect = ev.currentTarget.getBoundingClientRect();
        const after = rect.width > 0 && ev.clientX > rect.left + rect.width / 2;
        onDropOnCard(page.id, index, after, ev);
      }}
      data-page-id={page.id}
    >
      <button
        type="button"
        className={styles.thumbButton}
        data-page-button-index={index}
        tabIndex={pinnedOffscreen ? -1 : undefined}
        aria-current={active ? 'page' : undefined}
        aria-label={cardLabel}
        onClick={() => {
          if (selectMode) {
            onToggleSelect(page.id);
          } else {
            onSelectPage(page.id);
          }
        }}
      >
        {thumb ? (
          <img
            src={thumb.url}
            alt=""
            aria-hidden="true"
            className={styles.thumbImg}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <PaperPreview
            paper={resolvePaperId(page.paper)}
            template={previewKindOf(page)}
            className={styles.thumbPlaceholder ?? ''}
          />
        )}
        {page.bookmarked && (
          <span className={styles.bookmarkBadge} aria-hidden="true">
            <Icon name="bookmark-check" size="sm" />
          </span>
        )}
      </button>

      {active && (
        <span className={styles.activeBadgeOverlay} aria-hidden="true">
          <Badge icon="check" tone="info">
            {t('pages.activeBadge')}
          </Badge>
        </span>
      )}

      {selectMode && (
        <button
          type="button"
          className={styles.selectCheck}
          role="checkbox"
          aria-checked={selected}
          aria-label={t('editor.pageIndicator', { current: numStr, total: formatNumber(total) })}
          onClick={() => {
            onToggleSelect(page.id);
          }}
        >
          <span
            className={[styles.selectCheckBox, selected ? styles.selectCheckBoxChecked : '']
              .filter(Boolean)
              .join(' ')}
          >
            {selected ? <Icon name="check" size="sm" /> : null}
          </span>
        </button>
      )}

      <div className={styles.thumbMeta}>
        <span className={styles.pageNumLabel}>
          <bdi>{numStr}</bdi>
        </span>
        <IconButton
          icon="ellipsis"
          label={t('pages.actionsForPage', { page: numStr })}
          tabIndex={pinnedOffscreen ? -1 : undefined}
          onClick={(ev) => {
            onOpenMenu(page, index, ev);
          }}
        />
      </div>
    </div>
  );
}

export function PageNavigator({
  engine,
  ctx,
  controller,
  notebookId,
  widthClass,
  hand,
  open,
  tab,
  gridOpen,
}: PageNavigatorProps): JSX.Element | null {
  const drawerId = useId();
  const drawerRef = useRef<HTMLDivElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const gridListRef = useRef<HTMLDivElement>(null);
  const menuPopoverRef = useRef<HTMLDivElement>(null);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<{ readonly page: number; readonly atBottom: boolean } | null>(
    null,
  );
  const wasOpenRef = useRef(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [measuredPitch, setMeasuredPitch] = useState<{
    readonly modeKey: string;
    readonly pitch: number;
  } | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToValue, setGoToValue] = useState('');
  const [menuState, setMenuState] = useState<{
    readonly page: PageEntry;
    readonly index: number;
    readonly anchor: AnchorRect;
    readonly measuredHeight: number;
    readonly portalTarget: HTMLElement | null;
    readonly insideModalSheet: boolean;
  } | null>(null);
  useSheetMenuOpen(menuState?.insideModalSheet === true);
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const draggedPageId = useRef<string | null>(null);
  const [draggingPageId, setDraggingPageId] = useState<string | null>(null);
  const dragPointerYRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const clearDragTimerRef = useRef<number | null>(null);

  const pagesVersion = useSyncExternalStore(
    (cb) => ctx.pages.subscribe(cb),
    () => {
      const list = ctx.pages.list();
      return `${list.map((p) => `${p.id}:${p.order}:${p.paper}:${String(p.size.w)}x${String(p.size.h)}:${JSON.stringify(p.template)}:${JSON.stringify(p.pdf ?? null)}:${String(p.bookmarked)}:${p.bookmarkLabel ?? ''}`).join('|')}@${ctx.pages.currentId() ?? ''}`;
    },
    () => '',
  );

  const pages = useMemo(() => {
    return pagesVersion.length >= 0 ? ctx.pages.list() : [];
  }, [ctx, pagesVersion]);

  const currentPageId = ctx.pages.currentId();
  const statusSnap = useSyncExternalStore(
    (cb) => engine.subscribe('status', cb),
    () => engine.getSnapshot('status'),
    () => engine.getSnapshot('status'),
  );
  const isDrawerMode =
    !gridOpen && (widthClass === 'regular' || widthClass === 'expanded' || widthClass === 'wide');
  const cols = gridOpen
    ? widthClass === 'wide'
      ? 5
      : widthClass === 'expanded'
        ? 4
        : widthClass === 'regular'
          ? 3
          : 2
    : 2;
  const modeKey = `${isDrawerMode ? 'drawer' : 'sheet'}:${gridOpen ? 'grid' : 'list'}:${String(cols)}:${widthClass}`;
  const defaultRowHeight = gridOpen ? 230 : 252;
  const activeMeasuredPitch =
    measuredPitch !== null && measuredPitch.modeKey === modeKey ? measuredPitch.pitch : null;
  const rowHeight =
    activeMeasuredPitch !== null && activeMeasuredPitch > 40
      ? activeMeasuredPitch
      : defaultRowHeight;
  const overscanRows = 2;
  const totalSlots = pages.length + (statusSnap.readOnly ? 0 : 1);
  const totalRows = Math.max(1, Math.ceil(totalSlots / cols));
  const firstVisibleRow = Math.max(0, Math.min(totalRows - 1, Math.floor(scrollTop / rowHeight)));
  const visibleRowCount = Math.max(1, Math.ceil(viewportHeight / rowHeight));
  const startRow = Math.max(0, firstVisibleRow - overscanRows);
  const endRow = Math.min(totalRows - 1, firstVisibleRow + visibleRowCount + overscanRows);
  const startIndex = startRow * cols;
  const endIndex = Math.min(pages.length - 1, (endRow + 1) * cols - 1);
  const visiblePages = useMemo(
    () => (pages.length > 0 && startIndex <= endIndex ? pages.slice(startIndex, endIndex + 1) : []),
    [pages, startIndex, endIndex],
  );
  const pinnedDraggedEntry = useMemo(() => {
    if (draggingPageId === null) return null;
    const idx = pages.findIndex((p) => p.id === draggingPageId);
    if (idx < 0 || (idx >= startIndex && idx <= endIndex)) return null;
    const page = pages[idx];
    return page ? { page, index: idx } : null;
  }, [draggingPageId, pages, startIndex, endIndex]);
  const renderedCards = useMemo(() => {
    const entries: {
      readonly page: PageEntry;
      readonly index: number;
      readonly pinnedOffscreen: boolean;
    }[] = [];
    if (pinnedDraggedEntry && pinnedDraggedEntry.index < startIndex) {
      entries.push({ ...pinnedDraggedEntry, pinnedOffscreen: true });
    }
    visiblePages.forEach((page, offset) => {
      entries.push({ page, index: startIndex + offset, pinnedOffscreen: false });
    });
    if (pinnedDraggedEntry && pinnedDraggedEntry.index > endIndex) {
      entries.push({ ...pinnedDraggedEntry, pinnedOffscreen: true });
    }
    return entries;
  }, [pinnedDraggedEntry, visiblePages, startIndex, endIndex]);
  const showEndDropCard = !statusSnap.readOnly && (endRow + 1) * cols >= pages.length;

  // Keep reading position and focused card across drawer/grid/Sheet switches (Ruling 1, KNOWN_ISSUES:226)
  const focusedPageIdRef = useRef<string | null>(null);
  const lastViewRef = useRef<{
    modeKey: string;
    firstVisiblePage: number;
    atBottom: boolean;
    wasFocusedInList: boolean;
    focusedPageId: string | null;
  }>({
    modeKey,
    firstVisiblePage: 0,
    atBottom: false,
    wasFocusedInList: false,
    focusedPageId: null,
  });

  // Track latest firstVisiblePage for the current mode so a switch knows where the user was.
  useLayoutEffect(() => {
    if (!open) return;
    if (lastViewRef.current.modeKey === modeKey) {
      lastViewRef.current.firstVisiblePage = Math.max(
        0,
        Math.min(Math.max(0, pages.length - 1), firstVisibleRow * cols),
      );
      const scroller = scrollBodyRef.current;
      lastViewRef.current.atBottom = Boolean(
        scroller &&
        scroller.scrollHeight > scroller.clientHeight + 8 &&
        scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - rowHeight,
      );
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const inList = Boolean(activeEl && gridListRef.current?.contains(activeEl));
      lastViewRef.current.wasFocusedInList = inList;
      if (inList && activeEl instanceof HTMLElement) {
        const cardId = activeEl.closest('[data-page-id]')?.getAttribute('data-page-id') ?? null;
        if (cardId !== null) {
          focusedPageIdRef.current = cardId;
          lastViewRef.current.focusedPageId = cardId;
        }
      } else if (!inList) {
        focusedPageIdRef.current = null;
        lastViewRef.current.focusedPageId = null;
      }
    }
  }, [open, modeKey, firstVisibleRow, cols, pages.length, scrollTop, rowHeight]);

  const focusPageIndex = useCallback(
    (targetIdx: number): void => {
      if (pages.length === 0) return;
      const clamped = Math.max(0, Math.min(pages.length - 1, targetIdx));
      const targetRow = Math.floor(clamped / cols);
      const nextScrollTop = Math.max(0, targetRow * rowHeight - Math.floor(viewportHeight / 3));
      const el = scrollBodyRef.current;
      if (el) {
        el.scrollTop = nextScrollTop;
        setScrollTop(el.scrollTop);
      } else {
        setScrollTop(nextScrollTop);
      }
      pendingFocusIndexRef.current = clamped;
    },
    [pages.length, cols, rowHeight, viewportHeight],
  );

  // Ruling 1: when modeKey changes (expand/collapse/width-class swap), scroll the new body
  // to the previous first visible page and take scrollTop from the new element.
  useLayoutEffect(() => {
    if (!open) return;
    if (lastViewRef.current.modeKey === modeKey) return;
    const anchorPage = lastViewRef.current.firstVisiblePage;
    const anchorAtBottom = lastViewRef.current.atBottom;
    const restoreFocus = lastViewRef.current.wasFocusedInList || focusedPageIdRef.current !== null;
    const focusedId = focusedPageIdRef.current ?? lastViewRef.current.focusedPageId;
    const focusedIdx = focusedId !== null ? pages.findIndex((p) => p.id === focusedId) : -1;
    const targetPage = focusedIdx >= 0 ? focusedIdx : anchorPage;
    lastViewRef.current = {
      modeKey,
      firstVisiblePage: targetPage,
      atBottom: anchorAtBottom,
      wasFocusedInList: false,
      focusedPageId: focusedId,
    };
    setMeasuredPitch(null);
    pendingAnchorRef.current = { page: targetPage, atBottom: anchorAtBottom };
    const el = scrollBodyRef.current;
    if (!el) return;
    if (el.clientHeight > 0) {
      setViewportHeight(el.clientHeight);
    }
    const targetRow = Math.floor(targetPage / cols);
    const nextTop = anchorAtBottom ? el.scrollHeight : Math.max(0, targetRow * defaultRowHeight);
    el.scrollTop = nextTop;
    setScrollTop(el.scrollTop);
    if (restoreFocus && pages.length > 0) {
      pendingFocusIndexRef.current = Math.max(0, Math.min(pages.length - 1, targetPage));
    }
  }, [open, modeKey, cols, defaultRowHeight, pages]);

  // Ruling 6: measure actual row pitch (card height + grid row gap) via ResizeObserver.
  useLayoutEffect(() => {
    if (!open || tab !== 'pages') return;
    const gridEl = gridListRef.current;
    if (!gridEl) return;
    const measurePitch = (): void => {
      const firstCard = gridEl.querySelector<HTMLElement>('[data-page-id]');
      if (!firstCard) return;
      const cardHeight = firstCard.getBoundingClientRect().height;
      if (!(cardHeight > 40)) return;
      const gapRaw = Number.parseFloat(getComputedStyle(gridEl).rowGap || '0');
      const gap = Number.isFinite(gapRaw) ? gapRaw : 0;
      const pitch = cardHeight + gap;
      setMeasuredPitch((prev) =>
        prev !== null && prev.modeKey === modeKey && Math.abs(prev.pitch - pitch) < 0.25
          ? prev
          : { modeKey, pitch },
      );
    };
    measurePitch();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measurePitch);
    ro.observe(gridEl);
    const firstCard = gridEl.querySelector<HTMLElement>('[data-page-id]');
    if (firstCard) ro.observe(firstCard);
    return () => {
      ro.disconnect();
    };
  }, [open, tab, modeKey, visiblePages.length]);

  // Ruling 1: after this mode's measuredPitch commits to the DOM, apply the pending mode-switch scroll anchor.
  useLayoutEffect(() => {
    if (!open || activeMeasuredPitch === null || pendingAnchorRef.current === null) return;
    const anchor = pendingAnchorRef.current;
    pendingAnchorRef.current = null;
    const scroller = scrollBodyRef.current;
    if (!scroller) return;
    const targetRow = Math.floor(anchor.page / cols);
    const exactTop = anchor.atBottom
      ? scroller.scrollHeight
      : Math.max(0, targetRow * activeMeasuredPitch);
    scroller.scrollTop = exactTop;
    setScrollTop(scroller.scrollTop);
  }, [open, activeMeasuredPitch, modeKey, cols]);

  const thumbService = useSyncExternalStore(
    subscribeThumbnailServiceReady,
    getActiveThumbnailService,
    getActiveThumbnailService,
  );

  // Nit R17: ensure LRU holds max(64, 2 * window card count) at the current width class.
  useEffect(() => {
    if (!open) return;
    if (!thumbService) {
      void ensureThumbnailService();
      return;
    }
    const windowCardCount = (visibleRowCount + 2 * overscanRows + 1) * cols;
    thumbService.setMinEntries(Math.max(64, 2 * windowCardCount));
  }, [open, thumbService, visibleRowCount, overscanRows, cols]);

  // Ruling 10: measure actual context menu height after mount so computePopoverPosition keeps every row in view.
  useLayoutEffect(() => {
    if (!menuState) return;
    const el = menuPopoverRef.current;
    if (!el) return;
    const naturalH = el.scrollHeight || el.getBoundingClientRect().height;
    if (naturalH > 0 && Math.abs(naturalH - menuState.measuredHeight) > 2) {
      setMenuState((prev) => (prev ? { ...prev, measuredHeight: naturalH } : null));
    }
  }, [menuState]);

  // Ruling 12 & KNOWN_ISSUES:221: drag auto-scroll near top/bottom 48 px edge of scroll body;
  // stops on dragleave out of the body, dragend, or drop. Dragged card stays mounted while dragging
  // so its own dragend always fires, and document listeners clear draggedPageId via setTimeout(0).
  const stopDragAutoScroll = useCallback((): void => {
    dragPointerYRef.current = null;
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const clearDraggedPage = useCallback((): void => {
    draggedPageId.current = null;
    setDraggingPageId(null);
  }, []);

  const ensureDragAutoScroll = useCallback((): void => {
    if (dragRafRef.current !== null) return;
    let lastTs = performance.now();
    const tick = (): void => {
      const y = dragPointerYRef.current;
      const el = scrollBodyRef.current;
      const now = performance.now();
      if (y === null || !el || draggedPageId.current === null) {
        stopDragAutoScroll();
        return;
      }
      const dtSec = Math.min(0.25, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      const rect = el.getBoundingClientRect();
      const edgePx = 48;
      let speedPxPerSec = 0;
      if (y < rect.top + edgePx) {
        const dist = Math.max(0, y - rect.top);
        const factor = 1 - dist / edgePx;
        speedPxPerSec = -(360 + 1200 * factor);
      } else if (y > rect.bottom - edgePx) {
        const dist = Math.max(0, rect.bottom - y);
        const factor = 1 - dist / edgePx;
        speedPxPerSec = 360 + 1200 * factor;
      }
      const delta = speedPxPerSec * dtSec;
      if (delta !== 0) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const next = Math.max(0, Math.min(maxScroll, el.scrollTop + delta));
        if (Math.abs(next - el.scrollTop) >= 0.5) {
          el.scrollTop = next;
          setScrollTop(el.scrollTop);
        }
      }
      dragRafRef.current = requestAnimationFrame(tick);
    };
    dragRafRef.current = requestAnimationFrame(tick);
  }, [stopDragAutoScroll]);

  useEffect(() => {
    if (!open) return;
    const onGlobalDragEnd = (): void => {
      stopDragAutoScroll();
      if (clearDragTimerRef.current !== null) {
        window.clearTimeout(clearDragTimerRef.current);
      }
      clearDragTimerRef.current = window.setTimeout(() => {
        clearDragTimerRef.current = null;
        clearDraggedPage();
      }, 0);
    };
    document.addEventListener('dragend', onGlobalDragEnd, true);
    document.addEventListener('drop', onGlobalDragEnd, true);
    return () => {
      document.removeEventListener('dragend', onGlobalDragEnd, true);
      document.removeEventListener('drop', onGlobalDragEnd, true);
      if (clearDragTimerRef.current !== null) {
        window.clearTimeout(clearDragTimerRef.current);
        clearDragTimerRef.current = null;
      }
      stopDragAutoScroll();
      clearDraggedPage();
    };
  }, [open, stopDragAutoScroll, clearDraggedPage]);

  useEffect(() => {
    const el = scrollBodyRef.current;
    if (!open || !el) return;
    if (el.clientHeight > 0) {
      setViewportHeight(el.clientHeight);
    }
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [open, gridOpen, widthClass]);

  // On open, scroll the current page's card into view and focus it (Ruling 3).
  useEffect(() => {
    if (open && !wasOpenRef.current && tab === 'pages' && pages.length > 0) {
      const idx = Math.max(
        0,
        pages.findIndex((p) => p.id === currentPageId),
      );
      focusPageIndex(idx);
    }
    wasOpenRef.current = open;
  }, [open, tab, pages, currentPageId, focusPageIndex]);

  // After virtualised window updates, apply pending keyboard/open focus.
  useEffect(() => {
    const idx = pendingFocusIndexRef.current;
    if (idx === null || !open) return;
    const btn = scrollBodyRef.current?.querySelector<HTMLButtonElement>(
      `button[data-page-button-index="${String(idx)}"]`,
    );
    if (btn) {
      pendingFocusIndexRef.current = null;
      btn.focus();
    }
  }, [open, modeKey, startIndex, endIndex, pages.length]);
  const viewportSnap = useSyncExternalStore(
    (cb) => engine.subscribe('viewport', cb),
    () => engine.getSnapshot('viewport'),
    () => engine.getSnapshot('viewport'),
  );
  const outlineSources = useSyncExternalStore(
    subscribeOutlineSources,
    getOutlineSources,
    getOutlineSources,
  );
  const actionsCount = useSyncExternalStore(
    (cb) => ctx.actions.subscribe(cb),
    () => ctx.actions.list().length,
    () => 0,
  );

  const closeNavigator = (): void => {
    setMenuState(null);
    setSelectMode(false);
    setSelectedIds(new Set());
    controller.setNavigatorOpen(false);
  };

  useOverlayBehavior({
    id: drawerId,
    open: open && isDrawerMode,
    onClose: closeNavigator,
    containerRef: drawerRef,
    trapFocus: false,
  });

  if (!open) return null;

  const hasOutlines = outlineSources.length > 0;
  const effectiveTab: NavigatorTab = tab === 'outlines' && !hasOutlines ? 'pages' : tab;
  const zoomPct = Math.round(viewportSnap.zoom * 100);
  const readOnly = statusSnap.readOnly;
  const hasPageClear = actionsCount >= 0 && ctx.actions.get('page.clear') !== undefined;
  const hasExportPages = actionsCount >= 0 && ctx.actions.get('export.pages') !== undefined;
  // B7 (R5c): the "Insert PDF…" row shows while B7's `pdf.insertPages` is registered and enabled.
  const insertPdfAction = actionsCount >= 0 ? ctx.actions.get('pdf.insertPages') : undefined;
  const canInsertPdf = insertPdfAction?.enabled({ screen: 'editor', source: 'menu' }) === true;

  const tabOptions: SegmentedOption<NavigatorTab>[] = [
    { value: 'pages', label: t('pages.tabPages') },
    ...(hasOutlines ? [{ value: 'outlines' as const, label: t('pages.tabOutlines') }] : []),
    { value: 'bookmarks', label: t('pages.tabBookmarks') },
  ];

  const outlineEntries: readonly OutlineEntry[] = hasOutlines
    ? outlineSources.flatMap((src) => src.getEntries(notebookId))
    : [];

  const bookmarkedPages = pages
    .map((page, idx) => ({ page, pageNumber: idx + 1 }))
    .filter((entry) => entry.page.bookmarked);

  const toggleSelect = (pageId: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const handleOpenMenu = (
    page: PageEntry,
    index: number,
    ev: MouseEvent<HTMLButtonElement>,
  ): void => {
    const triggerEl = ev.currentTarget;
    const rect = triggerEl.getBoundingClientRect();
    const { target: portalTarget, insideModalSheet } = resolveMenuPortalTarget(triggerEl);
    setMenuState({
      page,
      index,
      anchor: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      },
      measuredHeight: 360,
      portalTarget,
      insideModalSheet,
    });
  };

  const handleGoToSubmit = (ev: { preventDefault(): void }): void => {
    ev.preventDefault();
    const num = Number.parseInt(goToValue, 10);
    if (!Number.isFinite(num) || num < 1 || num > pages.length) return;
    void ctx.actions.invoke(
      'page.goTo',
      { screen: 'editor', source: 'menu' },
      { pageNumber: num, recordReturn: true },
    );
    setGoToValue('');
    setGoToOpen(false);
  };

  const gridColsClass = gridOpen
    ? widthClass === 'wide'
      ? styles.gridManagerCols5
      : widthClass === 'expanded'
        ? styles.gridManagerCols4
        : widthClass === 'regular'
          ? styles.gridManagerCols3
          : styles.gridManagerCols2
    : '';

  const menuGroups: ContextMenuGroup[] = menuState
    ? [
        {
          id: 'insert',
          items: [
            {
              id: 'insert-before',
              label: t('pages.insertBefore'),
              icon: 'file-plus',
              disabled: readOnly,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.insertBefore',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
            {
              id: 'insert-after',
              label: t('pages.insertAfter'),
              icon: 'file-plus',
              disabled: readOnly,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.insertAfter',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
            // B7 (R5c): imports a PDF's pages after this page.
            ...(canInsertPdf
              ? [
                  {
                    id: 'insert-pdf',
                    label: t('pages.insertPdf'),
                    icon: 'file-text' as const,
                    disabled: readOnly,
                    onSelect: () => {
                      void ctx.actions.invoke(
                        'pdf.insertPages',
                        { screen: 'editor', source: 'menu' },
                        { afterPageId: menuState.page.id },
                      );
                    },
                  },
                ]
              : []),
            {
              id: 'duplicate',
              label: t('pages.duplicatePage'),
              icon: 'copy',
              disabled: readOnly,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.duplicate',
                  { screen: 'editor', source: 'menu' },
                  { pageIds: [menuState.page.id] },
                );
              },
            },
          ],
        },
        {
          id: 'reorder',
          items: [
            {
              id: 'move-up',
              label: t('pages.moveUp'),
              icon: 'arrow-up',
              disabled: readOnly || menuState.index === 0,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.moveUp',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
            {
              id: 'move-down',
              label: t('pages.moveDown'),
              icon: 'arrow-down',
              disabled: readOnly || menuState.index >= pages.length - 1,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.moveDown',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
          ],
        },
        {
          id: 'page-ops',
          items: [
            {
              id: 'bookmark',
              label: menuState.page.bookmarked ? t('pages.removeBookmark') : t('pages.bookmark'),
              icon: menuState.page.bookmarked ? 'bookmark-check' : 'bookmark',
              disabled: readOnly,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.toggleBookmark',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
            {
              id: 'paper-template',
              label: t('editor.paperTemplate'),
              icon: 'notebook',
              disabled: readOnly,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.paperTemplate',
                  { screen: 'editor', source: 'menu' },
                  { pageId: menuState.page.id },
                );
              },
            },
            ...(hasPageClear
              ? [
                  {
                    id: 'clear-page',
                    label: ctx.actions.get('page.clear')?.title ?? t('toolOptions.clearPage'),
                    icon: 'eraser' as const,
                    disabled: readOnly,
                    onSelect: () => {
                      void ctx.actions.invoke(
                        'page.clear',
                        { screen: 'editor', source: 'menu' },
                        { pageId: menuState.page.id },
                      );
                    },
                  },
                ]
              : []),
          ],
        },
        {
          id: 'danger',
          items: [
            {
              id: 'delete',
              label: t('pages.deletePage'),
              icon: 'trash',
              danger: true,
              disabled: readOnly || pages.length <= 1,
              onSelect: () => {
                void ctx.actions.invoke(
                  'page.delete',
                  { screen: 'editor', source: 'menu' },
                  { pageIds: [menuState.page.id] },
                );
              },
            },
          ],
        },
      ]
    : [];

  const bodyContent = (
    <>
      {!gridOpen && (
        <div className={styles.zoomStrip} data-testid="navigator-zoom-strip">
          <Stepper
            value={zoomPct}
            min={25}
            max={800}
            step={25}
            label={t('editor.zoomLabel')}
            displayValue={`${formatNumber(zoomPct)}%`}
            onChange={(nextVal) => {
              const actionId = nextVal > zoomPct ? 'view.zoomIn' : 'view.zoomOut';
              void ctx.actions.invoke(actionId, { screen: 'editor', source: 'menu' });
            }}
          />
          <button
            type="button"
            className={styles.zoomResetBtn}
            onClick={() => {
              void ctx.actions.invoke('view.zoom100', { screen: 'editor', source: 'menu' });
            }}
          >
            100%
          </button>
          <Button
            variant="ghost"
            onClick={() => {
              void ctx.actions.invoke('view.zoomFit', { screen: 'editor', source: 'menu' });
            }}
          >
            {t('editor.zoomFit')}
          </Button>
        </div>
      )}

      {goToOpen && (
        <form className={styles.goToForm} onSubmit={handleGoToSubmit}>
          <TextField
            label={t('pages.goToPageInputLabel', { total: formatNumber(pages.length) })}
            type="number"
            min={1}
            max={pages.length}
            value={goToValue}
            onChange={(ev) => {
              setGoToValue(ev.currentTarget.value);
            }}
          />
          <Button variant="primary" type="submit">
            {t('pages.goToPageCta')}
          </Button>
        </form>
      )}

      <div className={styles.tabsBar}>
        <SegmentedControl
          roleMode="tablist"
          label={t('pages.title')}
          options={tabOptions}
          value={effectiveTab}
          onChange={(next) => {
            controller.setTab(next);
          }}
        />
      </div>

      <div
        ref={scrollBodyRef}
        className={styles.drawerBody}
        onScroll={(ev) => {
          setScrollTop(ev.currentTarget.scrollTop);
        }}
        onDragOver={(ev) => {
          if (draggedPageId.current !== null && hasPageDragType(ev, true)) {
            ev.preventDefault();
            dragPointerYRef.current = ev.clientY;
            ensureDragAutoScroll();
          }
        }}
        onDragLeave={(ev) => {
          const next = ev.relatedTarget;
          if (!(next instanceof Node) || !ev.currentTarget.contains(next)) {
            stopDragAutoScroll();
          }
        }}
        onDrop={() => {
          stopDragAutoScroll();
        }}
      >
        {effectiveTab === 'pages' && (
          <div
            ref={gridListRef}
            role="list"
            aria-label={t('pages.tabPages')}
            className={[styles.thumbGrid, gridColsClass].filter(Boolean).join(' ')}
            style={{
              paddingTop: `${String(startRow * rowHeight)}px`,
              paddingBottom: `${String(Math.max(0, totalRows - 1 - endRow) * rowHeight)}px`,
            }}
            onFocus={(ev) => {
              const target = ev.target;
              if (target instanceof HTMLElement) {
                const pageId = target.closest('[data-page-id]')?.getAttribute('data-page-id');
                if (pageId) {
                  focusedPageIdRef.current = pageId;
                  lastViewRef.current.focusedPageId = pageId;
                  lastViewRef.current.wasFocusedInList = true;
                }
              }
            }}
            onBlur={(ev) => {
              const next = ev.relatedTarget;
              if (next instanceof Node && !ev.currentTarget.contains(next)) {
                focusedPageIdRef.current = null;
              }
            }}
            onKeyDown={(ev: KeyboardEvent<HTMLDivElement>) => {
              const target = ev.target as HTMLElement | null;
              const idxAttr = target?.getAttribute('data-page-button-index');
              if (idxAttr === null || idxAttr === undefined) return;
              const currentIdx = Number.parseInt(idxAttr, 10);
              if (!Number.isFinite(currentIdx)) return;
              let nextIdx: number | null = null;
              if (ev.key === 'ArrowRight') nextIdx = Math.min(pages.length - 1, currentIdx + 1);
              else if (ev.key === 'ArrowLeft') nextIdx = Math.max(0, currentIdx - 1);
              else if (ev.key === 'ArrowDown')
                nextIdx = Math.min(pages.length - 1, currentIdx + cols);
              else if (ev.key === 'ArrowUp') nextIdx = Math.max(0, currentIdx - cols);
              else if (ev.key === 'Home') nextIdx = 0;
              else if (ev.key === 'End') nextIdx = pages.length - 1;
              if (nextIdx !== null) {
                ev.preventDefault();
                focusPageIndex(nextIdx);
              }
            }}
          >
            {renderedCards.map(({ page, index, pinnedOffscreen }) => (
              <PageThumbnailCard
                key={page.id}
                page={page}
                index={index}
                total={pages.length}
                active={page.id === currentPageId}
                selectMode={selectMode}
                selected={selectedIds.has(page.id)}
                pinnedOffscreen={pinnedOffscreen}
                onToggleSelect={toggleSelect}
                onSelectPage={(id) => {
                  void ctx.actions.invoke(
                    'page.goTo',
                    { screen: 'editor', source: 'menu' },
                    { pageId: id },
                  );
                }}
                onOpenMenu={handleOpenMenu}
                onDragStart={(id, ev) => {
                  if (clearDragTimerRef.current !== null) {
                    window.clearTimeout(clearDragTimerRef.current);
                    clearDragTimerRef.current = null;
                  }
                  draggedPageId.current = id;
                  setDraggingPageId(id);
                  try {
                    ev.dataTransfer.setData(PAGE_DRAG_MIME, id);
                    ev.dataTransfer.setData('text/plain', id);
                    ev.dataTransfer.effectAllowed = 'move';
                  } catch {
                    // Synthetic DragEvents in WebKit may have a null/readonly dataTransfer.
                  }
                }}
                onDragEnd={() => {
                  stopDragAutoScroll();
                  clearDraggedPage();
                }}
                onDropOnCard={(targetId, targetIdx, after, ev) => {
                  ev.preventDefault();
                  if (!hasPageDragType(ev, draggedPageId.current !== null)) return;
                  stopDragAutoScroll();
                  const transferred = readTransferredPageId(ev);
                  const sourceId =
                    transferred.length > 0 ? transferred : (draggedPageId.current ?? '');
                  clearDraggedPage();
                  if (!sourceId || sourceId === targetId) return;
                  if (!pages.some((p) => p.id === sourceId)) return;
                  const beforePageId = after ? (pages[targetIdx + 1]?.id ?? null) : targetId;
                  if (beforePageId === sourceId) return;
                  void ctx.actions.invoke(
                    'page.reorder',
                    { screen: 'editor', source: 'gesture' },
                    { pageId: sourceId, beforePageId },
                  );
                }}
              />
            ))}
            {showEndDropCard && (
              <div
                role="listitem"
                className={styles.thumbCard}
                data-testid="navigator-end-drop"
                onDragOver={(ev) => {
                  ev.preventDefault();
                }}
                onDrop={(ev) => {
                  ev.preventDefault();
                  if (!hasPageDragType(ev, draggedPageId.current !== null)) return;
                  stopDragAutoScroll();
                  const transferred = readTransferredPageId(ev);
                  const sourceId =
                    transferred.length > 0 ? transferred : (draggedPageId.current ?? '');
                  clearDraggedPage();
                  if (sourceId && pages.some((p) => p.id === sourceId)) {
                    void ctx.actions.invoke(
                      'page.reorder',
                      { screen: 'editor', source: 'gesture' },
                      { pageId: sourceId, beforePageId: null },
                    );
                  }
                }}
              >
                <button
                  type="button"
                  className={styles.thumbButton}
                  aria-label={t('editor.addPage')}
                  onClick={() => {
                    void ctx.actions.invoke('page.insertAfter', {
                      screen: 'editor',
                      source: 'menu',
                    });
                  }}
                >
                  <Icon name="plus" size="lg" />
                </button>
              </div>
            )}
          </div>
        )}

        {effectiveTab === 'outlines' && (
          <div className={styles.listStack}>
            {outlineEntries.length === 0 ? (
              <EmptyState
                icon="list"
                title={t('pages.emptyOutlinesTitle')}
                body={t('pages.emptyOutlinesBody')}
              />
            ) : (
              outlineEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={styles.outlineRow}
                  style={{ paddingInlineStart: `${String(12 + Math.min(4, entry.level) * 16)}px` }}
                  onClick={() => {
                    void ctx.actions.invoke(
                      'page.goTo',
                      { screen: 'editor', source: 'menu' },
                      { pageId: entry.pageId, recordReturn: true },
                    );
                    ctx.announce(
                      t('pages.jumpedToOutline', {
                        page: formatNumber(entry.pageNumber),
                        title: entry.title,
                      }),
                    );
                  }}
                >
                  <span>{entry.title}</span>
                  <Badge icon="file-text">{formatNumber(entry.pageNumber)}</Badge>
                </button>
              ))
            )}
          </div>
        )}

        {effectiveTab === 'bookmarks' && (
          <div className={styles.listStack}>
            {bookmarkedPages.length === 0 ? (
              <EmptyState
                icon="bookmark"
                title={t('pages.emptyBookmarksTitle')}
                body={t('pages.emptyBookmarksBody')}
              />
            ) : (
              bookmarkedPages.map(({ page, pageNumber }) => {
                const isEditing = editingBookmarkId === page.id;
                return (
                  <div key={page.id} className={styles.bookmarkRow}>
                    <div className={styles.bookmarkRowHeader}>
                      <Button
                        variant="ghost"
                        icon="bookmark-check"
                        onClick={() => {
                          void ctx.actions.invoke(
                            'page.goTo',
                            { screen: 'editor', source: 'menu' },
                            { pageId: page.id, recordReturn: true },
                          );
                        }}
                      >
                        {page.bookmarkLabel && page.bookmarkLabel.length > 0
                          ? t('pages.bookmarkRowNamed', {
                              page: formatNumber(pageNumber),
                              label: page.bookmarkLabel,
                            })
                          : t('editor.pageIndicator', {
                              current: formatNumber(pageNumber),
                              total: formatNumber(pages.length),
                            })}
                      </Button>
                      {!readOnly && (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            if (isEditing) {
                              setBookmarkLabel(ctx, page.id, bookmarkDraft);
                              setEditingBookmarkId(null);
                            } else {
                              setEditingBookmarkId(page.id);
                              setBookmarkDraft(page.bookmarkLabel ?? '');
                            }
                          }}
                        >
                          {isEditing ? t('common.done') : t('pages.change')}
                        </Button>
                      )}
                    </div>
                    {isEditing && (
                      <TextField
                        label={t('pages.bookmarkLabelTitle')}
                        placeholder={t('pages.bookmarkLabelPlaceholder')}
                        maxLength={120}
                        value={bookmarkDraft}
                        onChange={(ev) => {
                          setBookmarkDraft(ev.currentTarget.value);
                        }}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {menuState &&
        createPortal(
          (() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const edge = 12;
            const gap = 4;
            const menuH = Math.min(menuState.measuredHeight, Math.max(120, vh - edge * 2));
            const basePos = computePopoverPosition(
              menuState.anchor,
              hand,
              vw,
              vh,
              244,
              'below',
              menuH,
            );
            const roomBelow = vh - edge - (menuState.anchor.bottom + gap);
            const roomAbove = menuState.anchor.top - gap - edge;
            let top: number;
            if (roomBelow >= menuH) {
              top = menuState.anchor.bottom + gap;
            } else if (roomAbove >= menuH) {
              top = menuState.anchor.top - gap - menuH;
            } else {
              top = Math.max(edge, Math.min(vh - edge - menuH, menuState.anchor.bottom + gap));
            }
            return (
              <div
                ref={menuPopoverRef}
                className={styles.inlineMenuPopover}
                style={{
                  insetInlineStart: basePos.insetInlineStart,
                  top: `${String(Math.round(top))}px`,
                  maxHeight: `${String(Math.max(120, vh - edge * 2))}px`,
                }}
              >
                <ContextMenu
                  open
                  onClose={() => {
                    setMenuState(null);
                  }}
                  label={t('pages.actionsForPage', { page: formatNumber(menuState.index + 1) })}
                  groups={menuGroups}
                />
              </div>
            );
          })(),
          menuState.portalTarget?.isConnected ? menuState.portalTarget : document.body,
        )}
    </>
  );

  const footerContent = selectMode ? (
    <div className={styles.drawerFooter}>
      <span className={styles.caption}>
        {selectedIds.size > 0
          ? t('library.selectedCount', { count: formatNumber(selectedIds.size) })
          : t('pages.selectHint')}
      </span>
      <div className={styles.footerGroup}>
        <Button
          variant="secondary"
          disabled={readOnly || selectedIds.size === 0}
          onClick={() => {
            const ids = [...selectedIds];
            setSelectMode(false);
            setSelectedIds(new Set());
            void ctx.actions.invoke(
              'page.duplicate',
              { screen: 'editor', source: 'menu' },
              { pageIds: ids },
            );
          }}
        >
          {t('library.duplicate')}
        </Button>
        {hasExportPages && (
          <Button
            variant="secondary"
            disabled={selectedIds.size === 0}
            onClick={() => {
              void ctx.actions.invoke(
                'export.pages',
                { screen: 'editor', source: 'menu' },
                { pageIds: [...selectedIds] },
              );
            }}
          >
            {t('library.exportShort')}
          </Button>
        )}
        <Button
          variant="dangerSolid"
          disabled={readOnly || selectedIds.size === 0 || selectedIds.size >= pages.length}
          onClick={() => {
            const ids = [...selectedIds];
            setSelectMode(false);
            setSelectedIds(new Set());
            void ctx.actions.invoke(
              'page.delete',
              { screen: 'editor', source: 'menu' },
              { pageIds: ids },
            );
          }}
        >
          {t('common.delete')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setSelectMode(false);
            setSelectedIds(new Set());
          }}
        >
          {t('common.done')}
        </Button>
      </div>
    </div>
  ) : (
    <div className={styles.drawerFooter}>
      <Button
        variant="primary"
        icon="file-plus"
        disabled={readOnly}
        onClick={() => {
          void ctx.actions.invoke('page.insertAfter', { screen: 'editor', source: 'menu' });
        }}
      >
        {t('editor.addPage')}
      </Button>
      <div className={styles.footerGroup}>
        <Button
          variant="secondary"
          disabled={pages.length === 0}
          onClick={() => {
            setSelectMode(true);
            setSelectedIds(new Set());
          }}
        >
          {t('library.select')}
        </Button>
        <IconButton
          icon="notebook"
          label={t('editor.paperTemplate')}
          disabled={readOnly}
          onClick={() => {
            void ctx.actions.invoke('page.paperTemplate', { screen: 'editor', source: 'menu' });
          }}
        />
      </div>
    </div>
  );

  if (isDrawerMode) {
    return (
      <>
        <div
          className={styles.drawerScrim}
          onMouseDown={closeNavigator}
          onPointerDown={closeNavigator}
          onClick={closeNavigator}
          data-testid="page-navigator-scrim"
        />
        <div
          ref={drawerRef}
          role="dialog"
          aria-label={t('pages.title')}
          tabIndex={-1}
          className={[styles.drawer, hand === 'left' ? styles.drawerLeftHand : '']
            .filter(Boolean)
            .join(' ')}
          data-testid="page-navigator-drawer"
          data-hand={hand}
        >
          <div className={styles.drawerHeader}>
            <h2 className={styles.drawerTitle}>{t('pages.title')}</h2>
            <div className={styles.headerActions}>
              <IconButton
                icon="file-text"
                label={t('pages.goToPage')}
                onClick={() => {
                  setGoToOpen((v) => !v);
                }}
              />
              <IconButton
                icon="layout-grid"
                label={t('pages.expandGrid')}
                onClick={() => {
                  controller.setGridOpen(true);
                }}
              />
              <IconButton icon="x" label={t('pages.closeNavigator')} onClick={closeNavigator} />
            </div>
          </div>
          {bodyContent}
          {footerContent}
        </div>
      </>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={closeNavigator}
      title={t('pages.title')}
      detent="large"
      compact={widthClass === 'compact'}
      className={gridOpen ? (styles.gridSheet ?? '') : ''}
      leadingAction={
        gridOpen ? (
          <IconButton
            icon="panel-right"
            label={t('pages.collapseGrid')}
            onClick={() => {
              controller.setGridOpen(false);
            }}
          />
        ) : undefined
      }
      trailingAction={
        <div className={styles.headerActions}>
          <IconButton
            icon="file-text"
            label={t('pages.goToPage')}
            onClick={() => {
              setGoToOpen((v) => !v);
            }}
          />
          {!gridOpen && (
            <IconButton
              icon="layout-grid"
              label={t('pages.expandGrid')}
              onClick={() => {
                controller.setGridOpen(true);
              }}
            />
          )}
          <IconButton icon="x" label={t('pages.closeNavigator')} onClick={closeNavigator} />
        </div>
      }
      footer={footerContent}
    >
      <div className={gridOpen ? styles.gridSheetBody : styles.sheetBodyInner}>{bodyContent}</div>
    </Sheet>
  );
}
