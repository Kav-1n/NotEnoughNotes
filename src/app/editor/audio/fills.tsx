/** Thin `React.lazy` wrappers around B8's editor UI; never deep-imports `features/audio`. */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type JSX,
} from 'react';
import { parseToolbarPrefs } from '@/engine/tools/prefs';
import {
  audioStateOf,
  loadAudioUi,
  measureTopFromViewportBottom,
  setBottomDockTop,
  setEditorRouteActive,
  subscribeAudio,
} from '@/features/audio';
import { formatRoute } from '@/app/router';
import { useServices } from '@/app/services/context';
import type { SlotMap } from '@/app/slots';
import type { DockPosition } from '@/ui/toolbar';
import { useToolsUiStore } from '../tools';

const LazyAudioEditorOverlay = lazy(async () => ({
  default: (await loadAudioUi()).AudioEditorOverlay,
}));

const LazyResumeRecordingBanner = lazy(async () => ({
  default: (await loadAudioUi()).ResumeRecordingBanner,
}));

const LazyFocusRecordingBadge = lazy(async () => ({
  default: (await loadAudioUi()).FocusRecordingBadge,
}));

/** Bottom-docked toolbar height from viewport bottom: 24 pt safe bottom + 52 pt capsule = 76 pt (RM1). */
const BOTTOM_DOCK_TOOLBAR_TOP_PX = 76;

function restoreFocusAfterBanner(): void {
  const target =
    document.querySelector<HTMLElement>('[data-item-id="record"]') ??
    document.querySelector<HTMLElement>('[data-testid="nen-recordings-pill"]') ??
    document.querySelector<HTMLElement>('main[tabindex]');
  target?.focus();
}

