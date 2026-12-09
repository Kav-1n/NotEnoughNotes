import { useMemo, useState, type JSX } from 'react';
import { Wordmark } from '@/ui/brand';
import { Icon } from '@/ui/icons';
import '@/ui/strings/registerEditor';
import {
  ContextMenu,
  Dialog,
  EmptyState,
  Popover,
  ProgressIndicator,
  Sheet,
  ToastPill,
  type SheetDetent,
  type WritingHand,
} from '@/ui/overlays';
import { PaperPreview } from '@/ui/paper';
import {
  Badge,
  Button,
  ColorSwatch,
  IconButton,
  KbdKeycap,
  ListRow,
  SearchField,
  SegmentedControl,
  Slider,
  StatusPill,
  Stepper,
  Switch,
  TagChip,
  TextField,
  ToolButton,
} from '@/ui/primitives';
import {
  ReconnectChip,
  SafetyBanner,
  SaveIndicator,
  StorageFullSheet,
  SyncStatusIndicator,
  type SyncIndicatorState,
} from '@/ui/status';
import { t } from '@/ui/strings';
import {
  EditorChrome,
  type DockPosition,
  type MoreRowItem,
  type PuckCorner,
  type ToolbarItem,
} from '@/ui/toolbar';
import { useLargeText, useViewportSize } from '../layout';
import type { ScreenComponentProps } from '../router';
import { Splash } from '../splash';
import styles from './Gallery.module.css';

function buildGalleryToolbarItems(activeTool: string): readonly ToolbarItem[] {
  return [
    { id: 'back', slot: 'back', label: t('nav.backToLibrary'), icon: 'chevron-left' },
    {
      id: 'pen',
      slot: 'pen',
      label: t('editor.toolPen'),
      icon: 'fountain-pen',
      pressed: activeTool === 'pen',
      inkColor: 'var(--ink-lavender)',
      ariaKeyShortcuts: 'P',
    },
    {
      id: 'highlighter',
      slot: 'highlighter',
      label: t('editor.toolHighlighter'),
      icon: 'highlighter',
      pressed: activeTool === 'highlighter',
      inkColor: 'var(--hl-yellow)',
      ariaKeyShortcuts: 'H',
    },
    {
      id: 'eraser',
      slot: 'eraser',
      label: t('editor.toolEraser'),
      icon: 'eraser',
      pressed: activeTool === 'eraser',
      ariaKeyShortcuts: 'E',
    },
    {
      id: 'lasso',
      slot: 'lasso',
      label: t('editor.toolLasso'),
      icon: 'lasso',
      pressed: activeTool === 'lasso',
      ariaKeyShortcuts: 'L',
    },
    {
      id: 'shapes',
      slot: 'shapes',
      label: t('editor.toolShapes'),
      icon: 'shapes',
      pressed: activeTool === 'shapes',
      ariaKeyShortcuts: 'S',
    },
    {
      id: 'text',
      slot: 'text',
      label: t('editor.toolText'),
      icon: 'type',
      pressed: activeTool === 'text',
      ariaKeyShortcuts: 'T',
    },
    { id: 'image', slot: 'image', label: t('editor.toolImage'), icon: 'image-plus' },
    {
      id: 'previousTool',
      slot: 'previousTool',
      label: t('editor.previousTool'),
      icon: 'arrow-left-right',
      menu: true,
      ariaKeyShortcuts: 'X',
    },
    {
      id: 'preset1',
      slot: 'preset1',
      label: t('editor.toolBallpoint'),
      icon: 'ballpoint-pen',
      menu: true,
    },
    { id: 'preset2', slot: 'preset2', label: t('editor.toolFountain'), icon: 'fountain-pen' },
    { id: 'preset3', slot: 'preset3', label: t('editor.toolHighlighter'), icon: 'highlighter' },
    { id: 'preset4', slot: 'preset4', label: t('editor.toolFineliner'), icon: 'pen' },
    {
      id: 'undo',
      slot: 'undo',
      label: t('editor.undo'),
      icon: 'undo-2',
      ariaKeyShortcuts: 'Meta+Z',
    },
    {
      id: 'redo',
      slot: 'redo',
      label: t('editor.redo'),
      icon: 'redo-2',
      ariaKeyShortcuts: 'Shift+Meta+Z',
    },
    { id: 'record', slot: 'record', label: t('editor.recordAudio'), icon: 'mic' },
    { id: 'addPage', slot: 'addPage', label: t('editor.addPage'), icon: 'file-plus' },
    {
      id: 'pageNavigator',
      slot: 'pageNavigator',
      label: t('pages.title'),
      icon: 'panel-right',
    },
    { id: 'share', slot: 'share', label: t('editor.shareExport'), icon: 'share' },
    {
      id: 'focus',
      slot: 'focus',
      label: t('editor.focusMode'),
      icon: 'focus-mode',
      ariaKeyShortcuts: 'Meta+.',
    },
    { id: 'more', slot: 'more', label: t('editor.more'), icon: 'ellipsis' },
  ];
}

