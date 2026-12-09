import type { EngineExtensionRegistry, PageBackgroundRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import type { ModelContext, PrefsAccessor } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { PaperTemplateId } from '@/ui/paper';
import { createTemplateBackgroundFactory } from './background';
import {
  deleteCustomTemplate,
  getOutlineSources,
  getPdfTemplateImporter,
  importImageTemplate,
  registerOutlineSource,
  registerPdfTemplateImporter,
  subscribeOutlineSources,
  subscribePdfTemplateImporter,
  toCustomTemplateSpec,
  MAX_CUSTOM_TEMPLATE_BYTES,
  MAX_CUSTOM_TEMPLATE_DIM_PX, // B7 (R5a)
  type CustomTemplateDeviceStore,
  type CustomTemplateRecord,
  type ImportTemplateResult,
  type OutlineEntry,
  type OutlineSource,
  type PdfTemplateImporter,
} from './custom';
import { createTemplatesExtensionFactory, extensionContextOf } from './extension';
import {
  PAPER_IDS,
  PAPER_LABEL_KEYS,
  isPaperId,
  paperLabelKey,
  paperTokensFor,
  paperTone,
  resolvePaperId,
} from './paper';
import {
  DEFAULT_PROCEDURAL_SPEC,
  LINE_SPACING_PT,
  PROCEDURAL_TEMPLATE_IDS,
  TEMPLATE_LABEL_KEYS,
  createCanvasPathSink,
  parseTemplateSpec,
  renderProceduralTemplate,
  withTemplate,
  type CustomTemplateSpec,
  type LineSpacingPreset,
  type ProceduralTemplateId,
  type ProceduralTemplateSpec,
  type TemplateLineTint,
  type TemplatePathSink,
  type TemplateSpec,
} from './procedural';
import {
  MAX_CUSTOM_SIZE_PT,
  MIN_CUSTOM_SIZE_PT,
  PAGE_SIZE_PRESETS,
  PAGE_SIZE_PRESET_IDS,
  PT_PER_INCH,
  PT_PER_MM,
  detectPageSizePreset,
  effectivePageSize,
  getPageMarginGeometry,
  ptToUnit,
  renderMarginExtension,
  resolvePageSize,
  unitToPt,
  validateCustomPageSize,
  type CustomPageSizeInput,
  type CustomPageSizeValidation,
  type FixedPageSizePresetId,
  type Orientation,
  type PageMarginGeometry,
  type PageSizePresetId,
  type PageSizePt,
  type PageUnit,
} from './sizes';
import {
  templatesControllerOf,
  templatesStateOf,
  type NavigatorTab,
  type ReturnTarget,
  type TemplatesSnapshot,
  type TemplatesStateHandle,
} from './state';
import {
  MAX_THUMB_MEMORY_BYTES,
  MAX_THUMB_MEMORY_ENTRIES,
  THUMBNAIL_DEBOUNCE_MS,
  THUMB_DEFAULT_WIDTH_PX,
  THUMB_RENDERER_VERSION,
  computeThumbContentKey,
  createThumbnailService,
  type ThumbnailEntry,
  type ThumbnailService,
} from './thumbnails';

import {
  bootTemplates,
  loadLibraryCoverThumbnail,
  loadTemplatesUi,
  type BlobPinsLike,
  type LibraryPageSizeRegistration,
  type LibraryTemplateRegistration,
  type TemplatesBootDeps,
} from './boot';
import {
  clearActiveEditorRuntime,
  getActiveTemplatesRuntime,
  setActiveTemplatesRuntime,
  type TemplatesDeviceLike,
  type TemplatesErrorKey,
  type TemplatesToastFn,
} from './editorRuntime';
import {
  clearThumbnailRuntime,
  ensureThumbnailService,
  getActiveThumbnailService,
  setActiveThumbnailService,
} from './runtime';

export interface TemplatesDeps {
  readonly backgrounds: PageBackgroundRegistry;
  readonly extensions: EngineExtensionRegistry;
  readonly blobPins: BlobPinsLike;
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly prefs: PrefsAccessor;
  readonly device: TemplatesDeviceLike;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly bridge: PlatformBridge;
  readonly createWorker: () => Worker;
  readonly registerLibraryTemplates?: (options: {
    readonly templates?: readonly LibraryTemplateRegistration[];
    readonly sizes?: readonly LibraryPageSizeRegistration[];
  }) => Unsubscribe;
  readonly registerThumbnailProvider?: (service: ThumbnailService) => Unsubscribe;
  readonly onNotifyError?: (key: TemplatesErrorKey) => void;
}

function previewForProcedural(id: ProceduralTemplateId): PaperTemplateId {
  if (id === 'blank' || id === 'lined' || id === 'grid' || id === 'dot' || id === 'cornell') {
    return id;
  }
  if (id === 'isometric') return 'grid';
  return 'lined';
}

function buildLibraryRegistrations(customTemplates: readonly CustomTemplateRecord[]): {
  readonly templates: readonly LibraryTemplateRegistration[];
  readonly sizes: readonly LibraryPageSizeRegistration[];
} {
  const procedural: LibraryTemplateRegistration[] = PROCEDURAL_TEMPLATE_IDS.map((id) => ({
    id,
    label: TEMPLATE_LABEL_KEYS[id],
    value: { kind: id, spacing: 'college', showMargin: id === 'lined', lineTint: 'default' },
    preview: previewForProcedural(id),
  }));

  const custom: LibraryTemplateRegistration[] = customTemplates.map((rec) => ({
    id: `custom:${rec.id}`,
    label: 'pages.tabCustom',
    value: toCustomTemplateSpec(rec),
    preview: 'blank',
  }));

  const sizes: LibraryPageSizeRegistration[] = [
    { id: 'a4', label: 'pageSize.a4', value: resolvePageSize('a4', 'portrait') },
    { id: 'letter', label: 'pageSize.letter', value: resolvePageSize('letter', 'portrait') },
    { id: 'a5', label: 'pageSize.a5', value: resolvePageSize('a5', 'portrait') },
    { id: 'square', label: 'pageSize.square', value: resolvePageSize('square', 'portrait') },
    {
      id: 'widescreen',
      label: 'pageSize.widescreen',
      value: resolvePageSize('widescreen', 'landscape'),
    },
  ];

  return {
    templates: [...procedural, ...custom],
    sizes,
  };
}

export interface TemplatesEditorDeps {
  readonly backgrounds: PageBackgroundRegistry;
  readonly extensions: EngineExtensionRegistry;
  readonly store: LocalStore;
  readonly docStore: DocStore;
  readonly blobStore: BlobStore;
  readonly model: ModelContext;
  readonly device: TemplatesDeviceLike;
  readonly scheduler: Scheduler;
  readonly clock: Clock;
  readonly ids: IdFactory;
  readonly bridge: PlatformBridge;
  readonly createWorker: () => Worker;
  readonly onNotifyError?: (key: TemplatesErrorKey) => void;
  readonly onToast?: TemplatesToastFn;
}

/**
 * Editor-side installation for B4 (Ruling 7): registers the `'template'` background factory,
 * the `'templates'` engine extension (12 actions + `templatesStateOf`), and ensures the
 * thumbnail service is ready for the Page Navigator.
 */
export function installTemplatesEditor(deps: TemplatesEditorDeps): Unsubscribe {
  const cleanups: Unsubscribe[] = [];

  setActiveTemplatesRuntime({
    device: deps.device,
    blobStore: deps.blobStore,
    ids: deps.ids,
    clock: deps.clock,
    ...(deps.onToast ? { onToast: deps.onToast } : {}),
  });

  // 1. Register `'template'` background factory (stacks over B1b's plain background, N3).
  cleanups.push(
    deps.backgrounds.register(
      'template',
      createTemplateBackgroundFactory({ blobStore: deps.blobStore }),
    ),
  );

  // 2. Ensure thumbnail service exists (reuses boot's lazy factory when booted, or creates directly).
  let createdLocally: ThumbnailService | null = null;
  if (getActiveThumbnailService() === null) {
    void ensureThumbnailService().then((svc) => {
      if (svc === null && getActiveThumbnailService() === null) {
        createdLocally = createThumbnailService({
          store: deps.store,
          docStore: deps.docStore,
          blobStore: deps.blobStore,
          model: deps.model,
          backgrounds: deps.backgrounds,
          scheduler: deps.scheduler,
          clock: deps.clock,
          ids: deps.ids,
          bridge: deps.bridge,
          createWorker: deps.createWorker,
        });
        setActiveThumbnailService(createdLocally);
      }
    });
  }

  // 3. Register per-engine `'templates'` extension (owns 12 page actions & templatesStateOf, N1).
  cleanups.push(
    deps.extensions.register(
      'templates',
      createTemplatesExtensionFactory({
        docStore: deps.docStore,
        device: deps.device,
        ...(deps.onNotifyError ? { onNotifyError: deps.onNotifyError } : {}),
      }),
    ),
  );

  cleanups.push(() => {
    clearActiveEditorRuntime({
      device: deps.device,
      blobStore: deps.blobStore,
      ids: deps.ids,
      clock: deps.clock,
    });
    if (createdLocally) {
      clearThumbnailRuntime({ service: createdLocally });
      createdLocally = null;
    }
  });

  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
  };
}