export function AudioOverlayFill({
  engine,
  notebookId,
  widthClass,
  hand,
}: SlotMap['editor.overlay']): JSX.Element | null {
  const services = useServices();
  const focusMode = useToolsUiStore((s) => s.focusMode);
  const audioSnap = useSyncExternalStore(
    (cb) => subscribeAudio(engine, cb),
    () => audioStateOf(engine),
    () => audioStateOf(engine),
  );
  const audioState = audioSnap.state;

  // RM2: hide Recordings pill whenever any B8 banner is active
  const hasBanner = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () =>
      services.audio.interruptedFor(notebookId) !== null ||
      (services.audio.startErrorFor?.(notebookId) ?? null) !== null ||
      (services.audio.savingWarningFor?.(notebookId) ?? null) !== null,
    () => false,
  );

  // R5: hide Recordings pill when Zoom Box (or another bottom panel) is active
  const zoomBoxOpen = useSyncExternalStore(
    (cb) => services.actions.subscribe(cb),
    () =>
      services.actions.get('zoomBox.toggle')?.checked?.({ screen: 'editor', source: 'toolbar' }) ===
      true,
    () => false,
  );

  // n7: memoise parseToolbarPrefs on the raw prefs value instead of re-parsing on every render
  const rawToolbarPrefs = useSyncExternalStore(
    (cb) => services.prefs.accessor.observe(cb),
    () => services.prefs.accessor.get('toolbar'),
    () => services.prefs.accessor.get('toolbar'),
  );
  const toolbarPrefs = useMemo(() => parseToolbarPrefs(rawToolbarPrefs), [rawToolbarPrefs]);

  // Rm1: toolbar only docks at the bottom in the three-island layout (regular / expanded / wide)
  const isThreeIsland = widthClass !== 'compact' && widthClass !== 'medium';
  const effectiveDock: DockPosition =
    toolbarPrefs.dock === 'bottom' && !isThreeIsland ? 'top' : toolbarPrefs.dock;

  // Rt7: drop editor clearance while Settings (or another overlay route) renders over the inert editor
  useEffect(() => {
    const baseOutlet = document.querySelector<HTMLElement>('[data-base-outlet="true"]');
    const syncActive = (): void => {
      const inert =
        baseOutlet !== null &&
        (baseOutlet.hasAttribute('inert') || baseOutlet.getAttribute('aria-hidden') === 'true');
      setEditorRouteActive(!inert);
    };
    syncActive();
    let mo: MutationObserver | null = null;
    if (baseOutlet && typeof MutationObserver === 'function') {
      mo = new MutationObserver(syncActive);
      mo.observe(baseOutlet, { attributes: true, attributeFilter: ['inert', 'aria-hidden'] });
    }
    return () => {
      mo?.disconnect();
      setEditorRouteActive(true);
    };
  }, []);

  // RM1 / Rt6 / Ru1: publish live bottom-docked toolbar height while editor is mounted, with 76 pt fallback.
  // Finds the Writing tools capsule by its data attribute and re-attaches when the toolbar remounts.
  useEffect(() => {
    if (effectiveDock !== 'bottom' || focusMode) {
      setBottomDockTop(0);
      return;
    }
    const findToolbar = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('[data-nen-toolbar="writing"]');
    let observedToolbar: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;
    const syncObserver = (): void => {
      const next = findToolbar();
      if (next !== observedToolbar) {
        ro?.disconnect();
        ro = null;
        observedToolbar = next;
        if (next && typeof ResizeObserver === 'function') {
          ro = new ResizeObserver(update);
          ro.observe(next);
        }
      }
    };
    const update = (): void => {
      syncObserver();
      const measured = measureTopFromViewportBottom(observedToolbar);
      setBottomDockTop(measured > 0 ? measured : BOTTOM_DOCK_TOOLBAR_TOP_PX);
    };
    update();
    let mo: MutationObserver | null = null;
    if (typeof MutationObserver === 'function') {
      const root =
        document.querySelector<HTMLElement>('[data-base-outlet="true"]') ?? document.body;
      mo = new MutationObserver(() => {
        if (findToolbar() !== observedToolbar) {
          update();
        }
      });
      mo.observe(root, { childList: true, subtree: true });
    }
    window.addEventListener('resize', update);
    return () => {
      mo?.disconnect();
      ro?.disconnect();
      window.removeEventListener('resize', update);
      setBottomDockTop(0);
    };
  }, [effectiveDock, focusMode]);

  const onNavigateToNotebook = useCallback((targetNotebookId: string) => {
    window.location.hash = formatRoute({ kind: 'editor', notebookId: targetNotebookId });
  }, []);

  const shouldRender =
    audioState.kind === 'recording' ||
    audioState.kind === 'paused' ||
    ((audioState.kind === 'playing' || audioState.kind === 'pausedPlayback') &&
      audioState.notebookId === notebookId) ||
    (audioState.kind === 'idle' &&
      audioSnap.hasLiveRecordings &&
      !focusMode &&
      !zoomBoxOpen &&
      !hasBanner);

  if (!shouldRender) {
    return null;
  }

  const recordingNotebookTitle =
    audioState.kind === 'recording' || audioState.kind === 'paused'
      ? (services.library.accessor.notebooks.get(audioState.notebookId)?.title ?? audioState.title)
      : null;

  const compact = widthClass === 'compact';

  return (
    <Suspense fallback={null}>
      <LazyAudioEditorOverlay
        engine={engine}
        audio={services.audio}
        notebookId={notebookId}
        hand={hand}
        dock={effectiveDock}
        focusMode={focusMode}
        compact={compact}
        bottomPanelActive={zoomBoxOpen}
        bannerActive={hasBanner}
        recordingNotebookTitle={recordingNotebookTitle}
        onNavigateToNotebook={onNavigateToNotebook}
      />
    </Suspense>
  );
}

export function ResumeBannerFill({ notebookId }: SlotMap['editor.banner']): JSX.Element | null {
  const services = useServices();
  const hadBannerRef = useRef(false);
  const hasBanner = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () =>
      services.audio.interruptedFor(notebookId) !== null ||
      (services.audio.startErrorFor?.(notebookId) ?? null) !== null ||
      (services.audio.savingWarningFor?.(notebookId) ?? null) !== null,
    () => false,
  );

  // Rm2: when a B8 banner unmounts after Dismiss/Resume/Try again, return focus to a stable control
  useLayoutEffect(() => {
    if (hadBannerRef.current && !hasBanner) {
      restoreFocusAfterBanner();
    }
    hadBannerRef.current = hasBanner;
  }, [hasBanner]);

  if (!hasBanner) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <LazyResumeRecordingBanner audio={services.audio} notebookId={notebookId} />
    </Suspense>
  );
}

export function FocusPuckBadgeFill(_props: SlotMap['editor.puckAccessory']): JSX.Element | null {
  const services = useServices();
  const audioState = useSyncExternalStore(
    (cb) => services.audio.subscribe(cb),
    () => services.audio.state(),
    () => services.audio.state(),
  );

  if (audioState.kind !== 'recording' && audioState.kind !== 'paused') {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <LazyFocusRecordingBadge audio={services.audio} />
    </Suspense>
  );
}
