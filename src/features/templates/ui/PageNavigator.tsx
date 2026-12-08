import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type JSX,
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
  useOverlayBehavior,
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
import { getActiveThumbnailService } from '../runtime';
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

function PageThumbnailCard({
  page,
  index,
  total,
  active,
  selectMode,
  selected,
  onToggleSelect,
  onSelectPage,
  onOpenMenu,
  onDragStart,
  onDropBefore,
}: {
  readonly page: PageEntry;
  readonly index: number;
  readonly total: number;
  readonly active: boolean;
  readonly selectMode: boolean;
  readonly selected: boolean;
  readonly onToggleSelect: (pageId: string) => void;
  readonly onSelectPage: (pageId: string) => void;
  readonly onOpenMenu: (page: PageEntry, index: number, ev: MouseEvent<HTMLButtonElement>) => void;
  readonly onDragStart: (pageId: string, ev: DragEvent<HTMLElement>) => void;
  readonly onDropBefore: (targetPageId: string, ev: DragEvent<HTMLElement>) => void;
}): JSX.Element {
  const service = getActiveThumbnailService();

  useEffect(() => {
    service?.requestPage(page);
  }, [service, page]);

  const thumb = useSyncExternalStore(
    (cb) => (service ? service.subscribe(page.id, cb) : noopSubscribe()),
    () => (service ? service.get(page.id) : null),
    () => null,
  );

  const pageNum = index + 1;
  const numStr = formatNumber(pageNum);

  return (
    <div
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
      onDragOver={(ev) => {
        ev.preventDefault();
      }}
      onDrop={(ev) => {
        onDropBefore(page.id, ev);
      }}
      data-page-id={page.id}
    >
      <button
        type="button"
        className={styles.thumbButton}
        aria-current={active ? 'page' : undefined}
        aria-label={t('editor.pageIndicator', { current: numStr, total: formatNumber(total) })}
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
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [goToOpen, setGoToOpen] = useState(false);
  const [goToValue, setGoToValue] = useState('');
  const [menuState, setMenuState] = useState<{
    readonly page: PageEntry;
    readonly index: number;
    readonly top: number;
    readonly left: number;
  } | null>(null);
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkDraft, setBookmarkDraft] = useState('');
  const draggedPageId = useRef<string | null>(null);

  const pagesVersion = useSyncExternalStore(
    (cb) => ctx.pages.subscribe(cb),
    () => {
      const list = ctx.pages.list();
      return `${list.map((p) => `${p.id}:${p.order}:${p.paper}:${String(p.bookmarked)}:${p.bookmarkLabel ?? ''}`).join('|')}@${ctx.pages.currentId() ?? ''}`;
    },
    () => '',
  );

  const pages = useMemo(() => {
    return pagesVersion.length >= 0 ? ctx.pages.list() : [];
  }, [ctx, pagesVersion]);

  const currentPageId = ctx.pages.currentId();
  const viewportSnap = useSyncExternalStore(
    (cb) => engine.subscribe('viewport', cb),
    () => engine.getSnapshot('viewport'),
    () => engine.getSnapshot('viewport'),
  );
  const statusSnap = useSyncExternalStore(
    (cb) => engine.subscribe('status', cb),
    () => engine.getSnapshot('status'),
    () => engine.getSnapshot('status'),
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

  const isDrawerMode =
    !gridOpen && (widthClass === 'regular' || widthClass === 'expanded' || widthClass === 'wide');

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
    const rect = ev.currentTarget.getBoundingClientRect();
    const menuW = 240;
    const left = Math.max(12, Math.min(window.innerWidth - menuW - 12, rect.right - menuW));
    const top = Math.max(12, Math.min(window.innerHeight - 360, rect.bottom + 4));
    setMenuState({ page, index, top, left });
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
              icon: 'arrow-up-down',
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
              icon: 'arrow-up-down',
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
                    label: ctx.actions.get('page.clear')?.title ?? 'Clear page',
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

      <div className={styles.drawerBody}>
        {effectiveTab === 'pages' && (
          <div className={[styles.thumbGrid, gridColsClass].filter(Boolean).join(' ')}>
            {pages.map((page, index) => (
              <PageThumbnailCard
                key={page.id}
                page={page}
                index={index}
                total={pages.length}
                active={page.id === currentPageId}
                selectMode={selectMode}
                selected={selectedIds.has(page.id)}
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
                  draggedPageId.current = id;
                  ev.dataTransfer.setData('text/plain', id);
                  ev.dataTransfer.effectAllowed = 'move';
                }}
                onDropBefore={(targetId, ev) => {
                  ev.preventDefault();
                  const sourceId = draggedPageId.current ?? ev.dataTransfer.getData('text/plain');
                  draggedPageId.current = null;
                  if (sourceId && sourceId !== targetId) {
                    void ctx.actions.invoke(
                      'page.reorder',
                      { screen: 'editor', source: 'gesture' },
                      { pageId: sourceId, beforePageId: targetId },
                    );
                  }
                }}
              />
            ))}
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
                          ? `${formatNumber(pageNumber)} · ${page.bookmarkLabel}`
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
          <div
            className={styles.inlineMenuPopover}
            style={{ top: `${String(menuState.top)}px`, left: `${String(menuState.left)}px` }}
          >
            <ContextMenu
              open
              onClose={() => {
                setMenuState(null);
              }}
              label={t('pages.actionsForPage', { page: formatNumber(menuState.index + 1) })}
              groups={menuGroups}
            />
          </div>,
          document.body,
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
      {bodyContent}
    </Sheet>
  );
}
