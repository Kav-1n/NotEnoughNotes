import type { EngineExtensionRegistry, PageBackgroundRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import type { ModelContext } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import { createTemplateBackgroundFactory } from './background';
import {
  addCustomTemplate,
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
import type { ThumbnailEntry, ThumbnailService } from './thumbnails';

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
  hasThumbnailServiceFactory,
  setThumbnailServiceFactory,
} from './runtime';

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

  // 2. Defer thumbnail service loading (T14l): bootTemplates normally registers the lazy factory;
  //    if mounted standalone (tests/harnesses without boot), register a lazy fallback factory here.
  let fallbackFactory: (() => Promise<ThumbnailService>) | null = null;
  if (getActiveThumbnailService() === null && !hasThumbnailServiceFactory()) {
    fallbackFactory = async () => {
      const { createThumbnailService } = await import('./thumbnails');
      return createThumbnailService({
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
    };
    setThumbnailServiceFactory(fallbackFactory);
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
    if (fallbackFactory) {
      clearThumbnailRuntime({ factory: fallbackFactory });
      fallbackFactory = null;
    }
  });

  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
  };
}

export {
  bootTemplates,
  ensureThumbnailService,
  getActiveTemplatesRuntime,
  getActiveThumbnailService,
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
  MIN_CUSTOM_SIZE_PT,
  PAGE_SIZE_PRESETS,
  PAGE_SIZE_PRESET_IDS,
  PAPER_IDS,
  PAPER_LABEL_KEYS,
  PROCEDURAL_TEMPLATE_IDS,
  PT_PER_INCH,
  PT_PER_MM,
  TEMPLATE_LABEL_KEYS,
  addCustomTemplate,
  createCanvasPathSink,
  createTemplateBackgroundFactory,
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