/**
 * Full B4 installation (D1 public API, used by tests and non-split hosts).
 */
export function install(deps: TemplatesDeps): Unsubscribe {
  const cleanups: Unsubscribe[] = [];

  // 1. Register `'template'` background factory (stacks over B1b's plain background, N3).
  cleanups.push(
    deps.backgrounds.register(
      'template',
      createTemplateBackgroundFactory({ blobStore: deps.blobStore }),
    ),
  );

  // 2. Register B9's library templates seam (updates when custom templates change).
  if (deps.registerLibraryTemplates) {
    let unsubLib: Unsubscribe | null = null;
    const syncLib = (): void => {
      unsubLib?.();
      unsubLib =
        deps.registerLibraryTemplates?.(
          buildLibraryRegistrations(deps.device.get('pages.customTemplates')),
        ) ?? null;
    };
    syncLib();
    const unsubCustom = deps.device.subscribe('pages.customTemplates', syncLib);
    cleanups.push(() => {
      unsubCustom();
      unsubLib?.();
    });
  }

  // 3. Create thumbnail service and wire B9's thumbnail provider seam.
  const thumbnails = createThumbnailService({
    store: deps.store,
    docStore: deps.docStore,
    blobStore: deps.blobStore,
    model: deps.model,
    backgrounds: deps.backgrounds,
    scheduler: deps.scheduler,
    clock: deps.clock,
    ids: deps.ids,
    bridge: deps.bridge,
    createWorker: deps.createWorker,
  });
  setActiveTemplatesRuntime({
    device: deps.device,
    blobStore: deps.blobStore,
    ids: deps.ids,
    clock: deps.clock,
  });
  setActiveThumbnailService(thumbnails);

  if (deps.registerThumbnailProvider) {
    cleanups.push(deps.registerThumbnailProvider(thumbnails));
  }
  cleanups.push(() => {
    clearActiveEditorRuntime({
      device: deps.device,
      blobStore: deps.blobStore,
      ids: deps.ids,
      clock: deps.clock,
    });
    clearThumbnailRuntime({ service: thumbnails });
  });

  // 4. Register blobPins provider for device-local custom templates (N5).
  cleanups.push(
    deps.blobPins.register(() =>
      deps.device.get('pages.customTemplates').map((record) => record.blob),
    ),
  );

  // 5. Register per-engine `'templates'` extension (owns 12 page actions & templatesStateOf, N1).
  cleanups.push(
    deps.extensions.register(
      'templates',
      createTemplatesExtensionFactory({
        docStore: deps.docStore,
        device: deps.device,
        ...(deps.onNotifyError ? { onNotifyError: deps.onNotifyError } : {}),
      }),
    ),
  );

  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
  };
}

