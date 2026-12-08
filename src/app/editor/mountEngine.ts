import { createEngine } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import { parseLastView } from '@/engine/camera/lastView';
import type { AppServices } from '@/app/services';
import { isPurgeValid, isTrashed, notebookDocId } from '@/model';
import { t } from '@/ui/strings';
import { createEngineDeviceSettings } from './deviceSettingsAdapter';
import { engineStrings } from './engineStrings';
import { installEditor } from './installs';

interface MountOptions {
  readonly services: AppServices;
  readonly notebookId: string;
  readonly pageId: string | undefined;
  readonly container: HTMLElement;
  readonly announce: (message: string) => void;
}

export function mountEngine({ services, notebookId, pageId, container, announce }: MountOptions) {
  const uninstall = installEditor(services);
  const last = services.device.get('editor.lastView')[notebookId];
  const initial =
    last && (pageId === undefined || pageId === last.pageId)
      ? { camera: last }
      : pageId
        ? { pageId }
        : undefined;
  const engine = createEngine({
    notebookId,
    container,
    docs: services.docStore,
    actions: services.actions,
    tools: services.tools,
    backgrounds: services.backgrounds,
    items: services.items,
    strokeFilters: services.strokeFilters,
    extensions: services.extensions,
    bridge: services.bridge,
    model: services.model,
    prefs: services.prefs.accessor,
    scheduler: services.scheduler,
    clock: services.clock,
    ids: services.ids,
    hlc: services.hlc,
    device: createEngineDeviceSettings(services.device),
    strings: engineStrings(t),
    announce,
    recordingClock: (services as { readonly audio?: AppServices['audio'] }).audio?.clockFor(
      notebookId,
    ), // B8
    ...(initial && { initial }),
  });
  const found = engineRuntime(engine);
  if (!found) throw new Error('Editor runtime was not initialized');
  const runtime = found;
  let touched = 0;
  let stopped = false;
  function touch(): void {
    const edits = engine.getSnapshot('status').localEditCount;
    if (edits <= touched || services.docStore.isReadOnly('lib')) return;
    const entry = services.library.accessor.notebooks.get(notebookId);
    if (entry === null || isTrashed(entry) || isPurgeValid(entry)) return;
    if (services.docStore.isReadOnly(notebookDocId(notebookId))) return;
    services.library.accessor.touchModified(notebookId);
    touched = edits;
  }
  function save(): void {
    if (stopped || !engine.getSnapshot('status').mounted) return;
    const camera = runtime.camera.state();
    if (!camera.pageId) return;
    const views = services.device.get('editor.lastView');
    void services.device
      .set(
        'editor.lastView',
        parseLastView({
          ...views,
          [notebookId]: { ...camera, openedAt: services.clock.now() },
        }),
      )
      .catch((error: unknown) => {
        console.error('[editor] failed to save view', error);
      });
  }

  const doc = container.ownerDocument;
  const win = doc.defaultView;
  function beforeHide(): void {
    runtime.router()?.endAll();
    save();
  }
  function beforeVisibilityChange(): void {
    if (doc.visibilityState === 'hidden') beforeHide();
  }
  // Capture runs before B2w's bubble listeners start flushing queued operations.
  doc.addEventListener('visibilitychange', beforeVisibilityChange, true);
  win?.addEventListener('pagehide', beforeHide, true);

  const ready = engine.mount();
  const cleanups = [
    () => {
      doc.removeEventListener('visibilitychange', beforeVisibilityChange, true);
      win?.removeEventListener('pagehide', beforeHide, true);
    },
    engine.subscribe('viewport', save),
    engine.subscribe('status', () => {
      if (touched === 0) touch();
    }),
    services.docStore.onBeforeFlush(touch),
    services.docStore.subscribe(() => {
      runtime.refreshStorageState();
    }),
    services.bridge.onVisibility((visibility) => {
      if (visibility === 'hidden') save();
    }),
  ];
  let closePromise: Promise<void> | undefined;
  function close(keepView = true, discard = false): Promise<void> {
    if (!stopped) {
      if (keepView) save();
      stopped = true;
      for (const cleanup of cleanups) cleanup();
      if (discard) runtime.refuseWrites();
      closePromise = engine.destroy().then(touch);
      uninstall();
    }
    return closePromise ?? Promise.resolve();
  }
  return { engine, runtime, ready, close };
}
