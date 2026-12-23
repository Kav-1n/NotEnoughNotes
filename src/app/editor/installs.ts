import type { AppServices } from '@/app/services';
import { registerSlotFill } from '@/app/slots';
import { showToast } from '@/app/status'; // B4
import { createLateRequestBlob } from '@/app/sync/lateRequestBlob'; // B11w
import { createScribbleFilter, SCRIBBLE_FILTER_ID } from '@/engine/gestures/scribbleFilter'; // B12
import { lassoToolFactory, selectionExtension } from '@/engine/selection';
import {
  BALLPOINT_ID,
  ERASER_ID,
  FINELINER_ID,
  FOUNTAIN_ID,
  HIGHLIGHTER_ID,
  PENCIL_ID, // B3x
  SHAPE_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createFountain,
  createHighlighter,
  createPencil, // B3x
  createShapeTool,
  createToolsExtension,
} from '@/engine/tools';
import { createTapeExtension, createTapeTool, TAPE_ID } from '@/engine/tape'; // B3x
import {
  createZoomBoxAdvanceFilter,
  createZoomBoxExtension,
  ZOOM_BOX_FILTER_ID,
} from '@/engine/zoomBox'; // B3x
import { install as installAudio } from '@/features/audio';
import { install as installImages } from '@/features/images';
import { installTemplatesEditor } from '@/features/templates'; // B4
import { installSearchEditor } from '@/features/search'; // B10
import { installRecognitionEditor } from '@/features/recognition'; // B10
import { openExport } from '@/features/export/boot'; // B7
import { installPdfEditor } from '@/features/pdf'; // B7
import { install as installText } from '@/features/text';
import { t } from '@/ui/strings'; // B12
import { AudioOverlayFill, FocusPuckBadgeFill, ResumeBannerFill } from './audio/fills';
import { registerHudAction } from './hud/hudAction'; // B12
import { HudOverlay } from './hud/HudOverlay'; // B12
import { registerTextHandleOwners } from './hud/textHandleOwner'; // B12
import { ImagesOverlayFill } from './images/fills';
import { ColumnFooterSlotFill, PageIndicatorSlotFill, PagesOverlaySlotFill } from './pages'; // B4
import { ConvertSheetFill, FindBarFill } from './search/fills'; // B10
import { PDF_OVERLAY_ORDER, PdfOverlayFill } from './pdf'; // B7
import { LassoOptionsPanel } from './selection/LassoOptionsPanel';
import { SelectionOverlay } from './selection/SelectionOverlay';
import { TextFormatBarFill, TextLinkChipFill, TextToolOptionsFill } from './text/fills';
import { TapeOptionsPanel, ZoomBoxPane } from './inkExtras'; // B3x
import { createElementsExtension, ElementsOverlayFill } from './elements'; // B3e
import { RadialOverlay, ToolsUiOverlay } from './tools';
import { LASER_ID, PresentOverlay, createLaserTool } from './present';
// region C3
import { loadArrowKit } from '@/ink';
import { ARROWS_EXTENSION_ID, createArrowsExtension } from './selection/arrows';
// endregion C3
// region C6
import { loadDashKit } from '@/ink';
import { createFillDashExtension, FILL_DASH_EXTENSION_ID } from './selection/fillDash';
// endregion C6
// region T14l
import { scheduleIdleWarm } from './lazyWarm';
import { warmImageIngest } from '@/features/images';
import { ensureThumbnailService } from '@/features/templates';
import { warmFind } from '@/features/search';
import { warmConvert } from '@/features/recognition';
// endregion T14l