export {
  bootTemplates,
  getActiveTemplatesRuntime,
  getActiveThumbnailService,
  install as installTemplates,
  loadLibraryCoverThumbnail,
  loadTemplatesUi,
  type BlobPinsLike,
  type LibraryPageSizeRegistration,
  type LibraryTemplateRegistration,
  type TemplatesBootDeps,
  type TemplatesDeviceLike,
};

export {
  DEFAULT_PROCEDURAL_SPEC,
  LINE_SPACING_PT,
  MAX_CUSTOM_SIZE_PT,
  MAX_CUSTOM_TEMPLATE_BYTES,
  MAX_CUSTOM_TEMPLATE_DIM_PX, // B7 (R5a)
  MAX_THUMB_MEMORY_BYTES,
  MAX_THUMB_MEMORY_ENTRIES,
  MIN_CUSTOM_SIZE_PT,
  PAGE_SIZE_PRESETS,
  PAGE_SIZE_PRESET_IDS,
  PAPER_IDS,
  PAPER_LABEL_KEYS,
  PROCEDURAL_TEMPLATE_IDS,
  PT_PER_INCH,
  PT_PER_MM,
  TEMPLATE_LABEL_KEYS,
  THUMBNAIL_DEBOUNCE_MS,
  THUMB_DEFAULT_WIDTH_PX,
  THUMB_RENDERER_VERSION,
  computeThumbContentKey,
  createCanvasPathSink,
  createTemplateBackgroundFactory,
  createThumbnailService,
  deleteCustomTemplate,
  detectPageSizePreset,
  effectivePageSize,
  extensionContextOf,
  getOutlineSources,
  getPageMarginGeometry,
  getPdfTemplateImporter,
  importImageTemplate,
  isPaperId,
  paperLabelKey,
  paperTokensFor,
  paperTone,
  parseTemplateSpec,
  ptToUnit,
  registerOutlineSource,
  registerPdfTemplateImporter,
  renderMarginExtension,
  renderProceduralTemplate,
  resolvePageSize,
  resolvePaperId,
  subscribeOutlineSources,
  subscribePdfTemplateImporter,
  templatesControllerOf,
  templatesStateOf,
  toCustomTemplateSpec,
  unitToPt,
  validateCustomPageSize,
  withTemplate,
  type CustomPageSizeInput,
  type CustomPageSizeValidation,
  type CustomTemplateDeviceStore,
  type CustomTemplateRecord,
  type CustomTemplateSpec,
  type FixedPageSizePresetId,
  type ImportTemplateResult,
  type LineSpacingPreset,
  type NavigatorTab,
  type Orientation,
  type OutlineEntry,
  type OutlineSource,
  type PageMarginGeometry,
  type PageSizePresetId,
  type PageSizePt,
  type PageUnit,
  type PdfTemplateImporter,
  type ProceduralTemplateId,
  type ProceduralTemplateSpec,
  type ReturnTarget,
  type TemplateLineTint,
  type TemplatePathSink,
  type TemplateSpec,
  type TemplatesSnapshot,
  type TemplatesStateHandle,
  type ThumbnailEntry,
  type ThumbnailService,
};