function PrimitivesFixture(): JSX.Element {
  const [seg, setSeg] = useState<'top' | 'bottom' | 'left' | 'right'>('top');
  const [checked, setChecked] = useState(true);
  const [sliderVal, setSliderVal] = useState(4);
  const [stepVal, setStepVal] = useState(100);
  const [query, setQuery] = useState('');
  const [titleVal, setTitleVal] = useState('');
  const [selectedSwatch, setSelectedSwatch] = useState('lavender');
  const [tagSelected, setTagSelected] = useState(true);

  return (
    <main id="nen-main" tabIndex={-1} className={styles.galleryMain}>
      <h1 className={styles.heading}>{t('nav.allNotebooks')}</h1>

      <section className={styles.section}>
        <div className={styles.row}>
          <Button variant="primary" pill icon="plus">
            {t('library.newNotebook')}
          </Button>
          <Button variant="secondary">{t('common.cancel')}</Button>
          <Button variant="ghostAccent">{t('common.done')}</Button>
          <Button variant="danger">{t('library.deleteNow')}</Button>
          <IconButton icon="settings" label={t('nav.settings')} variant="subtle" />
          <ToolButton
            icon="fountain-pen"
            label={t('editor.toolPen')}
            selected
            inkColor="var(--ink-lavender)"
          />
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.row}>
          <SegmentedControl
            label={t('editor.dockToolbar')}
            value={seg}
            onChange={setSeg}
            options={[
              { value: 'top', label: t('editor.dockTop') },
              { value: 'bottom', label: t('editor.dockBottom') },
              { value: 'left', label: t('editor.dockLeft') },
              { value: 'right', label: t('editor.dockRight') },
            ]}
          />
          <Switch
            checked={checked}
            onChange={setChecked}
            label={t('settings.reduceTransparency')}
          />
          <Stepper
            label={t('editor.zoomLabel')}
            value={stepVal}
            min={50}
            max={400}
            step={25}
            displayValue={`${String(stepVal)}%`}
            onChange={setStepVal}
          />
        </div>
        <Slider
          label={t('toolOptions.width')}
          min={1}
          max={12}
          value={sliderVal}
          displayValue={String(sliderVal)}
          onChange={setSliderVal}
        />
        <TextField
          label={t('newNotebook.nameLabel')}
          placeholder={t('newNotebook.namePlaceholder')}
          value={titleVal}
          onChange={(ev) => {
            setTitleVal(ev.currentTarget.value);
          }}
        />
        <SearchField
          label={t('library.searchPlaceholder')}
          placeholder={t('library.searchPlaceholder')}
          value={query}
          onChange={setQuery}
        />
        <ListRow
          title={t('settings.general')}
          subtitle={t('settings.themeLabel')}
          icon="settings"
          iconBadge
          chevron
          onClick={() => undefined}
        />
      </section>

      <section className={styles.section}>
        <div className={styles.row}>
          <ColorSwatch
            color="var(--ink-lavender)"
            label={t('toolOptions.curatedColors')}
            selected={selectedSwatch === 'lavender'}
            onSelect={() => {
              setSelectedSwatch('lavender');
            }}
          />
          <ColorSwatch
            color="var(--ink-teal)"
            label={t('toolOptions.colorBlindSafe')}
            selected={selectedSwatch === 'teal'}
            onSelect={() => {
              setSelectedSwatch('teal');
            }}
          />
          <TagChip
            label={t('nav.tags')}
            count={4}
            selected={tagSelected}
            onClick={() => {
              setTagSelected(!tagSelected);
            }}
          />
          <Badge icon="lock" tone="info">
            {t('library.badgeReadOnly')}
          </Badge>
          <StatusPill icon="cloud-check" tone="success" ariaLabel={t('sync.syncedA11y')}>
            {t('sync.synced')}
          </StatusPill>
          <KbdKeycap>{t('editor.undo')}</KbdKeycap>
        </div>
      </section>
    </main>
  );
}

