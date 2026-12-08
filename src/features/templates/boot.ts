import type { PageBackgroundRegistry } from '@/engine';
import type { Clock } from '@/lib/clock';
import type { IdFactory } from '@/lib/ids';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { Scheduler } from '@/lib/scheduler';
import type { ModelContext, PageSize } from '@/model';
import type { PlatformBridge } from '@/platform';
import type { BlobStore, DocStore, LocalStore } from '@/storage';
import type { PaperTemplateId } from '@/ui/paper';
import type { StringKeyWithoutParams } from '@/ui/strings';
import {
  clearActiveTemplatesRuntime,
  setActiveTemplatesRuntime,
  setThumbnailServiceFactory,
  type TemplatesDeviceLike,
} from './runtime';

export interface LibraryTemplateRegistration {
  readonly id: string;
  readonly label: StringKeyWithoutParams;
  readonly value: unknown;
  readonly preview: PaperTemplateId;
}

export interface LibraryPageSizeRegistration {
  readonly id: string;
  readonly label: StringKeyWithoutParams;
  readonly value: PageSize;
}

export interface BlobPinsLike {
  register(provider: () => Iterable<string> | Promise<Iterable<string>>): Unsubscribe;
}

export interface TemplatesBootDeps {
  readonly backgrounds: PageBackgroundRegistry;
  readonly blobPins: BlobPinsLike;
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
  readonly registerLibraryTemplates?: (options: {
    readonly templates?: readonly LibraryTemplateRegistration[];
    readonly sizes?: readonly LibraryPageSizeRegistration[];
  }) => Unsubscribe;
  readonly registerThumbnailProvider?: () => Unsubscribe;
}

const BOOT_PROCEDURAL_TEMPLATES: readonly LibraryTemplateRegistration[] = [
  {
    id: 'blank',
    label: 'template.blank',
    value: { kind: 'blank', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'blank',
  },
  {
    id: 'lined',
    label: 'template.lined',
    value: { kind: 'lined', spacing: 'college', showMargin: true, lineTint: 'default' },
    preview: 'lined',
  },
  {
    id: 'grid',
    label: 'template.grid',
    value: { kind: 'grid', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'grid',
  },
  {
    id: 'dot',
    label: 'template.dot',
    value: { kind: 'dot', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'dot',
  },
  {
    id: 'cornell',
    label: 'template.cornell',
    value: { kind: 'cornell', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'cornell',
  },
  {
    id: 'music',
    label: 'template.music',
    value: { kind: 'music', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'lined',
  },
  {
    id: 'isometric',
    label: 'template.isometric',
    value: { kind: 'isometric', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'grid',
  },
  {
    id: 'planner',
    label: 'template.planner',
    value: { kind: 'planner', spacing: 'college', showMargin: false, lineTint: 'default' },
    preview: 'lined',
  },
];

const BOOT_PAGE_SIZES: readonly LibraryPageSizeRegistration[] = [
  { id: 'a4', label: 'pageSize.a4', value: { w: 595.28, h: 841.89 } },
  { id: 'letter', label: 'pageSize.letter', value: { w: 612, h: 792 } },
  { id: 'a5', label: 'pageSize.a5', value: { w: 419.53, h: 595.28 } },
  { id: 'square', label: 'pageSize.square', value: { w: 612, h: 612 } },
  { id: 'widescreen', label: 'pageSize.widescreen', value: { w: 960, h: 540 } },
];

/**
 * Lightweight library-side boot entry for B4 (Ruling 7, ADR-0002).
 * Imports no editor-side templates modules (`index`, `thumbnails`, `procedural`, `custom`,
 * `background`, `extension`, `actions`, `state`) and defers creating the thumbnail service
 * until the first cover or editor thumbnail request.
 */
export function bootTemplates(deps: TemplatesBootDeps): Unsubscribe {
  const cleanups: Unsubscribe[] = [];

  setActiveTemplatesRuntime({
    device: deps.device,
    blobStore: deps.blobStore,
    ids: deps.ids,
    clock: deps.clock,
  });

  // 1. Register blobPins provider for device-local custom templates (N5).
  cleanups.push(
    deps.blobPins.register(() =>
      deps.device.get('pages.customTemplates').map((record) => record.blob),
    ),
  );

  // 2. Register B9's library templates seam using data-only catalogue + live custom templates.
  if (deps.registerLibraryTemplates) {
    let unsubLib: Unsubscribe | null = null;
    const syncLib = (): void => {
      unsubLib?.();
      const customRecords = deps.device.get('pages.customTemplates');
      const custom: LibraryTemplateRegistration[] = customRecords.map((rec) => ({
        id: `custom:${rec.id}`,
        label: 'pages.tabCustom',
        value: {
          kind: 'custom',
          customId: rec.id,
          name: rec.name,
          blob: rec.blob,
          mime: rec.mime,
          bytes: rec.bytes,
          sourceKind: rec.sourceKind,
          naturalSize: rec.naturalSize,
        },
        preview: 'blank',
      }));
      unsubLib =
        deps.registerLibraryTemplates?.({
          templates: [...BOOT_PROCEDURAL_TEMPLATES, ...custom],
          sizes: BOOT_PAGE_SIZES,
        }) ?? null;
    };
    syncLib();
    const unsubCustom = deps.device.subscribe('pages.customTemplates', syncLib);
    cleanups.push(() => {
      unsubCustom();
      unsubLib?.();
    });
  }

  // 3. Defer ThumbnailService construction until first cover or editor request.
  const factory = async () => {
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
  setThumbnailServiceFactory(factory);

  if (deps.registerThumbnailProvider) {
    cleanups.push(deps.registerThumbnailProvider());
  }

  cleanups.push(() => {
    clearActiveTemplatesRuntime({
      device: deps.device,
      blobStore: deps.blobStore,
      ids: deps.ids,
      clock: deps.clock,
      factory,
    });
  });

  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]?.();
    }
  };
}

/**
 * Lazy entry for the Library cover thumbnail component only (never pulls the navigator UI chunk).
 */
export function loadLibraryCoverThumbnail() {
  return import('./ui/LibraryCoverThumbnail');
}

/**
 * Lazy entry for B4's editor React UI components.
 */
export function loadTemplatesUi() {
  return import('./ui');
}
