import { useEffect, useReducer, useRef, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { useAnnounce } from '@/ui/a11y';
import { ProgressIndicator } from '@/ui/overlays';
import { SafetyBanner } from '@/ui/status';
import { t } from '@/ui/strings';
import { EditorChrome, type AnchorRect } from '@/ui/toolbar';
import { useLargeText, useViewportSize, useWidthClass } from '../layout';
import { useServices } from '../services';
import { Slot } from '../slots';
import { pwaStatus } from '../pwaEvents';
import type { ScreenComponentProps } from '../router';
import { useStatusStore } from '../status';
import { mountEngine } from './mountEngine';
import { watchNotebook } from './purgeWatch';
import { toolbarItems } from './toolbarItems';
import styles from './EditorScreen.module.css';

type MountedEditor = ReturnType<typeof mountEngine>;
type EditorRoute = Extract<ScreenComponentProps['route'], { kind: 'editor' }>;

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
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const { width, height } = useViewportSize();
  const widthClass = useWidthClass();
  const largeText = useLargeText();
  const syncState = useStatusStore((s) => s.syncState);
  const library = services.library.accessor;
  const entry = library.notebooks.get(notebookId);
  const hand = services.device.get('handedness');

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
      unsubscribeTools?.();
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

  const { items, more } = toolbarItems(services.actions);
  const status = editor?.engine.getSnapshot('status');
  // Slot fills mount only against an installed engine, never the stub state before `docs.open` settles.
  const slotProps =
    editor && status?.mounted === true ? { engine: editor.engine, notebookId } : null;
  function activate(id: string, rect: AnchorRect): void {
    if (id === 'back') {
      router.navigate({ kind: 'library' });
      return;
    }
    void services.actions.invoke(id, {
      screen: 'editor',
      source: 'toolbar',
      point: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    });
  }
  function zoom(next: number): void {
    const camera = mounted.current?.runtime.camera;
    if (!camera) return;
    const action = next > Math.round(camera.zoom() * 100) ? 'view.zoomIn' : 'view.zoomOut';
    void services.actions.invoke(action, { screen: 'editor', source: 'menu' });
  }
  return (
    <section className={styles.editor}>
      <header role="banner" className={styles.chrome} aria-label={t('editor.controlsLabel')}>
        <h1 className={styles.visuallyHidden}>{entry?.title ?? t('editor.canvasLabel')}</h1>
        <EditorChrome
          width={width}
          height={height}
          items={items}
          onActivate={activate}
          title={entry?.title ?? ''}
          largeText={largeText}
          hand={hand}
          syncState={syncState}
          syncSlot={(presentation) => (
            <Slot name="editor.documentPill.sync" presentation={presentation} />
          )}
          statusRow={<Slot name="editor.more.statusRow" />}
          moreExtraItems={more}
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
        <Slot name="editor.overlay" {...slotProps} widthClass={widthClass} hand={hand} />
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