function OverlayFixture({
  id,
  params,
}: {
  readonly id: string;
  readonly params: Readonly<Record<string, string>>;
}): JSX.Element {
  const [open, setOpen] = useState(true);
  const hand: WritingHand = params.hand === 'left' ? 'left' : 'right';
  const detent: SheetDetent = params.detent === 'medium' ? 'medium' : 'large';

  return (
    <main id="nen-main" tabIndex={-1} className={styles.galleryMain}>
      <h1 className={styles.heading}>{t('export.title')}</h1>
      <div className={styles.row}>
        <Button
          variant="primary"
          onClick={() => {
            setOpen(true);
          }}
        >
          {t('pages.openNavigator')}
        </Button>
      </div>

      {id === 'popover' ? (
        <Popover
          open={open}
          onClose={() => {
            setOpen(false);
          }}
          title={t('toolOptions.penTitle')}
          hand={hand}
        >
          <Button
            variant="secondary"
            onClick={() => {
              setOpen(false);
            }}
          >
            {t('common.done')}
          </Button>
        </Popover>
      ) : null}

      {id === 'sheet' ? (
        <Sheet
          open={open}
          onClose={() => {
            setOpen(false);
          }}
          title={t('export.title')}
          detent={detent}
          footer={
            <Button
              variant="primary"
              onClick={() => {
                setOpen(false);
              }}
            >
              {t('common.done')}
            </Button>
          }
        >
          <p>{t('export.noWatermarkNote')}</p>
        </Sheet>
      ) : null}

      {id === 'menu' ? (
        <ContextMenu
          open={open}
          onClose={() => {
            setOpen(false);
          }}
          label={t('editor.more')}
          groups={[
            {
              id: 'edit',
              label: t('editor.moreGroupTools'),
              items: [
                {
                  id: 'cut',
                  label: t('selection.cut'),
                  icon: 'scissors',
                  onSelect: () => undefined,
                },
                {
                  id: 'copy',
                  label: t('selection.copy'),
                  icon: 'copy',
                  onSelect: () => undefined,
                },
                {
                  id: 'delete',
                  label: t('selection.delete'),
                  icon: 'trash',
                  danger: true,
                  onSelect: () => undefined,
                },
              ],
            },
          ]}
        />
      ) : null}

      {id === 'dialog' ? (
        <Dialog
          open={open}
          destructive
          onClose={() => {
            setOpen(false);
          }}
          onConfirm={() => {
            setOpen(false);
          }}
          title={t('library.emptyTrashConfirmTitle')}
          body={t('library.emptyTrashConfirmBody', { count: 3 })}
          confirmLabel={t('library.emptyTrash')}
        />
      ) : null}

      {id === 'toast' ? (
        <ToastPill
          open={open}
          inline
          tone="warning"
          message={t('sync.movedToTrashToast', { title: t('nav.allNotebooks') })}
          action={{ label: t('library.restore'), onAction: () => undefined }}
          onDismiss={() => {
            setOpen(false);
          }}
        />
      ) : null}

      {id === 'empty' ? (
        <EmptyState
          icon="folder-open"
          title={t('library.emptyFolderTitle')}
          body={t('library.emptyFolderBody')}
          actions={<Button variant="primary">{t('library.newNotebook')}</Button>}
        />
      ) : null}

      {id === 'progress' ? (
        <section className={styles.section}>
          <ProgressIndicator label={t('search.indexing')} value={65} showLabel />
          <ProgressIndicator label={t('sync.syncing')} />
        </section>
      ) : null}
    </main>
  );
}

