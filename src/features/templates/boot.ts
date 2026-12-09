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
import type { CustomTemplateDeviceStore } from './custom';
import { clearThumbnailRuntime, setThumbnailServiceFactory } from './runtime';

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
  readonly device: CustomTemplateDeviceStore;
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
  /** B7 (R5b): passed to the thumbnail service; see `ThumbnailServiceDeps.holdEditorInstalls`. */
  readonly holdEditorInstalls?: () => Promise<() => void>;
}

const PROCEDURAL_ROWS: readonly (readonly [string, StringKeyWithoutParams, PaperTemplateId])[] = [
  ['blank', 'template.blank', 'blank'],
  ['lined', 'template.lined', 'lined'],
  ['grid', 'template.grid', 'grid'],
  ['dot', 'template.dot', 'dot'],
  ['cornell', 'template.cornell', 'cornell'],
  ['music', 'template.music', 'lined'],
  ['isometric', 'template.isometric', 'grid'],
  ['planner', 'template.planner', 'lined'],
];

const SIZE_ROWS: readonly (readonly [string, StringKeyWithoutParams, number, number])[] = [
  ['a4', 'pageSize.a4', 595.28, 841.89],
  ['letter', 'pageSize.letter', 612, 792],
  ['a5', 'pageSize.a5', 419.53, 595.28],
  ['square', 'pageSize.square', 612, 612],
  ['widescreen', 'pageSize.widescreen', 960, 540],
];

const BOOT_PROCEDURAL_TEMPLATES: readonly LibraryTemplateRegistration[] = PROCEDURAL_ROWS.map(
  ([id, label, preview]) => ({
    id,
    label,
    value: { kind: id, spacing: 'college', showMargin: id === 'lined', lineTint: 'default' },
    preview,
  }),
);

const BOOT_PAGE_SIZES: readonly LibraryPageSizeRegistration[] = SIZE_ROWS.map(
  ([id, label, w, h]) => ({ id, label, value: { w, h } }),
);

/**
 * Lightweight library-side boot entry for B4 (Ruling 7 / B4-fix2 Ruling 2, ADR-0002).
 * Imports no editor-side templates modules (`index`, `thumbnails`, `procedural`, `custom`,
 * `background`, `extension`, `actions`, `state`) and defers creating the thumbnail service
 * until the first cover or editor thumbnail request.
 */
export function bootTemplates(deps: TemplatesBootDeps): Unsubscribe {
  const cleanups: Unsubscribe[] = [];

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
      const custom: LibraryTemplateRegistration[] = deps.device
        .get('pages.customTemplates')
        .map((r) => ({
          id: `custom:${r.id}`,
          label: 'pages.tabCustom',
          value: {
            kind: 'custom',
            customId: r.id,
            name: r.name,
            blob: r.blob,
            mime: r.mime,
            bytes: r.bytes,
            sourceKind: r.sourceKind,
            naturalSize: r.naturalSize,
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
      ...(deps.holdEditorInstalls ? { holdEditorInstalls: deps.holdEditorInstalls } : {}), // B7 (R5b)
    });
  };
  setThumbnailServiceFactory(factory);

  if (deps.registerThumbnailProvider) {
    cleanups.push(deps.registerThumbnailProvider());
  }

  cleanups.push(() => {
    clearThumbnailRuntime({ factory });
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
