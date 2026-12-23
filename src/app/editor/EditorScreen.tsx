import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { INPUT_CONFIG } from '@/engine/input/config';
import { DEFAULT_PEN_STYLE, parseToolbarPrefs } from '@/engine/tools/prefs';
import { useAnnounce } from '@/ui/a11y';
import { ProgressIndicator } from '@/ui/overlays';
import { SafetyBanner } from '@/ui/status';
import { t } from '@/ui/strings';
import { EditorChrome, type AnchorRect, type DockPosition, type PuckCorner } from '@/ui/toolbar';
import { useLargeText, useViewportSize, useWidthClass } from '../layout';
import { useServices } from '../services';
import { Slot } from '../slots';
import { pwaStatus } from '../pwaEvents';
import type { ScreenComponentProps } from '../router';
import { useStatusStore } from '../status';
import { mountEngine } from './mountEngine';
import { usePresentStore } from './present';
import { watchNotebook } from './purgeWatch';
import { toolsUiStore, useToolsUiStore } from './tools';
import { toolbarItems } from './toolbarItems';
import {
  saveTraceFromEditor,
  TRACE_EXPORT_ROW_ID,
  traceExportRow,
  useHudShown,
} from './hud/traceExportRow';
import styles from './EditorScreen.module.css';

type MountedEditor = ReturnType<typeof mountEngine>;
type EditorRoute = Extract<ScreenComponentProps['route'], { kind: 'editor' }>;

/** Exposes the overlay landmark only while an overlay child is mounted (Q2b A7). */
export function OverlayRegion({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [hasContent, setHasContent] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = (): void => {
      setHasContent(el.childElementCount > 0);
    };
    sync();
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(sync);
    observer.observe(el, { childList: true });
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      role={hasContent ? 'region' : undefined}
      aria-label={hasContent ? label : undefined}
    >
      {children}
    </div>
  );
}