function StatusFixture({ id }: { readonly id: string }): JSX.Element {
  const [sheetOpen, setSheetOpen] = useState(id === 'storage-full');

  return (
    <main id="nen-main" tabIndex={-1} className={styles.galleryMain}>
      <h1 className={styles.heading}>{t('sync.panelTitle')}</h1>

      {id === 'save' ? (
        <section className={styles.section}>
          <div className={styles.row}>
            <SaveIndicator state="saved" verbose />
            <SaveIndicator state="saving" />
            <SaveIndicator state="error" />
          </div>
        </section>
      ) : null}

      {id === 'cant-save' ? (
        <SafetyBanner
          variant={{
            kind: 'cantSave',
            onExportNotebook: () => undefined,
            onRetry: () => undefined,
          }}
        />
      ) : null}

      {id === 'storage-almost-full' ? (
        <SafetyBanner
          variant={{
            kind: 'storageAlmostFull',
            freeBytes: 120_000_000,
            onManageStorage: () => undefined,
            onDismiss: () => undefined,
          }}
        />
      ) : null}

      {id === 'update-ready' ? (
        <SafetyBanner
          variant={{
            kind: 'updateReady',
            onReload: () => undefined,
            onLater: () => undefined,
          }}
        />
      ) : null}

      {id === 'read-only' ? (
        <SafetyBanner
          variant={{
            kind: 'readOnly',
            onExportPdf: () => undefined,
          }}
        />
      ) : null}

      {id === 'another-tab' ? (
        <SafetyBanner
          variant={{
            kind: 'anotherTab',
            onReload: () => undefined,
          }}
        />
      ) : null}

      {id === 'notice' ? (
        <section className={styles.section}>
          <SafetyBanner
            variant={{
              kind: 'notice',
              id: 'b11w.updateRequired',
              tone: 'info',
              icon: 'info',
              title: t('sync.notebookUpdateRequired'),
            }}
          />
          <SafetyBanner
            variant={{
              kind: 'notice',
              id: 'b8.resume',
              tone: 'warning',
              icon: 'mic-off',
              title: t('audio.resumeBannerTitle'),
              body: t('audio.resumeBannerBody'),
              actions: [
                { label: t('audio.resumeBannerCta'), onPress: () => undefined },
                { label: t('common.dismiss'), onPress: () => undefined },
              ],
            }}
          />
          <SafetyBanner
            variant={{
              kind: 'notice',
              id: 'b11w.quarantined',
              tone: 'danger',
              icon: 'cloud-exclamation-point',
              title: t('sync.quarantinedTitle', { title: t('newNotebook.namePlaceholder') }),
              body: t('sync.quarantinedBody'),
              actions: [{ label: t('sync.retryNow'), onPress: () => undefined }],
            }}
          />
        </section>
      ) : null}

      {id === 'storage-full' ? (
        <>
          <Button
            variant="primary"
            onClick={() => {
              setSheetOpen(true);
            }}
          >
            {t('state.manageStorage')}
          </Button>
          <StorageFullSheet
            open={sheetOpen}
            onClose={() => {
              setSheetOpen(false);
            }}
            onEmptyTrash={() => undefined}
            onRemoveModel={() => undefined}
            onExportNotebook={() => undefined}
          />
        </>
      ) : null}

      {id === 'reconnect' ? (
        <div className={styles.row}>
          <ReconnectChip presentation="chipFull" onReconnect={() => undefined} />
          <ReconnectChip presentation="chipShort" onReconnect={() => undefined} />
          <ReconnectChip presentation="icon" onReconnect={() => undefined} />
        </div>
      ) : null}

      {id === 'sync' ? (
        <section className={styles.section}>
          <div className={styles.row}>
            <SyncStatusIndicator
              state="synced"
              presentation="chipFull"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator
              state="syncing"
              presentation="chipFull"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator
              state="offline"
              pendingCount={4}
              presentation="chipFull"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator
              state="reconnect"
              presentation="chipFull"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator
              state="error"
              presentation="chipFull"
              onActivate={() => undefined}
            />
          </div>
          <div className={styles.row}>
            <SyncStatusIndicator
              state="reconnect"
              presentation="chipShort"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator
              state="error"
              presentation="chipShort"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator state="synced" presentation="icon" onActivate={() => undefined} />
            <SyncStatusIndicator
              state="reconnect"
              presentation="icon"
              onActivate={() => undefined}
            />
            <SyncStatusIndicator state="error" presentation="icon" onActivate={() => undefined} />
          </div>
          <SyncStatusIndicator
            state="offline"
            pendingCount={4}
            presentation="moreRow"
            onActivate={() => undefined}
          />
        </section>
      ) : null}
    </main>
  );
}

