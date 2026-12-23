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
import type {
  BlobPinsLike,
  LibraryPageSizeRegistration,
  LibraryTemplateRegistration,
} from './boot';
import { toCustomTemplateSpec, type CustomTemplateRecord } from './custom';
import {
  clearActiveEditorRuntime,
  setActiveTemplatesRuntime,
  type TemplatesDeviceLike,
  type TemplatesErrorKey,
} from './editorRuntime';
import { createTemplatesExtensionFactory } from './extension';
import {
  PROCEDURAL_TEMPLATE_IDS,
  TEMPLATE_LABEL_KEYS,
  type ProceduralTemplateId,
} from './procedural';
import { clearThumbnailRuntime, setActiveThumbnailService } from './runtime';
import { resolvePageSize } from './sizes';
import { createThumbnailService, type ThumbnailService } from './thumbnails';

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

/**
 * Full B4 installation (D1 public API, used by tests and non-split hosts).
 * Kept in its own module so the editor route's static closure never pulls `./thumbnails`.
 */
export function install(deps: TemplatesDeps): Unsubscribe {
  const cleanups: Unsubscribe[] = [];

  cleanups.push(
    deps.backgrounds.register(
      'template',
      createTemplateBackgroundFactory({ blobStore: deps.blobStore }),
    ),
  );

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

  cleanups.push(
    deps.blobPins.register(() =>
      deps.device.get('pages.customTemplates').map((record) => record.blob),
    ),
  );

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