function NotebookEditor({
  route,
  router,
}: {
  readonly route: EditorRoute;
  readonly router: ScreenComponentProps['router'];
}): JSX.Element {
  const { notebookId, pageId } = route;
  const services = useServices();
  const announce = useAnnounce();
  const host = useRef<HTMLElement>(null);
  const mounted = useRef<MountedEditor | null>(null);
  // The first `?page=` opens the engine there; a later one in the same notebook scrolls it, so undo survives.
  const routedPage = useRef(pageId);
  const [editor, setEditor] = useState<MountedEditor | null>(null);
  const [opening, showOpening] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const { width, height } = useViewportSize();
  const widthClass = useWidthClass();
  const largeText = useLargeText();
  const syncState = useStatusStore((s) => s.syncState);
  const library = services.library.accessor;
  const entry = library.notebooks.get(notebookId);
  const hand = services.device.get('handedness');
  const focusMode = useToolsUiStore((s) => s.focusMode);
  const presetFeedback = useToolsUiStore((s) => s.presetFeedback);
  const openToolPopoverId = useToolsUiStore((s) =>
    s.popover?.kind === 'tool' ? s.popover.toolId : null,
  );
  const presenting = usePresentStore((s) => s.presenting);
  const puckCornerSetting = services.device.get('toolbar.puckCorner');
  const toolbarPrefs = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
  const hudShown = useHudShown(services.device);

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let active = true;
    const isActive = () => active;
    let session: MountedEditor | undefined;
    let disposeHooks: (() => void) | undefined;
    let unsubscribeTools: (() => void) | undefined;
    showOpening(false);
    const loading = window.setTimeout(() => {
      if (active) showOpening(true);
    }, 250);
    const stop = (keep: boolean, discard = false): Promise<void> => {
      const pending = session?.close(keep, discard);
      return pending ?? Promise.resolve();
    };
    const unwatch = watchNotebook(library, notebookId, (reason) => {
      active = false;
      const finish = () => {
        router.navigate({ kind: 'library' }, { replace: true });
        announce(t(`editor.${reason}`));
      };
      // The saved view goes only once the session has stopped, so no save of its own lands after.
      const forget = () => {
        if (reason === 'notFound') return;
        const view = Object.fromEntries(
          Object.entries(services.device.get('editor.lastView')).filter(
            ([id]) => id !== notebookId,
          ),
        );
        void services.device.set('editor.lastView', view).catch((error: unknown) => {
          console.error('[editor] failed to remove saved view', error);
        });
      };
      void stop(false, reason === 'closedPurged' || reason === 'notFound')
        .then(forget, forget)
        .then(finish, finish);
    });
    const refreshActions = services.actions.subscribe(refresh);
    const refreshEntry = library.observe(refresh);
    const refreshHand = services.device.subscribe('handedness', refresh);
    const refreshPuckCorner = services.device.subscribe('toolbar.puckCorner', refresh);
    const refreshPrefs = services.prefs.accessor.observe(refresh);
    let unsubSelection: (() => void) | undefined;
    if (isActive()) {
      session = mountEngine({
        services,
        notebookId,
        pageId: routedPage.current,
        container,
        announce,
      });
      const current = session;
      mounted.current = current;
      // Tool settings change outside the action registry (B3 swaps its own in at mount): slots re-read them.
      unsubscribeTools = current.engine.subscribe('toolSettings', refresh);
      unsubSelection = current.engine.subscribe('selection', refresh);
      setEditor(current);
      void current.ready.then(
        () => {
          if (!active) return;
          window.clearTimeout(loading);
          showOpening(false);
          refresh();
          if (import.meta.env.MODE === 'e2e') {
            void import('./e2e').then(({ installEditorHooks }) => {
              if (active) disposeHooks = installEditorHooks(current);
            });
          }
        },
        (error: unknown) => {
          if (!active) return;
          console.error('[editor] failed to open notebook', error);
          router.navigate({ kind: 'library' }, { replace: true });
          announce(t('editor.notFound'));
        },
      );
    }
    return () => {
      active = false;
      window.clearTimeout(loading);
      disposeHooks?.();
      unwatch();
      refreshActions();
      refreshEntry();
      refreshHand();
      refreshPuckCorner();
      refreshPrefs();
      unsubscribeTools?.();
      unsubSelection?.();
      mounted.current = null;
      void stop(true).catch((error: unknown) => {
        console.error('[editor] failed to close notebook', error);
      });
    };
  }, [announce, library, notebookId, router, services]);

  useEffect(() => {
    const previous = routedPage.current;
    routedPage.current = pageId;
    if (pageId === undefined || pageId === previous) return;
    const current = mounted.current;
    if (!current) return;
    let live = true;
    // The layout exists only once the engine has mounted; an unknown page id scrolls nowhere.
    void current.ready.then(
      () => {
        if (live && mounted.current === current) {
          current.runtime.pages.scrollToPage(pageId, { smooth: true });
        }
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [pageId]);

  const status = editor?.engine.getSnapshot('status');
  const toolSettings = editor?.engine.getSnapshot('toolSettings');
  const selectionSnap = editor?.engine.getSnapshot('selection') as
    { readonly filtersActive?: boolean } | undefined;
  const activeToolId =
    (editor?.engine.getSnapshot('tool') as { readonly activeId?: string | null } | undefined)
      ?.activeId ??
    toolSettings?.activeId ??
    'ballpoint';
  const { items, more } = toolbarItems(services.actions, {
    mounted: status?.mounted === true,
    ...(toolSettings ? { toolSettings } : {}),
    toolbarPrefs,
    selectionFiltersActive: selectionSnap?.filtersActive === true,
    readOnly: status?.readOnly === true,
    presetFeedback,
    openToolPopoverId,
  });
  // HF6: while the diagnostics HUD shows, the More menu can save this editor's trace ring (Settings cannot reach it).
  const moreRows = hudShown ? [...more, traceExportRow()] : more;
  // Slot fills mount only against an installed engine, never the stub state before `docs.open` settles.
  const slotProps =
    editor && status?.mounted === true ? { engine: editor.engine, notebookId } : null;

  const stylesMap = toolSettings?.styles as Record<string, { readonly color?: string }> | undefined;
  const activeInkColor =
    activeToolId === 'eraser' || activeToolId === 'lasso' || activeToolId === 'laser'
      ? undefined
      : (
          stylesMap?.[
            activeToolId === 'shape' ? (toolSettings?.penType ?? 'ballpoint') : activeToolId
          ]?.color ?? DEFAULT_PEN_STYLE.color
        ).slice(0, 7);
  function activate(id: string, rect: AnchorRect): void {
    if (id === 'back') {
      router.back();
      return;
    }
    if (id === TRACE_EXPORT_ROW_ID) {
      setMoreOpen(false);
      saveTraceFromEditor(services);
      return;
    }
    const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const ctx = { screen: 'editor', source: 'toolbar', point } as const;
    const action = services.actions.get(id);
    if (id.startsWith('tool.select:') && id !== 'tool.select:laser' && action?.checked?.(ctx)) {
      toolsUiStore.openToolPopover(activeToolId, rect, false);
      return;
    }
    void services.actions.invoke(id, ctx);
  }

  function handleItemMenu(id: string, rect: AnchorRect): void {
    const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    if (id === 'tool.previous') {
      void services.actions.invoke('palette.radial', {
        screen: 'editor',
        source: 'toolbar',
        point,
      });
      return;
    }
    if (id.startsWith('preset.apply:')) {
      const n = Number(id.slice('preset.apply:'.length));
      const preset = toolSettings?.presets?.[n - 1];
      if (preset) {
        toolsUiStore.openPresetMenu(n - 1, preset.id, rect);
      }
      return;
    }
    if (id === 'tool.select:eraser' || id === 'tool.select:shape' || id === 'tool.select:text') {
      const toolId = id.slice('tool.select:'.length) as 'eraser' | 'shape' | 'text';
      toolsUiStore.openToolMenu(toolId, rect);
    }
  }

  function handleDockDragEnd(dock: DockPosition): void {
    const current = parseToolbarPrefs(services.prefs.accessor.get('toolbar'));
    services.prefs.accessor.set('toolbar', { ...current, dock });
  }

  function handlePuckDragEnd(corner: PuckCorner): void {
    void services.device.set('toolbar.puckCorner', corner).catch((error: unknown) => {
      console.error('[editor] failed to save puck corner', error);
    });
  }

  function handleOpenFocusMenu(): void {
    const resolvedCorner: PuckCorner =
      puckCornerSetting === 'auto' ? (hand === 'left' ? 'topRight' : 'topLeft') : puckCornerSetting;
    const px = resolvedCorner.endsWith('Right') ? width - 48 : 48;
    const py = resolvedCorner.startsWith('bottom') ? height - 48 : 48;
    void services.actions.invoke('palette.radial', {
      screen: 'editor',
      source: 'toolbar',
      point: { x: px, y: py },
    });
  }

  function zoom(next: number): void {
    const editor = mounted.current;
    if (!editor) return;
    // Against the percentage the stepper shows, which trails the camera until it settles.
    const shown = Math.round(editor.engine.getSnapshot('viewport').zoom * 100);
    const action = next > shown ? 'view.zoomIn' : 'view.zoomOut';
    void services.actions.invoke(action, { screen: 'editor', source: 'menu' });
  }
  return (
    <section className={styles.editor}>
      <header
        role="banner"
        className={styles.chrome}
        aria-label={t('editor.controlsLabel')}
        style={moreOpen ? { pointerEvents: 'auto' } : undefined}
      >
        <h1 className={styles.visuallyHidden}>{entry?.title ?? t('editor.canvasLabel')}</h1>
        <EditorChrome
          width={width}
          height={height}
          items={items}
          moreOpen={moreOpen}
          onMoreOpenChange={setMoreOpen}
          onActivate={activate}
          onItemMenu={handleItemMenu}
          longPressMs={INPUT_CONFIG.longPressMs.value}
          focusLongPressMs={INPUT_CONFIG.longPressMs.value}
          dock={toolbarPrefs.dock}
          onDockDragEnd={handleDockDragEnd}
          focusMode={focusMode}
          {...(presenting ? { focusLabel: t('editor.exitPresentation') } : {})}
          onExitFocus={() => {
            void services.actions.invoke('view.focusToggle', {
              screen: 'editor',
              source: 'toolbar',
            });
          }}
          onOpenFocusMenu={handleOpenFocusMenu}
          {...(activeInkColor !== undefined ? { activeInkColor } : {})}
          {...(puckCornerSetting !== 'auto' ? { puckCorner: puckCornerSetting } : {})}
          onPuckDragEnd={handlePuckDragEnd}
          title={entry?.title ?? ''}
          largeText={largeText}
          hand={hand}
          syncState={syncState}
          syncSlot={(presentation) => (
            <Slot name="editor.documentPill.sync" presentation={presentation} />
          )}
          statusRow={<Slot name="editor.more.statusRow" />}
          moreExtraItems={moreRows}
          {...(editor && {
            zoomPercent: Math.round(editor.engine.getSnapshot('viewport').zoom * 100),
            onZoomChange: zoom,
          })}
          puckAccessory={slotProps && <Slot name="editor.puckAccessory" {...slotProps} />}
          pageIndicator={
            slotProps && (
              <Slot
                name="editor.pageIndicator"
                {...slotProps}
                widthClass={widthClass}
                hand={hand}
              />
            )
          }
        />
      </header>
      <div className={styles.banners}>
        {status?.pageUnavailable && (
          <SafetyBanner
            variant={{
              kind: 'notice',
              id: 'editor.pageUnavailable',
              tone: 'warning',
              icon: 'lock',
              title: t('editor.pageUnavailableTitle'),
              body: t('editor.pageUnavailableBody'),
            }}
          />
        )}
        {status?.readOnly && (
          <SafetyBanner
            variant={{
              kind: 'notice',
              id: 'editor.readOnly',
              tone: 'warning',
              icon: 'lock',
              title: t('state.readOnlyBanner'),
              body: t('state.readOnlyBody'),
              actions: [
                {
                  label: t('state.checkUpdate'),
                  onPress: () => {
                    if (!('serviceWorker' in navigator)) return;
                    void navigator.serviceWorker
                      .getRegistration()
                      .then((registration) => registration?.update())
                      .then(() => pwaStatus.applyUpdate())
                      .catch((error: unknown) => {
                        console.error('[editor] update check failed', error);
                      });
                  },
                },
              ],
            }}
          />
        )}
        <Slot name="editor.banner" notebookId={notebookId} />
      </div>
      <main
        id="nen-main"
        ref={host}
        tabIndex={-1}
        aria-label={t('editor.canvasLabel')}
        className={styles.canvas}
      >
        <div className={styles.dockedPane}>
          {slotProps && <Slot name="editor.dockedPane" {...slotProps} />}
        </div>
      </main>
      {opening && status?.mounted !== true && (
        <div className={styles.opening}>
          <ProgressIndicator label={t('editor.opening')} />
        </div>
      )}
      {slotProps && (
        <OverlayRegion label={t('a11y.menuControls')}>
          <Slot name="editor.overlay" {...slotProps} widthClass={widthClass} hand={hand} />
        </OverlayRegion>
      )}
      {editor &&
        slotProps &&
        createPortal(<Slot name="editor.columnFooter" {...slotProps} />, editor.runtime.footer)}
    </section>
  );
}

export default function EditorScreen({ route, router }: ScreenComponentProps): JSX.Element | null {
  if (route.kind !== 'editor') return null;
  return <NotebookEditor key={route.notebookId} route={route} router={router} />;
}