function ToolbarFixture({
  params,
}: {
  readonly params: Readonly<Record<string, string>>;
}): JSX.Element {
  const { width, height } = useViewportSize();
  const largeText = useLargeText();
  const [focusMode, setFocusMode] = useState(params.focus === '1');
  const [activeTool, setActiveTool] = useState('pen');
  const [moreOpen, setMoreOpen] = useState(params.more === '1');
  const [itemMenuId, setItemMenuId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);

  const syncParam = params.sync;
  const syncState: SyncIndicatorState =
    syncParam === 'off' ||
    syncParam === 'syncing' ||
    syncParam === 'synced' ||
    syncParam === 'offline' ||
    syncParam === 'reconnect' ||
    syncParam === 'error'
      ? syncParam
      : 'synced';

  const dockParam = params.dock;
  const initialDock: DockPosition =
    dockParam === 'bottom' || dockParam === 'left' || dockParam === 'right' ? dockParam : 'top';
  const [dock, setDock] = useState<DockPosition>(initialDock);
  const [puckCorner, setPuckCorner] = useState<PuckCorner | undefined>(undefined);
  const hand: WritingHand = params.hand === 'left' ? 'left' : 'right';
  const title =
    params.title === 'long' ? t('settings.aboutTagline') : t('newNotebook.namePlaceholder');

  const items = useMemo(() => buildGalleryToolbarItems(activeTool), [activeTool]);
  const moreExtraItems: readonly MoreRowItem[] = useMemo(
    () => [
      {
        id: 'dockToolbar',
        label: t('editor.dockToolbar'),
        icon: 'dock',
        group: 'tools',
      },
      {
        id: 'help.shortcuts',
        label: t('shortcuts.title'),
        icon: 'keyboard',
        group: 'help',
        ariaKeyShortcuts: 'Meta+/',
      },
    ],
    [],
  );

  return (
    <>
      <section aria-label={t('editor.controlsLabel')}>
        <EditorChrome
          width={width}
          height={height}
          items={items}
          title={title}
          syncState={syncState}
          syncSlot={(presentation, rovingProps) => (
            <SyncStatusIndicator
              state={syncState}
              pendingCount={4}
              presentation={presentation}
              onActivate={() => undefined}
              {...rovingProps}
            />
          )}
          statusRow={
            <SyncStatusIndicator
              state={syncState}
              pendingCount={4}
              presentation="moreRow"
              onActivate={() => undefined}
            />
          }
          focusMode={focusMode}
          longPressMs={450}
          onExitFocus={() => {
            setFocusMode(false);
          }}
          onOpenFocusMenu={() => {
            setMoreOpen(true);
          }}
          activeInkColor="var(--ink-lavender)"
          {...(puckCorner !== undefined ? { puckCorner } : {})}
          onPuckDragEnd={setPuckCorner}
          dock={dock}
          onDockDragEnd={setDock}
          hand={hand}
          largeText={largeText}
          moreOpen={moreOpen}
          onMoreOpenChange={setMoreOpen}
          moreExtraItems={moreExtraItems}
          zoomPercent={zoom}
          onZoomChange={setZoom}
          onFind={() => undefined}
          onItemMenu={(id) => {
            setItemMenuId(id);
          }}
          onActivate={(id) => {
            if (id === 'focus') {
              setFocusMode(true);
              return;
            }
            if (
              id === 'pen' ||
              id === 'highlighter' ||
              id === 'eraser' ||
              id === 'lasso' ||
              id === 'shapes' ||
              id === 'text'
            ) {
              setActiveTool(id);
            }
          }}
          pageIndicator={
            <button
              type="button"
              className={styles.pagePill}
              aria-label={t('editor.pageIndicatorA11y', { current: 3, total: 8 })}
            >
              <Icon name="panel-right" size="sm" />
              <span>
                <bdi>{t('editor.pageIndicator', { current: 3, total: 8 })}</bdi>
              </span>
            </button>
          }
        />
      </section>
      <main
        id="nen-main"
        tabIndex={-1}
        aria-label={t('a11y.notebookCanvas')}
        className={styles.editorStage}
      >
        <h1 className={styles.srOnly}>{title}</h1>
        <div className={styles.editorPaper} data-paper="white" aria-hidden="true" />
        {itemMenuId !== null ? (
          <div className={styles.itemMenuAnchor} data-testid="nen-gallery-item-menu">
            <ContextMenu
              open
              onClose={() => {
                setItemMenuId(null);
              }}
              label={t('editor.moreGroupTools')}
              groups={[
                {
                  id: 'preset-actions',
                  label: t('editor.moreGroupTools'),
                  items: [
                    {
                      id: 'rename',
                      label: t('library.rename'),
                      icon: 'pencil',
                      onSelect: () => undefined,
                    },
                    {
                      id: 'remove',
                      label: t('common.delete'),
                      icon: 'trash',
                      danger: true,
                      onSelect: () => undefined,
                    },
                  ],
                },
              ]}
              bottomSlot={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setItemMenuId(null);
                  }}
                >
                  {t('common.done')}
                </Button>
              }
            />
          </div>
        ) : null}
      </main>
    </>
  );
}