function installEditorFeatures(services: AppServices): () => void {
  const cleanups: (() => void)[] = [];
  // region B1b
  // endregion B1b
  // region B3
  cleanups.push(services.tools.register(BALLPOINT_ID, createBallpoint));
  cleanups.push(services.tools.register(FOUNTAIN_ID, createFountain));
  cleanups.push(services.tools.register(FINELINER_ID, createFineliner));
  cleanups.push(services.tools.register(HIGHLIGHTER_ID, createHighlighter));
  cleanups.push(services.tools.register(ERASER_ID, createEraser));
  cleanups.push(services.tools.register(SHAPE_ID, createShapeTool));
  cleanups.push(services.extensions.register('b3.tools', createToolsExtension));
  cleanups.push(
    registerSlotFill('editor.overlay', { id: 'b3.toolsUi', Component: ToolsUiOverlay }),
    registerSlotFill('editor.overlay', { id: 'b3.radial', Component: RadialOverlay }),
  );
  // endregion B3
  // region B3s
  cleanups.push(services.tools.register('lasso', lassoToolFactory));
  cleanups.push(services.extensions.register('b3s.selection', selectionExtension));
  cleanups.push(
    registerSlotFill('editor.overlay', {
      id: 'b3s.selectionOverlay',
      order: 20,
      Component: SelectionOverlay,
    }),
  );
  cleanups.push(
    registerSlotFill('editor.toolOptionsPanel', {
      id: 'b3s.lassoOptions',
      order: 20,
      Component: LassoOptionsPanel,
    }),
  );
  // endregion B3s
  // region B4
  cleanups.push(
    installTemplatesEditor({
      backgrounds: services.backgrounds,
      extensions: services.extensions,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      device: services.device,
      scheduler: services.scheduler,
      clock: services.clock,
      ids: services.ids,
      bridge: services.bridge,
      createWorker: () =>
        new Worker(new URL('../../workers/thumbs.ts', import.meta.url), { type: 'module' }),
      onNotifyError: (key) => {
        showToast({ key, tone: 'danger' });
      },
      onToast: (opts) => showToast(opts),
    }),
    registerSlotFill('editor.pageIndicator', {
      id: 'b4.pageIndicator',
      Component: PageIndicatorSlotFill,
    }),
    registerSlotFill('editor.columnFooter', {
      id: 'b4.columnFooter',
      Component: ColumnFooterSlotFill,
    }),
    registerSlotFill('editor.overlay', {
      id: 'b4.pagesOverlay',
      Component: PagesOverlaySlotFill,
    }),
  );
  // endregion B4
  // region B5
  cleanups.push(
    installText({
      items: services.items,
      tools: services.tools,
      extensions: services.extensions,
      origins: services.origins,
      docStore: services.docStore,
      idle: services.idle,
    }),
    registerSlotFill('editor.overlay', { id: 'b5.formatBar', Component: TextFormatBarFill }),
    registerSlotFill('editor.overlay', { id: 'b5.linkChip', Component: TextLinkChipFill }),
    registerSlotFill('editor.toolOptionsPanel', { id: 'text', Component: TextToolOptionsFill }),
  );
  // endregion B5
  // region B12
  cleanups.push(
    services.strokeFilters.register(
      SCRIBBLE_FILTER_ID,
      createScribbleFilter({
        enabled: () => services.prefs.accessor.get('gestures')['scribbleErase.enabled'],
        label: () => t('editor.scribbleEraseLabel'),
      }),
    ),
    registerSlotFill('editor.overlay', { id: 'b12.hud', Component: HudOverlay }),
    registerHudAction(services.actions, services.device),
    registerTextHandleOwners(services.extensions, services.keymap),
  );
  // endregion B12
  // region B3x
  cleanups.push(
    services.tools.register(PENCIL_ID, createPencil),
    services.tools.register(TAPE_ID, createTapeTool),
    services.extensions.register('b3x.tape', createTapeExtension),
    services.extensions.register('b3x.zoomBox', (ctx) =>
      createZoomBoxExtension(ctx, { contacts: services.scheduler }),
    ),
    services.strokeFilters.register(ZOOM_BOX_FILTER_ID, createZoomBoxAdvanceFilter),
    registerSlotFill('editor.toolOptionsPanel', {
      id: 'b3x.tapeOptions',
      order: 25,
      Component: TapeOptionsPanel,
    }),
    registerSlotFill('editor.dockedPane', {
      id: 'b3x.zoomBoxPane',
      Component: ZoomBoxPane,
    }),
  );
  // endregion B3x
  // region B3e
  cleanups.push(
    services.extensions.register('b3e.elements', (ctx) =>
      createElementsExtension(ctx, { library: services.library.accessor }),
    ),
    registerSlotFill('editor.overlay', {
      id: 'b3e.elementsOverlay',
      order: 28,
      Component: ElementsOverlayFill,
    }),
  );
  // endregion B3e
  // region B6
  const requestSyncBlob = createLateRequestBlob(() => services.sync);
  cleanups.push(
    installImages({
      items: services.items,
      extensions: services.extensions,
      store: services.store,
      docStore: services.docStore,
      blobStore: services.blobStore,
      model: services.model,
      scheduler: services.scheduler,
      clock: services.clock,
      bridge: services.bridge,
      onImportError: (filename) => {
        showToast({
          key: 'state.importError',
          params: { filename },
          tone: 'danger',
          icon: 'triangle-exclamation-point',
        });
      },
      onImportNotSaved: (filename) => {
        showToast({
          key: 'state.importNotSaved',
          params: { filename },
          tone: 'danger',
          icon: 'triangle-exclamation-point',
        });
      },
      onImportNotLoaded: (filename) => {
        showToast({
          key: 'state.importNotLoaded',
          params: { filename },
          tone: 'danger',
          icon: 'triangle-exclamation-point',
        });
      },
      // B11w Deliverable 4: the cache asks once per missing hash, for an image item it is rendering.
      requestBlob: async (sha256) => {
        await requestSyncBlob(sha256, 'visible');
      },
    }),
    registerSlotFill('editor.overlay', { id: 'b6.imagesOverlay', Component: ImagesOverlayFill }),
  );
  // endregion B6
  // region B7
  cleanups.push(
    installPdfEditor({
      backgrounds: services.backgrounds,
      extensions: services.extensions,
      scheduler: services.scheduler,
      blobStore: services.blobStore,
      bridge: services.bridge,
      idle: services.idle,
      device: services.device,
      ids: services.ids,
      clock: services.clock,
      openExport,
    }),
    registerSlotFill('editor.overlay', {
      id: 'b7.pdf',
      order: PDF_OVERLAY_ORDER,
      Component: PdfOverlayFill,
    }),
  );
  // endregion B7
  // region B8
  cleanups.push(
    installAudio({
      extensions: services.extensions,
      audio: services.audio,
    }),
    registerSlotFill('editor.overlay', {
      id: 'b8.audioOverlay',
      order: 30,
      Component: AudioOverlayFill,
    }),
    registerSlotFill('editor.banner', {
      id: 'b8.resumeBanner',
      Component: ResumeBannerFill,
    }),
    registerSlotFill('editor.puckAccessory', {
      id: 'b8.puckBadge',
      Component: FocusPuckBadgeFill,
    }),
  );
  // endregion B8
  // region B10
  cleanups.push(
    installSearchEditor(services),
    installRecognitionEditor(services),
    registerSlotFill('editor.overlay', { id: 'b10.findBar', Component: FindBarFill }),
    registerSlotFill('editor.overlay', {
      id: 'b10.convertSheet',
      order: 21,
      Component: ConvertSheetFill,
    }),
  );
  // endregion B10
  // region B14p
  cleanups.push(services.tools.register(LASER_ID, createLaserTool));
  cleanups.push(
    registerSlotFill('editor.overlay', { id: 'b14p.present', Component: PresentOverlay }),
  );
  // endregion B14p
  // region C3
  // The arrow kit is its own chunk (ruling 3): its import starts as the editor opens. Until it
  // resolves arrows stay off; a failed import shows nothing and the next open tries again.
  void loadArrowKit();
  cleanups.push(services.extensions.register(ARROWS_EXTENSION_ID, createArrowsExtension));
  // endregion C3
  // region C6
  void loadDashKit();
  cleanups.push(services.extensions.register(FILL_DASH_EXTENSION_ID, createFillDashExtension));
  // endregion C6
  // region T14l
  cleanups.push(
    scheduleIdleWarm(
      () => Promise.all([ensureThumbnailService(), warmImageIngest(), warmConvert(), warmFind()]),
      {
        idle: services.idle,
        scheduler: services.scheduler,
      },
    ),
  );
  // endregion T14l
  return () => {
    for (const cleanup of cleanups.reverse()) cleanup();
  };
}