function PaperFixture(): JSX.Element {
  return (
    <main id="nen-main" tabIndex={-1} className={styles.galleryMain}>
      <h1 className={styles.heading}>{t('newNotebook.paperLabel')}</h1>
      <div className={styles.paperGrid}>
        <PaperPreview paper="white" template="lined" showMargin />
        <PaperPreview paper="ivory" template="grid" />
        <PaperPreview paper="lavenderMist" template="dot" />
        <PaperPreview paper="dark" template="cornell" />
        <PaperPreview paper="oled" template="blank" />
      </div>
    </main>
  );
}

function WordmarkFixture(): JSX.Element {
  return (
    <main id="nen-main" tabIndex={-1} className={styles.galleryMain}>
      <h1 className={styles.heading}>{t('settings.about')}</h1>
      <section className={styles.section}>
        <Wordmark variant="inline" />
      </section>
      <section className={styles.section}>
        <Wordmark variant="compact" />
      </section>
      <section className={styles.section}>
        <Wordmark variant="hero" />
      </section>
    </main>
  );
}

/**
 * E2E-only UI-kit gallery screen (`#/__gallery/<fixture>`, U1 §15).
 * Dynamically imported solely when `import.meta.env.MODE === 'e2e'`, never bundled in production `dist/`.
 */
export default function GalleryScreen({ route }: ScreenComponentProps): JSX.Element {
  const fixture = route.kind === 'gallery' ? route.fixture : 'primitives';
  const params = route.kind === 'gallery' && route.params ? route.params : {};

  if (fixture === 'primitives') {
    return <PrimitivesFixture />;
  }
  if (fixture.startsWith('overlays/')) {
    const id = fixture.slice('overlays/'.length);
    return <OverlayFixture key={id} id={id} params={params} />;
  }
  if (fixture.startsWith('status/')) {
    const id = fixture.slice('status/'.length);
    return <StatusFixture key={id} id={id} />;
  }
  if (fixture === 'toolbar') {
    const toolbarKey = `${params.focus ?? ''}:${params.dock ?? ''}:${params.more ?? ''}:${params.case ?? ''}`;
    return <ToolbarFixture key={toolbarKey} params={params} />;
  }
  if (fixture === 'splash') {
    return <Splash forceIndicator={params.slow === '1'} />;
  }
  if (fixture === 'paper') {
    return <PaperFixture />;
  }
  if (fixture === 'wordmark') {
    return <WordmarkFixture />;
  }

  return <PrimitivesFixture />;
}