// B7 (R4): ref-counted installs.
interface EditorInstallHold {
  count: number;
  readonly uninstall: () => void;
}

const installHolds = new WeakMap<AppServices, EditorInstallHold>();

/**
 * Installs the editor features (tools, item kinds and their `exportPart`, backgrounds, extensions, editor fills) once
 * per `services` and counts the holders (B7 R4): the editor route holds them while an engine is mounted, the export
 * sheet and the PDF backups hold them while they run. The first hold installs, the last release uninstalls, in
 * either order; each release is idempotent.
 */
export function installEditor(services: AppServices): () => void {
  let hold = installHolds.get(services);
  if (hold === undefined) {
    hold = { count: 0, uninstall: installEditorFeatures(services) };
    installHolds.set(services, hold);
  }
  hold.count += 1;
  const current = hold;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    current.count -= 1;
    if (current.count > 0) return;
    if (installHolds.get(services) === current) installHolds.delete(services);
    current.uninstall();
  };
}

// region P1 (editor catalogues)
// One import registers the editor strings and icons (idempotent). It sits at the end of the file so feature branches
// that edit the import block or the regions above never conflict with it. ES imports are hoisted, so this runs when
// the module loads, before `EditorScreen` renders its first label.
import '@/ui/strings/registerEditor';
// endregion P1
